import React, { FC } from 'react'
import { getElement, getElements } from '@src/shared/utils/getElements'
import { v4 as uuid4 } from 'uuid'
import { Answer, FieldPath } from '@src/shared/utils/types'
import { AnswerValueSingleString } from '../../MoreInfoPopup/AnswerDisplay/AnswerValueDisplay/AnswerValueSingleString'
import stringMatch from '@src/shared/utils/stringMatch'
import { App } from '../../App'
import { SaveButtonClickHndler, saveButtonClickHandlers } from '../../hooks/saveButtonClickHandlers'
import { EditableAnswer, useEditableAnswerState } from '../../hooks/useEditableAnswerState'
import { contentScriptAPI } from '../contentScriptApi'
import { debugError, debugLog } from '@src/shared/utils/debug'
import { captureFillGuard } from './utils/fillGuard'

export type AnswerValueMethods = {
  displayComponent: FC<{ id: number }>
  init: (_: any) => any
  prepForSave: (_: any) => any
  prepForFill: (answers: EditableAnswer[]) => any[]
}

/**
 * These pages re-render and can drop our widget while leaving the field in
 * place. The marker attribute alone would leave that field permanently
 * without controls, so a missing widget counts as unregistered.
 *
 * Bounded on purpose: if a widget ever landed outside its field this check
 * could never be satisfied, and an unbounded retry would rebuild it on every
 * mutation forever.
 */
const MAX_REATTACHMENTS = 3

export function isRegistered(el: HTMLElement): boolean {
  if (!el.hasAttribute('job-app-filler')) return false
  if (el.querySelector('.jaf-widget')) return true

  const attempts = Number(el.getAttribute('jaf-reattach') || '0')
  if (attempts >= MAX_REATTACHMENTS) return true
  el.setAttribute('jaf-reattach', String(attempts + 1))
  return false
}

/**
 * Every field that has been registered on this page, so page level actions
 * (fill everything / clear everything) have something to iterate over.
 * Entries whose element has left the DOM are dropped on read.
 */
const registry = new Set<BaseFormInput<any>>()

// Custom menu selections may update React state without input/change events.
// Include adapter-owned portaled menus, but exclude the extension's own UI.
for (const type of ['click', 'keydown', 'drop']) {
  document.addEventListener(type, event => {
    if (!event.isTrusted || (event.target as HTMLElement)?.closest?.('.jaf-widget')) return
    for (const input of registeredInputs()) {
      if (input.clickIsInFormfield(event as PointerEvent)) {
        input.editRevision++
        if (type === 'drop') input.userEdited = true
      }
    }
  }, true)
}

export function registeredInputs(): BaseFormInput<any>[] {
  for (const input of registry) {
    if (!document.contains(input.element)) {
      registry.delete(input)
    }
  }
  return Array.from(registry)
}

export function isVisible(el: HTMLElement): boolean {
  return el.getBoundingClientRect().height > 0
}

export abstract class BaseFormInput<AnswerType> {
  public userEdited = false
  public editRevision = 0
  protected captureFillGuard() { return captureFillGuard(this) }
  public editableAnswerHook = useEditableAnswerState
  public saveButtonClickHandler: SaveButtonClickHndler =
    saveButtonClickHandlers.basic
  /** Supports Markdown */
  fieldNotice: string | null
  fieldNoticeLink: {
    url: string
    display: string
  }

  public get answerValue(): AnswerValueMethods {
    return {
      displayComponent: AnswerValueSingleString,
      init: (answer) => structuredClone(answer),
      prepForSave: (_) => _,
      prepForFill: (answers) => answers.map((a) => a.originalAnswer.answer),
    }
  }

  /**
   * The xpath used to identify the element.
   * Ususally an enclosing div since the label is contained within.
   */
  static XPATH: string
  /**
   * The parent element of the field. Should include the field and the
   * label.
   */
  element: HTMLElement
  uuid: string
  /**
   * used to send message events from this class to the rendered
   * react app.
   */
  reactMessageEventId: `reactMessage-${string}`
  /**
   * Should be the subclasses name. `this.constructor.name` doesn't
   * work because the name changes when the js is minified and this name
   * is used as part of the path to the answer.
   */
  fieldType: string

  /**
   * for fill errors.
   */
  public error: string | null

  abstract attachReactApp(
    app: React.ReactNode,
    inputContainer: HTMLElement
  ): void

  constructor(element: HTMLElement) {
    this.element = element
    // Hydration can replace only the widget, leaving its field and old backend.
    for (const input of registry) {
      if (input.element === element) {
        this.userEdited = input.userEdited
        this.editRevision = input.editRevision
        registry.delete(input)
      }
    }
    // Native checkbox .click() emits trusted input/change events synchronously.
    // Those are extension/page-script changes, not a person typing or choosing.
    let scriptClick = false
    element.addEventListener('click', event => {
      scriptClick = !event.isTrusted
      queueMicrotask(() => { scriptClick = false })
    }, true)
    for (const type of ['input', 'change']) {
      element.addEventListener(type, event => {
        if (event.isTrusted && !scriptClick && (event.target as HTMLElement)?.classList?.contains('jaf-widget') !== true) {
          this.userEdited = true
          this.editRevision++
        }
      }, true)
    }
    this.uuid = uuid4()
    this.reactMessageEventId = `reactMessage-${this.uuid}`
    /** prevents the element from being registered twice */
    this.element.setAttribute('job-app-filler', this.uuid)
    this.listenForChanges()
    registry.add(this)
    this.attachReactApp(<App backend={this} />, element)
  }

  static async autoDiscover(node: Node = document) {
    const elements = getElements(node, this.XPATH)
    elements.forEach((el) => {
      if (isRegistered(el)) {
        return
      }
        // @ts-ignore
        new this(el)
    })
  }

  /**
   * Listen for changes on the form field of the job site.
   * Logic depends on field structure
   * call `triggerReactUpdate` on each change.
   * This method is ususally field specific.
   */
  abstract listenForChanges(): void

  /**
   * communicate with the react display element by dispatching
   * an event on the form field parent element for which the react
   * display element is listening for.
   */
  triggerReactUpdate() {
    this.element.dispatchEvent(new CustomEvent(this.reactMessageEventId))
  }

  public get page(): string {
    return getElement(document, './/h2')?.innerText || ''
  }

  /**
   * can sometimes be overriden but is mostly the same.
   * Default is first nonblank label or legend.
   */

  get labelElement(): HTMLElement {
    const XPATH = [
      './/*[self::label or self::legend]',
      "[.//text()[(normalize-space() != '')]]",
    ].join('')
    return getElement(this.element, XPATH)
  }
  public get fieldName(): string {
    return this.labelElement?.innerText
  }

  /**
   * A section is a grouping of fields that can be repeating
   * e.g. work history.
   * In such cases the form field name can appear twice on a page.
   *
   * Job site specific
   */
  public get section(): string {
    // must always return a string, even a blank one
    return ''
  }

  public get path(): FieldPath {
    return {
      page: this.page,
      section: this.section,
      fieldType: this.fieldType,
      fieldName: this.fieldName,
    }
  }

  abstract currentValue(): any

  public get fieldSnapshot(): Answer {
    return {
      path: this.path,
      answer: this.currentValue(),
    }
  }

  /**
   * What the save buttons should store. Defaults to whatever is typed in the
   * field. Field types whose value isn't readable as plain text (file uploads)
   * override this, and return null when there is nothing to capture.
   */
  async fieldSnapshotForSave(): Promise<Answer | null> {
    return this.fieldSnapshot
  }

  async save(answer: Answer): Promise<Answer> {
    try {
      const response = await contentScriptAPI.send('saveAnswer', answer)
      return response.data
    } catch (err) {
      console.warn('Job Fill: Failed to save answer', err)
      throw err
    }
  }

  async deleteAnswer(id: number): Promise<boolean> {
    try {
      const res = await contentScriptAPI.send('deleteAnswer', id)
      return Boolean(res.ok)
    } catch (err) {
      console.warn('Job Fill: Failed to delete answer', err)
      return false
    }
  }

  async answer(path?: FieldPath): Promise<Answer[]> {
    try {
      path = path || this.path
      const res = await contentScriptAPI.send('getAnswer', path)
      if (res.ok) {
        debugLog('lookup', path, `-> ${res.data.length} answer(s)`)
        return res.data
      } else {
        debugError('lookup rejected', path, res)
        return []
      }
    } catch (err) {
      debugError('lookup failed', path, err)
      return []
    }
  }

  public clickIsInFormfield(e: PointerEvent) {
    return e.composedPath().includes(this.element)
  }

  public isFilled(current: any, stored: any[]): boolean {
    return stored.some((answer) => stringMatch.exact(current, answer))
  }

  /**
   * general logic that applies to all fields.
   *
   * for most fields it's enough to put the actual filling logic in the `fillField` method.
   */
  abstract fill(): Promise<void>

  /**
   * Reset the field to empty. Overridden per platform; the default is a no-op
   * so a field type that has no sensible "empty" is simply skipped by
   * page level clearing.
   */
  async clear(): Promise<void> {}
}
