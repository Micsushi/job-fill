import { getElement } from '@src/shared/utils/getElements'
import stringMatch from '@src/shared/utils/stringMatch'
import { LeverBaseInput } from './LeverBaseInput'
import { answerChoices } from '../utils'

export class Dropdown extends LeverBaseInput<string> {
  static XPATH = [
    './/li[contains(@class, "application-question")]',
    '[.//select]',
  ].join('')

  fieldType = 'LeverDropdown'

  get selectElement(): HTMLSelectElement {
    return getElement(this.element, './/select') as HTMLSelectElement
  }

  listenForChanges(): void {
    const el = this.selectElement
    if (!el) return
    el.addEventListener('change', () => this.triggerReactUpdate())
  }

  currentValue(): string {
    const sel = this.selectElement
    if (!sel || sel.selectedIndex < 0 || sel.value === '') return ''
    return sel.options[sel.selectedIndex]?.text?.trim() || sel.value || ''
  }

  async fill(): Promise<void> {
    const guard = this.captureFillGuard()
    const answers = await guard.wait(this.answer())
    if (answers.length > 0 && this.selectElement) {
      const sel = this.selectElement
      for (const value of answerChoices(answers)) {
        const answerVal = value.trim().toLowerCase()
        for (let i = 0; i < sel.options.length; i++) {
          const opt = sel.options[i]
          if (opt.disabled || opt.closest('optgroup[disabled]')) continue
          const optText = opt.text.trim().toLowerCase()
          const optVal = opt.value.trim().toLowerCase()
          if (
            optText === answerVal ||
            stringMatch.exact(optText, answerVal) ||
            optVal === answerVal
          ) {
            sel.selectedIndex = i
            sel.value = opt.value
            sel.dispatchEvent(new Event('change', { bubbles: true }))
            return
          }
        }
      }
    }
  }
}
