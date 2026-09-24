import { registeredInputs } from './app/services/formFields/baseFormInput'
import { PageAction, PageActionResult } from '@src/shared/utils/pageActions'

type PageActionOptions = {
  overwrite?: boolean
  inputs?: ReturnType<typeof registeredInputs>
}

export const hasValue = (value: any): boolean => {
  if (value === null || value === undefined || value === false) return false
  if (typeof value === 'string') return value.trim().length > 0
  if (Array.isArray(value)) return value.some(hasValue)
  if (typeof value === 'object') return Object.values(value).some(hasValue)
  return true
}

let pending: Promise<unknown> = Promise.resolve()

export const runPageAction = (action: PageAction, options: PageActionOptions = {}): Promise<PageActionResult> => {
  const operation = pending.then(async () => {
    const inputs = options.inputs || registeredInputs()
    const unsupported = Array.from(document.querySelectorAll<HTMLElement>('input[type="password"], input[type="file"], [contenteditable="true"], [role="combobox"]')).filter(element =>
      !element.closest('[job-app-filler], .jaf-widget') && element.getBoundingClientRect().height > 0
    ).length
    const result: PageActionResult = { action, total: inputs.length, changed: 0, unchanged: 0, failed: 0, unsupported }
    for (const input of inputs) {
      try {
        if (!document.contains(input.element)) { result.unchanged++; continue }
        const before = input.currentValue()
        if (action === 'fill' && !options.overwrite && (input.userEdited || hasValue(before))) {
          result.unchanged++
          continue
        }
        await input[action]()
        input.triggerReactUpdate()
        const after = input.currentValue()
        if (JSON.stringify(before) === JSON.stringify(after)) result.unchanged++
        else result.changed++
      } catch (error) {
        if (error?.name === 'FillCancelledError') result.unchanged++
        else result.failed++
      }
    }
    return result
  })
  pending = operation.catch(() => {})
  return operation
}
