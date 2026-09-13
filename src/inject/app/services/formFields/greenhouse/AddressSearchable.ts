import { AnswerValueBackupStrings } from '../../../MoreInfoPopup/AnswerDisplay/AnswerValueDisplay/AnswerValueBackupStrings'
import fieldFillerQueue from '@src/shared/utils/fieldFillerQueue'
import { getElement, waitForElement } from '@src/shared/utils/getElements'
import { GreenhouseBaseInput } from './GreenhouseBaseInput'
import { xpaths } from './xpaths'
import { answerValueInitList } from '../../../hooks/answerValueInit'
import { EditableAnswer } from '../../../hooks/useEditableAnswerState'
import { fillReactTextInput } from '../utils'
import { xpathString } from '@src/shared/utils/xpath'


export class AddressSearchable extends GreenhouseBaseInput<any> {
  static XPATH = xpaths.ADDRESS_SEARCH_FIELD
  fieldType = 'SimpleDropdown'
  public get answerValue() {
    return {
      ...super.answerValue,
      displayComponent: AnswerValueBackupStrings,
      init: answerValueInitList,
      prepForSave: (values: [string, boolean][]) => {
        return values.map(([value, editable]) => value)
      },
      prepForFill: (answers: EditableAnswer[]): string[] => {
        return super.answerValue.prepForFill(answers).flat()
      },
    }
  }

  public get fieldSnapshot() {
    return {
      path: this.path,
      answer: [this.currentValue()],
    }
  }

  inputElement(): HTMLInputElement {
    return getElement(
      this.element,
      ".//input[@type='text']"
    ) as HTMLInputElement
  }

  listenForChanges(): void {
    const observer = new MutationObserver((mutationsList) => {
      this.triggerReactUpdate()
    })

    // Set the observer to watch for attribute changes
    observer.observe(this.autoCompleteElement, {
      attributes: true,
      attributeFilter: ['value'],
    })
  }

  get autoCompleteElement(): HTMLElement {
    return getElement(this.element, './/auto-complete')
  }

  currentValue() {
    return this.autoCompleteElement.getAttribute('value') || ''
  }

  async fill(): Promise<void> {
    const guard = this.captureFillGuard()
    const answers = await guard.wait(this.answer())
    await guard.wait(fieldFillerQueue.enqueue(async () => {
      guard.check()
      if (this.inputElement && answers.length > 0) {
        for (const value of answers.flatMap(answer => Array.isArray(answer.answer) ? answer.answer : [answer.answer])) {
          fillReactTextInput(this.inputElement(), value)
          await guard.wait(waitForElement(this.element, './/auto-complete[@open]', {
            timeout: 1500,
          }))
          const correctAnswerXpath = [
            './/ul/li',
            `[text() = ${xpathString(String(value))}]`,
          ].join('')
          const correctAnswerElement = getElement(
            this.element,
            correctAnswerXpath
          )
          correctAnswerElement && correctAnswerElement.click()
          if (this.currentValue() === value) {
            return
          }
        }
      }
    }))
  }
}
