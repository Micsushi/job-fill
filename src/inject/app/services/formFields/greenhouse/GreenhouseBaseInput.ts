import { renderWidget } from '../../../App'
import { anchorWidget, widgetAnchorFor } from '../utils/widgetAnchor'
import { BaseFormInput, isRegistered, isVisible } from '../baseFormInput'
import { getElement, getElements } from '@src/shared/utils/getElements'
import { clearFormControls } from '../utils'

export abstract class GreenhouseBaseInput<
  AnswerType
> extends BaseFormInput<AnswerType> {
  abstract inputElement(): HTMLInputElement
  static async autoDiscover(node: Node = document) {
    const elements = getElements(node, this.XPATH)
    elements.forEach((el) => {
      if (isRegistered(el) || !isVisible(el)) {
        return
      }
        // @ts-ignore
        new this(el)
    })
  }
  /**
   * needed to display the widget before.
   */
  inputDisplayElement(): HTMLElement {
    return this.inputElement()
  }

  public get fieldName() {
    return super.fieldName?.replace("j\n\na\n\nf", "")
  }

  sectionElement(): HTMLElement {
    return getElement(
      this.element,
      `ancestor::div[@jaf-section]`
    )
  }

  get section(): string {
    return this.sectionElement()?.getAttribute('jaf-section') || ""
  }

  async clear(): Promise<void> {
    clearFormControls(this.element)
    this.triggerReactUpdate()
  }
  /**
   * Attach widget between label and field
   */
  attachReactApp(app: React.ReactNode, inputContainer: HTMLElement) {
    const rootElement = document.createElement('div')
    rootElement.classList.add('jaf-widget')
    anchorWidget(rootElement, widgetAnchorFor(this.labelElement, this.element))
    renderWidget(rootElement, app)
  }
}
