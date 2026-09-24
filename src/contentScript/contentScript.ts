import { EVENT_LISTENER_ID, loadApp } from './app/App'
import { startFields, discoverFields, setAutoFillEnabled } from '../inject/inject'
import { runPageAction } from '../inject/pageActions'
import { AUTO_FILL_MESSAGE, PAGE_ACTION_MESSAGE } from '@src/shared/utils/pageActions'
import { storeRequest } from '@src/shared/utils/storage/storeClient'

// Both manifest injection and on-demand injection may reach the same document.
const state = globalThis as typeof globalThis & { jobFillReady?: Promise<void> }
if (!state.jobFillReady) {
  state.jobFillReady = storeRequest<boolean>('getAutoFill')
    .catch(() => false)
    .then(autoFill => startFields(autoFill))
    .then(() => { loadApp() })
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return
    if (message?.type === 'SHOW_WHATS_NEW') {
      document.dispatchEvent(new CustomEvent(EVENT_LISTENER_ID))
      return
    }
    if (message?.type === AUTO_FILL_MESSAGE && typeof message.enabled === 'boolean') {
      state.jobFillReady.then(() => setAutoFillEnabled(message.enabled)).then(
        () => respond({ ok: true }),
        () => respond({ ok: false }),
      )
      return true
    }
    if (message?.type !== PAGE_ACTION_MESSAGE) return
    if (message.action !== 'fill' && message.action !== 'clear') return
    state.jobFillReady.then(async () => {
      if (message.action === 'fill') await discoverFields(true)
      return runPageAction(message.action)
    }).then(
      result => respond({ ok: true, result }),
      () => respond({ ok: false }),
    )
    return true
  })
}
