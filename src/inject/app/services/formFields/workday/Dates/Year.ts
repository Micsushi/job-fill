import fieldFillerQueue from '@src/shared/utils/fieldFillerQueue'
import { getElement } from '@src/shared/utils/getElements'
import { WorkdayBaseInput } from '../WorkdayBaseInput'
import { setupChangeListener, fillDatePart } from './utils'
import { xpaths } from '../xpaths'

export class Year extends WorkdayBaseInput<string> {
  static XPATH = xpaths.YEAR
  fieldType = 'Year'
  listenForChanges(): void {
    setupChangeListener(this)
  }

  get yearInputElement(): HTMLInputElement {
    return getElement(
      this.element,
      ".//input[@aria-label='Year']"
    ) as HTMLInputElement
  }
  currentValue() {
    return this.yearInputElement.value
  }

  get wrapperElement(): HTMLElement {
    return getElement(
      this.element,
      ".//div[@data-automation-id='dateInputWrapper']"
    )
  }

  public isFilled(current: any, stored: any[]): boolean {
    return stored[0] === current
  }

  async fill(): Promise<void> {
    const guard = this.captureFillGuard()
    await guard.wait(fieldFillerQueue.enqueue(async () => {
      guard.check()
      const answers = await guard.wait(this.answer())
      const isFilled = this.isFilled(
        this.currentValue(),
        answers.map((a) => a.answer)
      )
      if (answers.length > 0 && !isFilled) {
        const year = answers[0]?.answer
        await guard.wait(fillDatePart(this.yearInputElement, year))
      }
    }))
  }
}
