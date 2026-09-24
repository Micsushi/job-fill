async page => {
  const context = page.context()
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const origin = worker.url().split('/').slice(0, 3).join('/')
  const check = (ok, message) => { if (!ok) throw Error(message) }
  const popup = await context.newPage()
  await popup.goto(origin + '/popup.html')
  const request = (operation, data) => popup.evaluate(async ({ operation, data }) =>
    chrome.runtime.sendMessage({ type: 'JAF_STORE', operation, data }), { operation, data })

  await request('setAutoFill', false)
  for (const [fieldName, answer] of [['First Name', 'Saved Taylor'], ['Later Field', 'Saved later value']]) {
    check((await request('addRecord', { fieldType: 'TextInput', fieldName, section: '', answer })).ok, 'Seed failed')
  }
  await popup.reload()
  const toggle = popup.getByRole('checkbox', { name: 'Auto-fill all supported fields on recognized job pages, replacing existing values' })
  check(!await toggle.isChecked(), 'Auto-fill should default off')

  const url = 'https://job-boards.greenhouse.io/autofill/jobs/1'
  const target = await context.newPage()
  const body = `<!doctype html><html><head><style>body{font:16px Arial;padding:36px}label{display:block}.text-input-wrapper{position:relative;margin:32px 0;padding:8px;max-width:500px}input{height:32px;width:300px}</style></head><body><div id="fixture" class="application--container"></div><script src="/react.js"></script><script src="/react-dom.js"></script><script>
    const e=React.createElement;
    function App(){
      const [values,setValues]=React.useState({first:'Existing value',untouched:'Keep original',later:'Existing later'});
      const [showLater,setShowLater]=React.useState(false);
      window.fixtureValues=values;window.addLater=()=>setShowLater(true);
      const field=(id,label)=>e('div',{key:id,className:'text-input-wrapper'},e('label',{htmlFor:id},label),e('input',{id,type:'text',value:values[id],onChange:event=>setValues(old=>({...old,[id]:event.target.value}))}));
      return e('form',{className:'application--container',onSubmit:event=>{event.preventDefault();window.submitted=true}},field('first','First Name'),field('untouched','No Saved Answer'),showLater&&field('later','Later Field'));
    }
    ReactDOM.createRoot(document.getElementById('fixture')).render(e(App));
  </script></body></html>`
  await context.route(/^https?:/, async route => {
    const requestUrl = route.request().url()
    if (requestUrl === url) return route.fulfill({ contentType: 'text/html', body })
    if (requestUrl.endsWith('/react.js')) return route.fulfill({ path: 'node_modules/react/umd/react.production.min.js', contentType: 'text/javascript' })
    if (requestUrl.endsWith('/react-dom.js')) return route.fulfill({ path: 'node_modules/react-dom/umd/react-dom.production.min.js', contentType: 'text/javascript' })
    return route.abort()
  })

  try {
    await target.goto(url)
    await target.waitForFunction(() => document.querySelectorAll('.jaf-widget').length === 2)
    check(await target.locator('#first').inputValue() === 'Existing value', 'Page filled before opt-in')
    const tab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(tab => tab.url === url), url)
    await popup.evaluate(id => chrome.tabs.update(id, { active: true }), tab.id)
    await toggle.check()
    await popup.waitForFunction(async () => (await chrome.runtime.sendMessage({ type: 'JAF_STORE', operation: 'getAutoFill' })).data === true)
    await target.waitForFunction(() => window.fixtureValues?.first === 'Saved Taylor')
    check(await target.locator('#first').inputValue() === 'Saved Taylor', 'Existing value was not replaced')
    check(await target.locator('#untouched').inputValue() === 'Keep original', 'Field without a saved answer changed')
    await target.evaluate(() => window.addLater())
    await target.waitForFunction(() => document.querySelectorAll('.jaf-widget').length === 3)
    await target.waitForTimeout(500)
    check(await target.locator('#later').inputValue() === 'Saved later value', 'Dynamic field was not auto-filled')
    await target.locator('#first').fill('Manual after auto-fill')
    await target.evaluate(() => document.body.appendChild(document.createElement('p')))
    await target.waitForTimeout(100)
    check(await target.locator('#first').inputValue() === 'Manual after auto-fill', 'Later mutation re-filled an old field')
    check(!await target.evaluate(() => Boolean(window.submitted)), 'Form submitted')

    await popup.setViewportSize({ width: 480, height: 900 })
    await popup.screenshot({ path: 'output/playwright/security/autofill-popup-wide.png' })
    await popup.setViewportSize({ width: 320, height: 900 })
    await popup.screenshot({ path: 'output/playwright/security/autofill-popup-narrow.png' })
    check(await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Narrow popup overflows')
  } finally {
    await request('setAutoFill', false)
    await target.close()
    await popup.close()
  }

  return { automatic: true, overwritesExisting: true, fillsDynamicFields: true, preservesLaterEdits: true, noSubmission: true }
}
