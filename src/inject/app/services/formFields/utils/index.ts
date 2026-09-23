import { getElements } from '@src/shared/utils/getElements'
import { Answer } from '@src/shared/utils/types'

/** Ordered alternatives for single-choice controls, including saved backups. */
export const answerChoices = (answers: Answer[]): string[] =>
  answers.flatMap(({ answer }) => Array.isArray(answer) ? answer : [answer])
    .filter((value): value is string => typeof value === 'string' && value.trim() !== '')

/**
 * Native events work across isolated worlds without exposing page functions
 * or sending saved records through the DOM. Only the chosen value reaches
 * the host control, exactly as it does during a normal fill.
 */
export const controlEvents = (element: HTMLElement): any => {
  if (!element) return undefined
  const fire = (event: Event) => element.dispatchEvent(event)
  const mouse = (type: string) => () => fire(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }))
  return {
    onClick: mouse('click'),
    onMouseDown: mouse('mousedown'),
    onMouseUp: mouse('mouseup'),
    onBlur: () => {
      element.blur()
      fire(new FocusEvent('focusout', { bubbles: true }))
    },
    onKeyDown: (event: KeyboardEventInit = {}) => fire(new KeyboardEvent('keydown', { ...event, bubbles: true, cancelable: true })),
    onChange: (event: any = {}) => {
      const files = event.target?.files
      if (files && element instanceof HTMLInputElement && element.type === 'file') {
        const transfer = new DataTransfer()
        Array.from(files as File[]).forEach(file => transfer.items.add(file))
        element.files = transfer.files
      }
      fire(new Event('input', { bubbles: true }))
      fire(new Event('change', { bubbles: true }))
    },
    onDrop: (event: any) => {
      const transfer = new DataTransfer()
      Array.from(event.dataTransfer.files as File[]).forEach(file => transfer.items.add(file))
      fire(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }))
    },
  }
}

type TextFillEvent = 'onChange' | 'onBlur'
type fillReactTextInputOptions = { eventName?: TextFillEvent }
const defaultOptions: fillReactTextInputOptions = {
  eventName: 'onChange',
}
export const fillReactTextInput = (
  input: HTMLInputElement,
  value: string,
  config: fillReactTextInputOptions = defaultOptions
): void => {
  if (!input) return
  const val = String(value ?? '')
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

  if (config.eventName === 'onBlur') controlEvents(input).onBlur()
}


/**
 * EventListener-like interface for characterData mutations.
 */
export const addCharacterMutationObserver = (
  element: Node,
  callback: () => any
): void => {
  const observer = new MutationObserver((mutations: MutationRecord[]) => {
    if (mutations.some((mutation) => mutation.type === 'characterData')) {
      callback()
    }
  })
  observer.observe(element, {
    characterData: true,
    childList: true,
    subtree: true,
  })
}


/**
 * Empty every native control inside a field.
 *
 * Goes through `fillReactTextInput` so the value is pushed back through the
 * framework rather than only set on the DOM node: Greenhouse, Lever and
 * Workday are all controlled, and a bare `.value = ""` is reverted on the
 * next render.
 */
export const setNativeChecked = (control: HTMLInputElement, checked: boolean): void => {
  if (control.checked === checked) return
  if (control.type !== 'radio' || checked) control.click()
  else {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')?.set?.call(control, false)
    controlEvents(control).onChange()
  }
}

export const clearFormControls = (element: HTMLElement): void => {
  const controls = getElements(
    element,
    './/input | .//textarea | .//select'
  ) as (HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement)[]

  controls.forEach((control) => {
    if (control.disabled || ('readOnly' in control && control.readOnly)) return

    if (control instanceof HTMLSelectElement) {
      control.selectedIndex = Array.from(control.options).findIndex(option => option.value === '')
      controlEvents(control).onChange()
      return
    }

    const type = (control as HTMLInputElement).type
    if (type === 'hidden' || type === 'file' || type === 'submit') return

    if (type === 'radio') {
      if ((control as HTMLInputElement).checked) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')?.set?.call(control, false)
        controlEvents(control).onChange()
      }
      return
    }

    if (type === 'checkbox') {
      if ((control as HTMLInputElement).checked) {
        control.click()
      }
      return
    }

    if (!control.value) return
    fillReactTextInput(control as HTMLInputElement, '')
  })
}
