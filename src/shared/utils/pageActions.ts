/** Extension runtime messages only. No host-page DOM action channel. */
export const PAGE_ACTION_MESSAGE = 'JAF_PAGE_ACTION'
export const AUTO_FILL_MESSAGE = 'JAF_AUTO_FILL_SETTING'
export type PageAction = 'fill' | 'clear'
export type PageActionResult = {
  action: PageAction
  total: number
  changed: number
  unchanged: number
  failed: number
  unavailableFrames?: number
  unsupported?: number
}
export const describePageResult = (result: PageActionResult): string => {
  const summary = result.total === 0 ? 'No supported fields found in reached frames.' :
    `${result.changed} changed, ${result.unchanged} unchanged, ${result.failed} failed.`
  return summary + (result.unsupported ? ` ${result.unsupported} control(s) need manual entry.` : '') + (result.unavailableFrames ? ` ${result.unavailableFrames} frame(s) could not be reached.` : '')
}

/** Snapshot only the user-invoked tab; do not retain URLs or navigation history. */
export const runTabAction = async (tabId: number, action: PageAction): Promise<PageActionResult> => {
  const frames = await chrome.webNavigation.getAllFrames({ tabId })
  if (!frames) throw new Error('Tab is no longer available')
  const result: PageActionResult = { action, total: 0, changed: 0, unchanged: 0, failed: 0, unavailableFrames: 0, unsupported: 0 }
  await Promise.all(frames.map(async frame => {
    try {
      if (!frame.documentId) throw new Error('Frame document is unavailable')
      // Target the captured document, never a new page that navigated into its frame.
      const send = () => chrome.tabs.sendMessage(tabId, { type: PAGE_ACTION_MESSAGE, action }, { documentId: frame.documentId })
      let response
      try { response = await send() } catch (error) {
        if (action !== 'fill') throw error
        await chrome.scripting.executeScript({ target: { tabId, documentIds: [frame.documentId] }, files: ['contentScript.js'] })
        response = await send()
      }
      if (!response?.ok) throw new Error('Frame action failed')
      for (const key of ['total', 'changed', 'unchanged', 'failed'] as const) result[key] += response.result[key]
      result.unsupported += response.result.unsupported || 0
    } catch {
      result.unavailableFrames++
    }
  }))
  return result
}
