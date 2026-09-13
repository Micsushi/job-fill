async page => {
  const context = page.context()
  const popup = context.pages().find(p => p.url().endsWith('/popup.html'))
  const worker = context.serviceWorkers()[0]
  const request = (operation, data) => popup.evaluate(({ operation, data }) => chrome.runtime.sendMessage({ type: 'JAF_STORE', operation, data }), { operation, data })
  const check = (ok, message) => { if (!ok) throw Error(message) }
  await request('addRecord', { fieldName: 'Race First', fieldType: 'TextInput', section: '', answer: 'Stored value' })
  const target = await context.newPage()
  const url = 'https://job-boards.greenhouse.io/security/race'
  await target.route(url, route => route.fulfill({ contentType: 'text/html', body: '<div class="application--container"><div class="text-input-wrapper"><label for="race">Race First</label><input type="text" id="race"></div></div>' }))
  await target.goto(url)
  await target.waitForFunction(() => document.querySelector('.jaf-widget'))
  const tab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(tab => tab.url === url), url)
  await worker.evaluate(() => {
    const original = chrome.storage.local.set.bind(chrome.storage.local)
    globalThis.restoreSyntheticGate = () => { chrome.storage.local.set = original }
    globalThis.gateReached = new Promise(resolve => { globalThis.onGate = resolve })
    globalThis.lookupReached = new Promise(resolve => { globalThis.onLookup = resolve })
    chrome.storage.local.set = async values => {
      if (values.answers1010) {
        globalThis.onGate()
        await new Promise(resolve => { globalThis.releaseSyntheticGate = resolve })
        chrome.storage.local.set = original
      }
      return original(values)
    }
    globalThis.syntheticListener = message => {
      if (message.operation === 'getAnswer' && message.data?.fieldName === 'Race First') globalThis.onLookup()
    }
    chrome.runtime.onMessage.addListener(globalThis.syntheticListener)
  })
  let saving, filling
  try {
    saving = request('addRecord', { fieldName: 'Gate record', fieldType: 'TextInput', section: '', answer: String(Date.now()) })
    await worker.evaluate(() => globalThis.gateReached)
    filling = popup.evaluate(id => chrome.tabs.sendMessage(id, { type: 'JAF_PAGE_ACTION', action: 'fill' }), tab.id)
    await worker.evaluate(() => globalThis.lookupReached)
    await target.locator('#race').fill('User typed during lookup')
    await worker.evaluate(() => globalThis.releaseSyntheticGate())
    await saving
    const result = await filling
    check(await target.locator('#race').inputValue() === 'User typed during lookup', 'Delayed fill overwrote typing')
    check(result.result.changed === 0 && result.result.unchanged === 1 && result.result.failed === 0, 'Cancellation outcome was not truthful')
    return { delayedLookupTypingPreserved: true, result: result.result }
  } finally {
    await worker.evaluate(() => {
      globalThis.releaseSyntheticGate?.()
      globalThis.restoreSyntheticGate()
      chrome.runtime.onMessage.removeListener(globalThis.syntheticListener)
    })
    await Promise.allSettled([saving, filling])
    await target.close()
  }
}
