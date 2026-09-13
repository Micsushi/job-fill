import fieldFillerQueue from "@src/shared/utils/fieldFillerQueue";
import { getElement } from "@src/shared/utils/getElements";
import { GreenhouseBaseInput } from "./GreenhouseBaseInput";
import { xpaths } from './xpaths'
import { fillReactTextInput } from '../utils'

export class TextInput extends GreenhouseBaseInput<any> {
  static XPATH = xpaths.TEXT_FIELD
  fieldType = 'TextInput'

  inputElement(): HTMLInputElement {
    return getElement(this.element, ".//input[@type='text']") as HTMLInputElement
  }

  listenForChanges(): void {
    this.inputElement()?.addEventListener("input", () => {
      this.triggerReactUpdate()
    })
  }
  currentValue() {
    return this.inputElement()?.value
  }
  async fill(): Promise<void> {
    const guard = this.captureFillGuard()
    const answers = await guard.wait(this.answer())
    if (this.inputElement() && answers.length > 0){
      const firstAnswer = answers[0]
      await guard.wait(fieldFillerQueue.enqueue(async () => {
        guard.check()
        fillReactTextInput(this.inputElement(), firstAnswer.answer)
      }))
    }
  }
  
}
