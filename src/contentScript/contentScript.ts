import { EVENT_LISTENER_ID, loadApp } from './app/App'
import { startFields, discoverFields } from '../inject/inject'
import { runPageAction } from '../inject/pageActions'
import { PAGE_ACTION_MESSAGE } from '@src/shared/utils/pageActions'

// Both manifest injection and on-demand injection may reach the same document.
const state = globalThis as typeof globalThis & { jobFillReady?: Promise<void> }
if (!state.jobFillReady) {
  state.jobFillReady = startFields().then(() => { loadApp() })
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return
    if (message?.type === 'SHOW_WHATS_NEW') {
      document.dispatchEvent(new CustomEvent(EVENT_LISTENER_ID))
      return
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
