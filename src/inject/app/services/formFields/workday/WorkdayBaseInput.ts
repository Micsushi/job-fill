import { renderWidget } from '../../../App'
import { getElement } from '@src/shared/utils/getElements'
import { BaseFormInput } from '../baseFormInput'
import { clearFormControls } from '../utils'
import { anchorWidget, widgetAnchorFor } from '../utils/widgetAnchor'

export abstract class WorkdayBaseInput<
  AnswerType
> extends BaseFormInput<AnswerType> {

  private static readonly HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6, [role="heading"]'

  private static headingIn(element: Element | null): string {
    return element?.querySelector(WorkdayBaseInput.HEADING_SELECTOR)?.textContent?.trim().replace(/\s+/g, ' ') || ''
  }

  private repeatingSection(heading: string): { heading: string; index: number } | null {
    let candidate = this.element.parentElement
    while (candidate && candidate !== document.body) {
      const parent = candidate.parentElement
      if (parent) {
        const entries = Array.from(parent.children).filter((child): child is HTMLElement =>
          child instanceof HTMLElement && Boolean(child.querySelector('[data-automation-id^="formField-"]'))
        )
        const candidateHeading = WorkdayBaseInput.headingIn(candidate) || heading
        const matching = entries.filter(entry => WorkdayBaseInput.headingIn(entry) === candidateHeading)
        const index = matching.indexOf(candidate)
        if (candidateHeading && index >= 0 && (matching.length > 1 || /\b(experience|employment|education|projects?|websites?|links?)\b/i.test(candidateHeading))) {
          return { heading: candidateHeading, index }
        }
      }
      candidate = parent
    }
    return null
  }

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
    if (/\s+\d+$/.test(heading)) return heading
    if (heading) {
      const entry = this.element.closest('fieldset, div[role="group"]')
      const container = entry?.parentElement
      if (entry && container?.matches('[data-automation-id*="panelSet"], [data-automation-id*="formSection"], [data-automation-id*="section"]')) {
        const entries = Array.from(container.children).filter(child => child.matches('fieldset, div[role="group"]'))
        if (entries.includes(entry)) return `${heading} ${entries.indexOf(entry) + 1}`
      }
    }
    const repeated = this.repeatingSection(heading)
    // Some Workday entries already include their number in the heading.
    return repeated
      ? /\s+\d+$/.test(repeated.heading)
        ? repeated.heading
        : `${repeated.heading} ${repeated.index + 1}`
      : heading
  }

  /**
   * Reset every control in this field.
   */
  async clear(): Promise<void> {
    clearFormControls(this.element)
    this.triggerReactUpdate()
  }

}
