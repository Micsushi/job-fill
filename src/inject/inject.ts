import { RegisterInputs as workday } from './app/services/formFields/workday'
import { RegisterInputs as greenhouse } from './app/services/formFields/greenhouse'
import { RegisterInputs as greenhouseReact } from './app/services/formFields/greenhouseReact'
import { RegisterInputs as lever } from './app/services/formFields/lever'
import { RegisterInputs as generic } from './app/services/formFields/generic'
import { registeredInputs } from './app/services/formFields/baseFormInput'
import { runPageAction } from './pageActions'
import { listenForUndoShortcut } from './undoShortcut'
import { debugEnabled, debugLog } from '@src/shared/utils/debug'

type InputSetup = (node: Node) => Promise<void>
const inputRegistrars: [string, InputSetup][] = [
  ['myworkdayjobs.com', workday],
  ['myworkdaysite.com', workday],
  ['job-boards.greenhouse.io', greenhouseReact],
  ['boards.greenhouse.io', greenhouse],
  ['boards.eu.greenhouse.io', greenhouse],
  ['lever.co', lever],
]
const matchesHost = (domain: string, site: string): boolean => {
  return domain === site || domain.endsWith(`.${site}`)
}

const getRegisterInput = (domain: string): InputSetup | undefined => {
  const match = inputRegistrars.find((site) => {
    return matchesHost(domain, site[0])
  })
  if (match) return match[1]

  // Fallback detection for ATS forms on custom/arbitrary domains
  if (document.querySelector('div[data-automation-id*="formField"], div[data-automation-id="workdayApplication"]')) {
    return workday
  }
  if (document.querySelector('.application--container, div#app[data-react-helmet]')) {
    return greenhouseReact
  }
  if (document.querySelector('form#application-form, form.application-form, ul[data-qa="multiple-choice"]')) {
    return lever
  }
  if (document.querySelector('form#application_form, #embedded_job_board_wrapper')) {
    return greenhouse
  }
  return undefined
}

let genericEnabled = false
let autoFillEnabled = false
const attempted = new WeakSet<object>()

export const discoverFields = async (manual = false): Promise<boolean> => {
  genericEnabled ||= manual
  const registrar = getRegisterInput(window.location.host)
  if (registrar) await registrar(document)
  if (genericEnabled) await generic(document)
  return Boolean(registrar)
}

const discoverAndFill = async () => {
  const recognized = await discoverFields()
  if (!autoFillEnabled || !recognized) return
  const inputs = registeredInputs().filter(input => !attempted.has(input.element))
  inputs.forEach(input => attempted.add(input.element))
  if (inputs.length) await runPageAction('fill', { overwrite: true, inputs })
}

export const setAutoFillEnabled = async (enabled: boolean) => {
  autoFillEnabled = enabled
  if (enabled) await discoverAndFill()
}

export const startFields = async (autoFill = false) => {
  listenForUndoShortcut()
  autoFillEnabled = autoFill
  await discoverAndFill()
  const observer = new MutationObserver(() => { discoverAndFill().catch(() => {}) })
  // Greenhouse hydration can replace body itself, detaching a body observer.
  observer.observe(document.documentElement, { childList: true, subtree: true })
}
