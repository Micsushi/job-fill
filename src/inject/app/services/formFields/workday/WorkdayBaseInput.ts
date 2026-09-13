import { renderWidget } from '../../../App'
import { getElement } from '@src/shared/utils/getElements'
import { BaseFormInput } from '../baseFormInput'
import { clearFormControls } from '../utils'
import { anchorWidget, widgetAnchorFor } from '../utils/widgetAnchor'

export abstract class WorkdayBaseInput<
  AnswerType
> extends BaseFormInput<AnswerType> {

  attachReactApp(
    app: React.ReactNode,
    inputContainer: HTMLElement
  ) {
    const rootElement = document.createElement('div')
    rootElement.classList.add('jaf-widget')
    anchorWidget(rootElement, widgetAnchorFor(this.labelElement, this.element))
    renderWidget(rootElement, app)
  }


  get sectionLabelXpath(): string {
    const primaryXpath = [
      'ancestor::fieldset', // get the nearest ancestor fieldset element
      '/parent::div', // get parent div element of above fieldset element
      `[.//div[@job-app-filler='${this.uuid}']]`, // the above div/fieldset element must contain this forminput's main element.
      '[1]', // first (nearest) div/fieldset to match this criteria
      '//h4', // get the h4 child of the above div/fieldset. 
    ].join('')

    /**
     * different method found occasionally
     */
    const secondaryXpath = [ 
      'ancestor::div[@role="group"][1]', // nearest ancestor div roll group
      `[.//div[@job-app-filler='${this.uuid}']]`, // the above div/fieldset element must contain this forminput's main element.
      "[1]",
      "//h4[@id]" // h4 needs an id attribute because repeating sections will reference that id, but non-repeating sections with h4s won't.
    ].join("")

    return `(${primaryXpath} | ${secondaryXpath})`
  }

  get sectionLabelElement(): HTMLElement {
    return getElement(this.element, this.sectionLabelXpath)
  }
  
  public get section(): string {
    const heading = this.sectionLabelElement?.innerText?.trim() || ''
    if (!heading || /\s+\d+$/.test(heading)) return heading
    const entry = this.element.closest('fieldset, div[role="group"]')
    const container = entry?.parentElement
    if (!entry || !container?.matches('[data-automation-id*="panelSet"], [data-automation-id*="formSection"], [data-automation-id*="section"]')) return heading
    const entries = Array.from(container.children).filter(child => child.matches('fieldset, div[role="group"]'))
    return entries.includes(entry) ? `${heading} ${entries.indexOf(entry) + 1}` : heading
  }

  /**
   * Reset every control in this field.
   */
  async clear(): Promise<void> {
    clearFormControls(this.element)
    this.triggerReactUpdate()
  }

}
