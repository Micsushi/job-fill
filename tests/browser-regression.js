async page => {
  const context = page.context()
  for (const other of context.pages()) if (other !== page) await other.close()
  await page.goto('about:blank')
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const origin = worker.url().split('/').slice(0, 3).join('/')
  const check = (ok, message) => { if (!ok) throw Error(message) }
  const popup = await context.newPage()
  await popup.goto(origin + '/popup.html')
  const request = (operation, data) => popup.evaluate(async ({ operation, data }) =>
    chrome.runtime.sendMessage({ type: 'JAF_STORE', operation, data }), { operation, data })
  for (const fieldType of ['TextInput', 'LeverTextInput']) {
    for (const [fieldName, answer] of [['First Name', 'Synthetic Taylor'], ['Manual', 'Do not overwrite']]) {
      check((await request('addRecord', { fieldType, fieldName, section: '', answer })).ok, 'seed failed')
    }
  }
  const beforeStore = await request('getAll')
  await context.route(/^https?:/, async route => {
    const url = route.request().url()
    if (url.endsWith('/react.js')) return route.fulfill({ path: 'node_modules/react/umd/react.production.min.js', contentType: 'text/javascript' })
    if (url.endsWith('/react-dom.js')) return route.fulfill({ path: 'node_modules/react-dom/umd/react-dom.production.min.js', contentType: 'text/javascript' })
    return route.abort()
  })
  const results = []
  for (const [name, url] of [
    ['greenhouse-react', 'https://job-boards.greenhouse.io/security/jobs/1'],
    ['workday', 'https://security.myworkdayjobs.com/apply'],
    ['lever', 'https://jobs.lever.co/security/apply'],
  ]) {
    const target = await context.newPage()
    const body = '<!doctype html><html><head><style>body{font:16px Arial;padding:36px}label{display:block}input{height:32px;width:300px} .text-input-wrapper,li,[data-automation-id]{position:relative;margin:32px 0;padding:8px;max-width:500px}</style></head><body><div id="fixture" class="application--container"></div><script src="/react.js"></script><script src="/react-dom.js"></script><script>' +
      'const e=React.createElement; function App(){const [values,setValues]=React.useState({first:"",manual:"Keep this correction",missing:""}); window.fixtureValues=values; const fields=Object.entries({first:"First Name",manual:"Manual",missing:"No saved answer"}).map(([id,label])=>e(' + JSON.stringify(name === 'lever' ? 'li' : 'div') + ',{key:id,className:' + JSON.stringify(name === 'lever' ? 'application-question' : 'text-input-wrapper') + ',"data-automation-id":' + (name === 'workday' ? '"formField-"+id' : 'undefined') + '},e("label",{htmlFor:id,className:"application-label"},label),e("input",{id,type:"text",value:values[id],onChange:event=>setValues(old=>({...old,[id]:event.target.value}))})));return e("form",{id:"application-form",className:"application--container",onSubmit:event=>{event.preventDefault();window.submitted=true}},e("ul",null,fields));} ReactDOM.createRoot(document.getElementById("fixture")).render(e(App));</script></body></html>'
    await target.route(url, route => route.fulfill({ contentType: 'text/html', body }))
    await target.goto(url)
    await target.waitForFunction(() => document.querySelectorAll('.jaf-widget').length === 3)
    check(await target.locator('#first').inputValue() === '', name + ': discovery filled without consent')
    const databases = await target.evaluate(async () => (await indexedDB.databases()).map(db => db.name))
    check(!databases.includes('JobAppFillerPermanentDB'), name + ': host mirror exists')
    check(await target.evaluate(() => [...document.querySelectorAll('.jaf-widget')].every(el => el.shadowRoot === null && el.childNodes.length === 0)), name + ': answer UI leaked into host DOM')
    const tab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(tab => tab.url === url), url)
    const action = action => popup.evaluate(async ({ tabId, action }) => chrome.tabs.sendMessage(tabId, { type: 'JAF_PAGE_ACTION', action }), { tabId: tab.id, action })
    await target.evaluate(() => {
      for (const type of ['jaf-page-action', 'jaf-page-action-result']) document.dispatchEvent(new CustomEvent(type, { detail: 'fill' }))
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))
      document.querySelectorAll('.jaf-widget').forEach(el => el.click())
    })
    check(await target.locator('#first').inputValue() === '', name + ': forged page events filled data')
    const result = await action('fill')
    check(result.ok && result.result.changed === 1 && result.result.unchanged === 2 && result.result.failed === 0, name + ': outcomes ' + JSON.stringify(result))
    check(await target.locator('#first').inputValue() === 'Synthetic Taylor', name + ': native DOM fill failed')
    check(await target.evaluate(() => window.fixtureValues.first) === 'Synthetic Taylor', name + ': React state did not commit')
    check(await target.locator('#manual').inputValue() === 'Keep this correction', name + ': manual correction lost')
    await target.locator('#first').fill('Edited by user')
    await action('fill')
    check(await target.locator('#first').inputValue() === 'Edited by user', name + ': later correction lost')
    const clear = await action('clear')
    check(clear.ok && clear.result.changed === 2, name + ': clear result ' + JSON.stringify(clear))
    check(await target.evaluate(() => window.fixtureValues.first === '' && window.fixtureValues.manual === ''), name + ': clear did not commit React state')
    check(!await target.evaluate(() => Boolean(window.submitted)), 'Unexpected submission')
    if (name === 'greenhouse-react') {
      await target.screenshot({ path: 'output/playwright/security/desktop.png' })
      await target.setViewportSize({ width: 480, height: 900 })
      await target.screenshot({ path: 'output/playwright/security/narrow.png' })
    }
    results.push({ name, fill: true, clear: true, manualPreserved: true, noHostDatabase: true, noDomBridge: true })
    await target.close()
  }
  const afterStore = await request('getAll')
  check(JSON.stringify(beforeStore) === JSON.stringify(afterStore), 'Host actions changed saved records')
  return results
}
