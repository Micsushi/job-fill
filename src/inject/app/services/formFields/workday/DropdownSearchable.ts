import { AnswerValueBackupStrings } from '../../../MoreInfoPopup/AnswerDisplay/AnswerValueDisplay/AnswerValueBackupStrings'

import { sleep } from '@src/shared/utils/async'
import fieldFillerQueue from '@src/shared/utils/fieldFillerQueue'
import { getElement, getElements, waitForElement } from '@src/shared/utils/getElements'
import { scrollBack } from '@src/shared/utils/scroll'
import { Answer } from '@src/shared/utils/types'
import { AnswerValueMethods } from '../baseFormInput'
import { WorkdayBaseInput } from './WorkdayBaseInput'
import { controlEvents, fillReactTextInput } from '../utils'
import { xpaths } from './xpaths'
import { answerValueInitList } from '../../../hooks/answerValueInit'
import { useEditableAnswerState, EditableAnswer } from '../../../hooks/useEditableAnswerState'

export class DropdownSearchable extends WorkdayBaseInput<
  string[] | null
> {
  editableAnswerHook = useEditableAnswerState
  static XPATH = xpaths.SEARCHABLE_SINGLE_DROPDOWN
  fieldType = 'SimpleDropdown'
  public get answerValue() {
    return {
      ...super.answerValue,
      displayComponent: AnswerValueBackupStrings,
      init: answerValueInitList,
      prepForSave: (values: [string, boolean][]) =>
        values.map(([value, editable]) => value),
      prepForFill: (answers: EditableAnswer[]): string[] => {
        return super.answerValue.prepForFill(answers).flat()
      },
    } as AnswerValueMethods
  }

  /**
   * A change is when an answer element is added or removed.
   */
  listenForChanges(): void {
    const observer = new MutationObserver((mutations: MutationRecord[]) => {
      const XPATH = `.//ul[@data-automation-id='selectedItemList']`
      if (getElement(mutations, XPATH)) {
        this.triggerReactUpdate()
      }
    })
    observer.observe(this.multiSelectContainerElement, {
      childList: true,
      subtree: true,
    })
  }

  // CURRENT VALUE AND IS FILLED
  get selectedItemElementXpath(): string {
    return [".//ul[@data-automation-id='selectedItemList']", '//li'].join('')
  }
  get selectedItemElement(): HTMLElement {
    const XPATH = this.selectedItemElementXpath
    return getElement(this.element, XPATH)
  }

  currentValue(): string {
    if (this.selectedItemElement) {
      return this.selectedItemElement.textContent
    }
  }

  public get fieldSnapshot(): Answer {
    return {
      path: this.path,
      answer: [this.currentValue()],
    }
  }

  // CLOSE DROPDOWN AFTER FILL.
  /**
   * This element's id is used to identify the dropdown element,
   * since the dropdown is a popup and not a direct child of this
   * field.
   */
  get multiSelectContainerElement(): HTMLElement {
    return getElement(
      this.element,
      ".//div[@data-automation-id='multiSelectContainer']"
    )
  }

  get dropdownId(): string {
    return this.multiSelectContainerElement.getAttribute('id')
  }

  get dropdownElementXpath(): string {
    return [
      './/body',
      "/div[@data-automation-widget='wd-popup']",
      `[.//div[@data-associated-widget='${this.dropdownId}']]`,
    ].join('')
  }

  async dropdownElement(): Promise<HTMLElement | undefined | null> {
    await sleep(100)
    return await waitForElement(document, this.dropdownElementXpath, {
      timeout: 1000,
    })
  }

  public clickIsInFormfield(e: PointerEvent): boolean {
    const target = e.target as HTMLElement
    return (
      super.clickIsInFormfield(e) ||
      Boolean(target.closest(`[data-associated-widget='${this.dropdownId}']`))
    )
  }

  /**
   * I couldn't find the function that would close it reliably,
   * so just remove the whole dropdown element. Ugly, but better
   * than nothing.
   */
  private async closeDropdown() {
    const dropdownElement = await this.dropdownElement()
    if (dropdownElement) {
      dropdownElement.remove()
    }
  }

  // FILL
  get inputElement(): HTMLElement {
    return getElement(this.element, './/input')
  }

  isFilled(current: string, stored: string[]) {
    return stored.some((answer) => {
      return answer === current
    })
  }

  async clear(): Promise<void> {
    for (const button of getElements(this.element, ".//ul[@data-automation-id='selectedItemList']//button[@data-automation-id='DELETE_charm']")) {
      button.click()
    }
    await super.clear()
  }

  /**
   * FILL PROCESS
   * This field can be filled by typing a query into the `inputElement`
   * and hitting tab or enter. The dropdown doesn't need to be opened.
   * on tab down, a the value of e.target is used to search for
   * and select the correct answer, if available.
   * Therefore, filling is as simple as calling the onKeyDown method of the react input el.
   *
   * FILL CONFIRMATION
   * after filling, we wait for the appearance an asnswer element that contains
   * the correct answer
   *
   * Doing this may open the dropdown, so it needs to be closed.
   * if awaiting for the the fill method, the dropdown is closed asynchronously
   */
  async fill(): Promise<void> {
    const guard = this.captureFillGuard()
    await guard.wait(fieldFillerQueue.enqueue(async () => {
      guard.check()
      await guard.wait(scrollBack(async () => {
        guard.check()
        const answers = await guard.wait(this.answer())
        const answerValues = answers
          .map((answer: Answer) => answer.answer)
          .flat()
        if (answerValues.length > 0) {
          const answerList = structuredClone(answerValues)
          await guard.wait(sleep(500))
          while (answerList.length > 0) {
            const answer = answerList.shift()
            // search for answer
            fillReactTextInput(this.inputElement as HTMLInputElement, answer)
            controlEvents(this.inputElement).onKeyDown({
              key: 'Tab',
            })
            // break if the selected item matches our answer
            const el = await guard.wait(waitForElement(
              this.element,
              this.selectedItemElementXpath,
              { timeout: 500 }
            ))
            if (el && this.isFilled(el.innerText, answerValues)) {
              break
            }
            // Select only an exact visible match in this field's own popup.
            const dropdownElement = await guard.wait(this.dropdownElement())
            const firstChoice =
              dropdownElement &&
              getElements(
                dropdownElement,
                ".//div[@data-automation-id='promptOption']"
              ).find(option => option.getBoundingClientRect().height > 0 && option.innerText.trim().toLowerCase() === String(answer).trim().toLowerCase())
            if (firstChoice) {
              firstChoice.click()
              break
            }
          }
          this.closeDropdown() // asynchronously
        }
      }))
    }))
  }
}
