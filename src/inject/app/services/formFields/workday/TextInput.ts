import fieldFillerQueue from '@src/shared/utils/fieldFillerQueue'
import { getElement } from '@src/shared/utils/getElements'
import { fillReactTextInput, controlEvents } from '../utils'
import { WorkdayBaseInput } from './WorkdayBaseInput'
import { xpaths } from './xpaths'

export class TextInput extends WorkdayBaseInput<string | null> {
  static XPATH = xpaths.TEXT_INPUT
  fieldType = 'TextInput'

  listenForChanges() {
    this.element.addEventListener('input', () => this.triggerReactUpdate())
    this.inputElement.addEventListener('blur', () => this.triggerReactUpdate())
  }

  get inputElement(): HTMLInputElement {
    return getElement(this.element, './/input') as HTMLInputElement
  }

  public currentValue(): string | null {
    return this.inputElement.value
  }

  public isFilled(current: any, stored: any[]): boolean {
    return current === stored[0]
  }

  /**
   * first set the value of the input element (this alone is NOT enough ).
   * then fire onChange event for elements that update state that way or
   * onBlur event (usually elements that have client side validation)
   *
   * The reason we set the value of the input element first is in some cases the
   * the blur event fires before react is able to update the value attr of the
   * input element. What ends up happening is the fill method fills the field but
   * the listenForChanges method gets the blur event with the target.value still blank
   * and goes ahead calls onBlur again (i think) which sets react state to be a blank string.
   */
  async fill() {
    const guard = this.captureFillGuard()
    await guard.wait(fieldFillerQueue.enqueue(async () => {
      guard.check()
      const answers = await guard.wait(this.answer())
      if (
        answers.length > 0 &&
        !this.isFilled(
          this.currentValue(),
          answers.map((a) => a.answer)
        )
      ) {
        const firstAnswer = answers[0]
        const input = this.inputElement
        if (!input) return
        const val = String(firstAnswer.answer ?? '')

        const prototype = Object.getPrototypeOf(input)
        const prototypeValueSetter = Object.getOwnPropertyDescriptor(
          prototype,
          'value'
        )?.set
        if (prototypeValueSetter) {
          prototypeValueSetter.call(input, val)
        } else {
          input.value = val
        }

        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.dispatchEvent(new Event('change', { bubbles: true }))

        const reactProps = controlEvents(input)
        if (reactProps?.onChange) {
          reactProps.onChange({ target: input, currentTarget: input })
        }
        if (reactProps?.onBlur) {
          reactProps.onBlur({ target: input, currentTarget: input })
        }
      }
    }))
  }
}
