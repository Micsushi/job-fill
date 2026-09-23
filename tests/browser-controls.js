async page => {
  const context = page.context()
  const popup = context.pages().find(p => p.url().endsWith('/popup.html'))
  const check = (ok, message) => { if (!ok) throw Error(message) }
  const request = (operation, data) => popup.evaluate(async ({ operation, data }) => chrome.runtime.sendMessage({ type: 'JAF_STORE', operation, data }), { operation, data })
  check((await request('addRecord', { fieldName: 'Country', fieldType: 'SimpleDropdown', section: '', answer: ['Unavailable country', 'Canada'] })).ok, 'seed select')
  check((await request('setDocument', { kind: 'resume', file: { name: 'synthetic.txt', type: 'text/plain', size: 9, lastModified: 0, body: 'data:text/plain;base64,c3ludGhldGlj' } })).ok, 'seed default file')
  const target = await context.newPage()
  const url = 'https://job-boards.greenhouse.io/security/controls'
  const html = `<!doctype html><html><head><style>body{font:16px Arial;padding:40px}.select,.file-upload{position:relative;max-width:520px;margin:30px;padding:10px}.select__control{border:1px solid #888;padding:8px}.select__option{padding:10px}label{display:block}</style></head><body><div id="app" class="application--container"></div><script src="/react.js"></script><script src="/react-dom.js"></script><script>
    const e=React.createElement;
    function App(){const [open,setOpen]=React.useState(false),[value,setValue]=React.useState(''),[file,setFile]=React.useState('');window.selectedCountry=value;window.attachedFile=file;
      return e('div',null,
        e('div',{className:'select'},e('label',{htmlFor:'country'},'Country'),e('div',{className:'select-shell'},e('div',{onMouseUp:()=>setOpen(true)},e('div',{className:'select__control'},e('input',{id:'country',className:'select__input',onBlur:()=>setOpen(false)}),e('button',{'aria-label':'Toggle flyout',type:'button'},'Choose'),e('div',{className:'select__single-value'},value)),e('div',{className:'select__indicators'},e('div',{'aria-hidden':'false',onMouseDown:event=>{event.preventDefault();setValue('')}},'Clear')))),open&&e('div',{className:'select__menu'},e('div',{className:'select__option',onClick:()=>{setValue('Canada');setOpen(false)}},'Canada'))),
        e('div',{className:'file-upload'},e('div',{className:'label'},'Resume'),e('input',{id:'resume',type:'file',onChange:event=>setFile(event.target.files[0]?.name||'')}),e('div',{className:'file-upload__filename'},file),file&&e('button',{'aria-label':'Remove file',onClick:()=>setFile('')},'Remove')))
    }ReactDOM.createRoot(document.getElementById('app')).render(e(App));
  </script></body></html>`
  await target.route(url, route => route.fulfill({ contentType: 'text/html', body: html }))
  await target.goto(url)
  await target.waitForFunction(() => document.querySelectorAll('.jaf-widget').length === 2)
  check(await target.evaluate(() => window.attachedFile === '' && window.selectedCountry === ''), 'Automatic disclosure')
  const tab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url), url)
  await popup.evaluate(async id => chrome.tabs.update(id, { active: true }), tab.id)
  // Actual popup button handler; don't focus the popup document over the target.
  await popup.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Fill page').click())
  await target.waitForFunction(() => window.attachedFile === 'synthetic.txt' && window.selectedCountry === 'Canada')
  check(await target.locator('#resume').evaluate(async input => input.files[0].text()) === 'synthetic', 'Wrong attached file body')
  check(!(await target.evaluate(async () => (await indexedDB.databases()).map(d => d.name))).includes('JobAppFillerPermanentDB'), 'Host mirror created')
  check(!(await target.content()).includes('c3ludGhldGlj'), 'Document body leaked into DOM')
  await popup.getByText('2 changed, 0 unchanged, 0 failed.', { exact: true }).waitFor()
  // Click the observed toolbar's last button with real browser input. Closed roots
  // intentionally cannot be queried by the website or normal page locators.
  const toolbar = await target.locator('.jaf-widget').first().boundingBox()
  await target.mouse.click(toolbar.x + toolbar.width - 13, toolbar.y + toolbar.height / 2)
  await target.waitForFunction(() => document.querySelector('.jaf-widget')?.getAttribute('data-jaf-pinned') === 'true' && getComputedStyle(document.querySelector('.jaf-widget')).opacity === '1')
  await target.screenshot({ path: 'output/playwright/security/popover.png' })
  check(await target.evaluate(() => document.querySelector('#more-info-popper') === null), 'Answer editor portal escaped shadow root')
  await target.setViewportSize({ width: 480, height: 900 })
  await target.screenshot({ path: 'output/playwright/security/popover-narrow.png' })
  const race = await context.newPage()
  const raceUrl = 'https://job-boards.greenhouse.io/security/dropdown-race'
  await race.route(raceUrl, route => route.fulfill({ contentType: 'text/html', body: html.replace('onMouseUp:()=>setOpen(true)', 'onMouseUp:()=>{window.opening=true;setTimeout(()=>setOpen(true),500)}') }))
  await race.goto(raceUrl)
  await race.waitForFunction(() => document.querySelectorAll('.jaf-widget').length === 2)
  const raceTab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url), raceUrl)
  const filling = popup.evaluate(id => chrome.tabs.sendMessage(id, { type: 'JAF_PAGE_ACTION', action: 'fill' }), raceTab.id)
  await race.waitForFunction(() => window.opening === true)
  await race.locator('#country').fill('Manual search')
  const raceResult = await filling
  check(await race.locator('#country').inputValue() === 'Manual search' && await race.evaluate(() => window.selectedCountry === ''), 'Dropdown wait overwrote user search')
  check(raceResult.result.unchanged === 1 && raceResult.result.failed === 0, 'Dropdown cancellation result')
  await race.close()
  return { controlledDropdown: true, explicitFileUpload: true, actualPopupButton: true, noWebsiteMirror: true, editorNotInHostDOM: true, url }
}
