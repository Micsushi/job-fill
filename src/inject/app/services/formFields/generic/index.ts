import fieldFillerQueue from '@src/shared/utils/fieldFillerQueue'
import { Answer, FieldPath } from '@src/shared/utils/types'
import { renderWidget } from '../../../App'
import {
  BaseFormInput,
  isVisible,
} from '../baseFormInput'
import { anchorWidget, widgetAnchorFor } from '../utils/widgetAnchor'
import { setNativeChecked, fillReactTextInput, answerChoices } from '../utils'

type GenericControl =
  | HTMLInputElement
  | HTMLTextAreaElement
  | HTMLSelectElement

const CONTROL_SELECTOR = [
  'input:not([type="password"]):not([autocomplete="one-time-code"]):not([type="hidden"]):not([type="file"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"])',
  'textarea',
  'select',
].join(',')

const clean = (value: string): string => value.replace(/\s+/g, ' ').trim()

const normalized = (value: any): string => clean(String(value ?? '')).toLowerCase()

/**
 * Native fallback for pages that are neither a known ATS nor structurally
 * recognizable as one. It deliberately covers standard controls only; a
 * custom widget needs a site-specific registrar to know how to commit state.
 */
export class GenericInput extends BaseFormInput<any> {
  private static widgets = new WeakMap<HTMLElement, HTMLElement>()

  static async autoDiscover(node: Node = document): Promise<void> {
    const root = node as ParentNode
    const controls = Array.from(
      root.querySelectorAll<GenericControl>(CONTROL_SELECTOR)
    )

    for (const control of controls) {
      if (
        !document.contains(control) ||
        control.closest('.jaf-widget') ||
        control.disabled ||
        ('readOnly' in control && control.readOnly) ||
        !isVisible(control)
      ) {
        continue
      }
      const widget = GenericInput.widgets.get(control)
      if (widget) {
        if (!widget.isConnected) control.parentElement?.appendChild(widget)
        GenericInput.positionWidget(control, widget)
        continue
      }
      // ATS adapters mark either the control or its containing field.
      if (control.closest('[job-app-filler]')) continue
      if (!GenericInput.nameFor(control)) continue
      if (control instanceof HTMLInputElement && control.type === 'radio' && GenericInput.radioGroup(control).some(radio => radio.hasAttribute('job-app-filler'))) continue
      new GenericInput(control)
    }
  }

  fieldType = 'TextInput'
  private get control(): GenericControl { return this.element as GenericControl }

  constructor(control: GenericControl) {
    super(control)
    if (control instanceof HTMLSelectElement) {
      this.fieldType = 'SimpleDropdown'
    } else if (
      control instanceof HTMLInputElement &&
      (control.type === 'checkbox' || control.type === 'radio')
    ) {
      this.fieldType = control.type === 'radio' ? 'BooleanRadio' : 'SingleCheckbox'
    }
  }

  private static labelFor(control: GenericControl): HTMLElement | null {
    if (control instanceof HTMLInputElement && control.labels?.[0]) {
      return control.labels[0]
    }
    if (control instanceof HTMLTextAreaElement && control.labels?.[0]) {
      return control.labels[0]
    }
    if (control instanceof HTMLSelectElement && control.labels?.[0]) {
      return control.labels[0]
    }

    if (control.id) {
      const label = Array.from(document.querySelectorAll('label')).find(
        (candidate) => candidate.htmlFor === control.id
      )
      if (label) return label
    }

    const labelledBy = control.getAttribute('aria-labelledby')
    if (labelledBy) {
      const label = document.getElementById(labelledBy.split(/\s+/)[0])
      if (label) return label
    }

    return null
  }

  private static nameFor(control: GenericControl): string {
    if (control instanceof HTMLInputElement && control.type === 'radio') {
      const legend = control.closest('fieldset')?.querySelector('legend')
      if (legend) return clean(legend.textContent || '')
      if (control.name) return clean(control.name)
    }
    const labelledBy = control.getAttribute('aria-labelledby')
      ?.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ')
    const label = GenericInput.labelFor(control)?.cloneNode(true) as HTMLElement | undefined
    label?.querySelectorAll('.jaf-widget').forEach(widget => widget.remove())
    const labelled = labelledBy || control.getAttribute('aria-label') || label?.textContent
    const fallback =
      control.getAttribute('placeholder') ||
      control.getAttribute('name') ||
      control.id
    return clean(labelled || fallback || '')
  }

  private hasReadablePrompt(): boolean {
    const control = this.control
    if (control instanceof HTMLInputElement && control.type === 'radio') {
      return Boolean(clean(control.closest('fieldset')?.querySelector('legend')?.textContent || ''))
    }
    const label = GenericInput.labelFor(control)?.cloneNode(true) as HTMLElement | undefined
    label?.querySelectorAll('.jaf-widget').forEach(widget => widget.remove())
    const labelledBy = control.getAttribute('aria-labelledby')?.split(/\s+/)
      .map(id => document.getElementById(id)?.textContent || '').join(' ')
    return Boolean(clean(labelledBy || control.getAttribute('aria-label') || label?.textContent ||
      control.getAttribute('placeholder') || ''))
  }

  public get fieldName(): string {
    return GenericInput.nameFor(this.control || this.element as GenericControl)
  }

  public get section(): string {
    const headingFor = (element: Element): string => clean(element.querySelector(':scope > legend, :scope > h2, :scope > h3, :scope > h4, :scope > [role="heading"]')?.textContent || '')
    let entry = this.control.parentElement
    while (entry && entry !== this.control.form && entry !== document.body) {
      const heading = headingFor(entry)
      if (heading) {
        const peers = Array.from(entry.parentElement?.children || []).filter(child =>
          headingFor(child) === heading && child.querySelector(CONTROL_SELECTOR))
        // Number the first experience even before Add another is clicked.
        if (peers.length > 1 || /\b(experience|employment|education|projects?|websites?|links?)\b/i.test(heading)) {
          return /\s+\d+$/.test(heading) ? heading : `${heading} ${peers.indexOf(entry) + 1}`
        }
      }
      entry = entry.parentElement
    }
    if (this.control instanceof HTMLInputElement && ['radio', 'checkbox'].includes(this.control.type)) return ''
    const peers = Array.from(document.querySelectorAll<GenericControl>(CONTROL_SELECTOR)).filter(control =>
      control.form === this.control.form && GenericInput.nameFor(control) === this.fieldName)
    if (peers.length > 1) return `${this.fieldName} ${peers.indexOf(this.control) + 1}`
    return ''
  }

  private static radioGroup(control: HTMLInputElement): HTMLInputElement[] {
    if (!control.name) return [control]
    return Array.from(document.querySelectorAll<HTMLInputElement>('input[type="radio"]')).filter(radio => radio.name === control.name && radio.form === control.form)
  }

  public clickIsInFormfield(event: PointerEvent): boolean {
    if (super.clickIsInFormfield(event)) return true
    return this.control instanceof HTMLInputElement && this.control.type === 'radio' &&
      GenericInput.radioGroup(this.control).some(radio => radio === event.target || Array.from(radio.labels || []).some(label => label.contains(event.target as Node)))
  }

  async answer(path?: FieldPath): Promise<Answer[]> {
    if (!this.hasReadablePrompt()) return []
    const queryPath = path || this.path
    const answers = await super.answer(queryPath)
    // Legacy flat answers belong to the first slot only, never every added link.
    if (!answers.length && queryPath.section === `${this.fieldName} 1`) {
      return this.answer({ ...queryPath, section: '' })
    }
    if (answers.length || queryPath.fieldType === 'TextInput') return answers

    // Generic controls are often saved from the popup as ordinary text
    // records. Reuse those records for native selects and booleans too.
    return super.answer({ ...queryPath, fieldType: 'TextInput' })
  }

  attachReactApp(app: React.ReactNode, inputContainer: HTMLElement): void {
    const rootElement = document.createElement('div')
    rootElement.classList.add('jaf-widget')
    const label = GenericInput.labelFor(inputContainer as GenericControl)
    anchorWidget(rootElement, widgetAnchorFor(label, inputContainer.parentElement || inputContainer))
    GenericInput.widgets.set(inputContainer, rootElement)
    GenericInput.positionWidget(inputContainer as GenericControl, rootElement)
    renderWidget(rootElement, app)
  }

  private static positionWidget(control: GenericControl, widget: HTMLElement): void {
    const anchor = widget.offsetParent as HTMLElement | null
    if (!anchor) return
    if (GenericInput.labelFor(control) && anchor.querySelectorAll(CONTROL_SELECTOR).length === 1) return
    const compact = control instanceof HTMLInputElement && ['radio', 'checkbox'].includes(control.type)
    const field = (compact ? control.closest('fieldset') || GenericInput.labelFor(control) || control : control).getBoundingClientRect()
    const parent = anchor.getBoundingClientRect()
    // Several controls can share a container. Each toolbar belongs above its
    // own control, without inserting wrappers into the host page's layout.
    widget.style.top = `${field.top - parent.top + anchor.scrollTop - anchor.clientTop}px`
    widget.style.left = `${field.right - parent.left + anchor.scrollLeft - anchor.clientLeft}px`
    widget.style.right = 'auto'
    widget.style.transform = 'translate(-100%, -100%)'
  }

  listenForChanges(): void {
    this.element.addEventListener('input', () => this.triggerReactUpdate())
    this.element.addEventListener('change', () => this.triggerReactUpdate())
    this.element.addEventListener('click', () => this.triggerReactUpdate())
  }

  currentValue(): any {
    const control = this.control
    if (control instanceof HTMLInputElement && control.type === 'radio') {
      const checked = GenericInput.radioGroup(control).find(radio => radio.checked)
      return checked ? clean(checked.labels?.[0]?.textContent || checked.value) : ''
    }
    if (control instanceof HTMLSelectElement) {
      return control.value === '' ? '' : control.selectedOptions[0]?.textContent?.trim() || control.value
    }
    if (
      control instanceof HTMLInputElement &&
      (control.type === 'checkbox' || control.type === 'radio')
    ) {
      return control.checked
    }
    return control.value
  }

  public isFilled(current: any, stored: any[]): boolean {
    return stored.some(answer => normalized(current) === normalized(this.answerValueFor(answer)))
  }

  private setValue(value: string): void {
    fillReactTextInput(this.control as HTMLInputElement, value)
  }

  private answerValueFor(answer: any): any {
    return Array.isArray(answer) ? answer[0] : answer
  }

  async fill(): Promise<void> {
    const guard = this.captureFillGuard()
    await fieldFillerQueue.enqueue(async () => {
      guard.check()
      const answers = await guard.wait(this.answer())
      const chosen = answers[0]
      if (!chosen) return

      const value = this.answerValueFor(chosen.answer)
      const control = this.control

      if (control instanceof HTMLInputElement && control.type === 'radio') {
        const option = GenericInput.radioGroup(control).find(radio => !radio.disabled && (normalized(radio.value) === normalized(value) || normalized(radio.labels?.[0]?.textContent) === normalized(value)))
        if (option) setNativeChecked(option, true)
        return
      }

      if (control instanceof HTMLSelectElement) {
        const option = answerChoices(answers).map(value => Array.from(control.options).find(
          candidate => !candidate.disabled && !candidate.closest('optgroup[disabled]') &&
            (normalized(candidate.textContent) === normalized(value) || normalized(candidate.value) === normalized(value))
        )).find(Boolean)
        if (!option) return
        control.value = option.value
        control.dispatchEvent(new Event('change', { bubbles: true }))
        return
      }

      if (
        control instanceof HTMLInputElement &&
        (control.type === 'checkbox' || control.type === 'radio')
      ) {
        const desired =
          typeof value === 'boolean'
            ? value
            : /^(true|yes|1|on)$/i.test(String(value))
        if (typeof value !== 'boolean' && !/^(true|false|yes|no|1|0|on|off)$/i.test(String(value))) return
        setNativeChecked(control, desired)
        return
      }

      const text = String(value ?? '')
      if (control.value === text) return
      this.setValue(text)
      if (chosen.confirmWithEnter) {
        control.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      }
    })
  }

  async clear(): Promise<void> {
    const control = this.control
    if (control instanceof HTMLInputElement && control.type === 'radio') {
      GenericInput.radioGroup(control).filter(radio => !radio.disabled).forEach(radio => setNativeChecked(radio, false))
      return
    }
    if (
      control instanceof HTMLInputElement &&
      (control.type === 'checkbox' || control.type === 'radio')
    ) {
      setNativeChecked(control, false)
      return
    }
    if (control instanceof HTMLSelectElement) {
      control.selectedIndex = -1
      control.dispatchEvent(new Event('change', { bubbles: true }))
      return
    }
    this.setValue('')
  }
}

let listeningForResize = false
export const RegisterInputs = async (node: Node = document): Promise<void> => {
  if (!listeningForResize) {
    listeningForResize = true
    window.addEventListener('resize', () => { void GenericInput.autoDiscover(document) })
  }
  await GenericInput.autoDiscover(node)
}
