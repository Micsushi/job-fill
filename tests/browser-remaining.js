async page => {
  const context = page.context()
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const popup = await context.newPage()
  await popup.goto(worker.url().split('/').slice(0, 3).join('/') + '/popup.html')
  await context.route(/^https?:/, route => {
    if (route.request().url().endsWith('/react.js')) return route.fulfill({ path: 'node_modules/react/umd/react.production.min.js', contentType: 'text/javascript' })
    if (route.request().url().endsWith('/react-dom.js')) return route.fulfill({ path: 'node_modules/react-dom/umd/react-dom.production.min.js', contentType: 'text/javascript' })
    return route.abort()
  })
  const failures = [], results = []
  const check = (ok, message) => { if (!ok) failures.push(message) }
  const seed = async (fieldName, fieldType, answer, section = '') => {
    const response = await popup.evaluate(data => chrome.runtime.sendMessage({ type: 'JAF_STORE', operation: 'addRecord', data }), { fieldName, fieldType, answer, section })
    if (!response.ok) throw Error('Seed failed: ' + JSON.stringify(response))
  }
  const fixture = async (url, body, count) => {
    const target = await context.newPage()
    await target.route(url, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><style>input,select{min-height:25px}label{display:block}.field,.select,li{margin:24px;position:relative}</style>' + body }))
    await target.goto(url)
    await target.waitForFunction(count => document.querySelectorAll('.jaf-widget').length === count, count)
    const tab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url), url)
    return { target, action: action => popup.evaluate(({ id, action }) => chrome.tabs.sendMessage(id, { type: 'JAF_PAGE_ACTION', action }), { id: tab.id, action }) }
  }
  await seed('Placeholder country', 'LeverDropdown', 'Canada')
  await seed('Native radio', 'LeverRadioGroup', 'Yes')
  {
    const { target, action } = await fixture('https://jobs.lever.co/security/remaining', `<form id="application-form"><ul>
      <li class="application-question"><label class="application-label">Placeholder country</label><select id="country"><option value="" disabled selected>Select a country</option><option value="ca">Canada</option></select></li>
      <li class="application-question"><label class="application-label">Native radio</label><label><input type="radio" id="yes" name="yn" value="Yes"><span class="application-answer-alternative">Yes</span></label><label><input type="radio" name="yn" value="No"><span class="application-answer-alternative">No</span></label></li></ul></form>
      <script>window.values={};document.addEventListener('change',e=>{window.values[e.target.id]=e.target.type==='radio'?e.target.checked:e.target.value})</script>`, 2)
    const fill = await action('fill')
    check(await target.locator('#country').inputValue() === 'ca', 'Lever placeholder prevents filling')
    check(await target.locator('#yes').isChecked(), 'Lever radio fill')
    await target.locator('#country').selectOption('ca')
    const clear = await action('clear')
    check(await target.locator('#country').inputValue() === '', 'Lever select does not clear')
    check(!await target.locator('#yes').isChecked(), 'Lever radio does not clear')
    check(await target.evaluate(() => window.values.country === '' && window.values.yes === false), 'Native clear did not commit host state')
    results.push({ native: { fill, clear } })
    await target.close()
  }
  await seed('Complex address', 'SimpleDropdown', ['Denver'])
  await seed('Complex multi', 'SimpleDropdown', ['Canada'])
  {
    const html = `<div class="application--container" id="app"></div><script src="/react.js"></script><script src="/react-dom.js"></script><script>
    const e=React.createElement;window.values={};function Field({id,label,option,multi}){const [query,setQuery]=React.useState(''),[value,setValue]=React.useState(''),[open,setOpen]=React.useState(false);window.values[id]={query,value};return e('div',{className:'select'},e('label',{htmlFor:id},label),e('div',{className:'select-shell'},e('div',{onMouseUp:()=>setOpen(v=>!v)},e('div',{className:'select__control'+(multi?' is-multi':'')},e('input',{id,className:'select__input',value:query,onChange:e=>{setQuery(e.target.value);setOpen(true)},onBlur:()=>setOpen(false)}),multi&&e('button',{'aria-label':'Toggle flyout'},'Choose'),value&&e('div',{className:multi?'select__multi-value':'select__single-value'},value)),e('div',{className:'select__indicators'},e('div',{'aria-hidden':'false',onMouseDown:e=>{e.preventDefault();setValue('');setQuery('')}},'Clear')))),open&&query===option&&e('div',{className:'select__menu'},e('div',{className:'select__option',onClick:()=>{setValue(option);setQuery('');setOpen(false)}},option)))}ReactDOM.createRoot(document.getElementById('app')).render(e('div',null,e(Field,{id:'address',label:'Complex address',option:'Denver'}),e(Field,{id:'multi',label:'Complex multi',option:'Canada',multi:true})))</script>`
    const { target, action } = await fixture('https://job-boards.greenhouse.io/security/complex', html, 2)
    const fill = await action('fill')
    check(await target.evaluate(() => window.values.address.value === 'Denver'), 'React address did not commit controlled query/selection')
    check(await target.evaluate(() => window.values.multi.value === 'Canada'), 'React multiselect fill')
    const clear = await action('clear')
    check(await target.evaluate(() => window.values.address.value === '' && window.values.multi.value === ''), 'React address/multiselect selection does not clear')
    results.push({ complex: { fill, clear } })
    await target.close()
  }
  await seed('School search', 'SimpleDropdown', ['Synthetic College'])
  {
    const { target, action } = await fixture('https://security.myworkdayjobs.com/search', `<div data-automation-id="formField-schoolItem"><label>School search</label><div id="school" data-automation-id="multiSelectContainer"><input id="query"><ul data-automation-id="selectedItemList"></ul></div></div><script>
      document.addEventListener('keydown',e=>{if(e.key==='Tab'&&e.target.value==='Synthetic College'){const li=document.createElement('li');li.textContent=e.target.value;const b=document.createElement('button');b.setAttribute('data-automation-id','DELETE_charm');b.setAttribute('aria-label','Remove Synthetic College');b.onclick=()=>li.remove();li.append(b);document.querySelector('ul').append(li);e.target.value=''}})</script>`, 1)
    const fill = await action('fill')
    check(await target.locator('ul li').count() === 1, 'Workday search does not set native query before Tab')
    if (!await target.locator('ul li').count()) await target.evaluate(() => { const input = document.querySelector('input'); input.value = 'Synthetic College'; input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })) })
    const clear = await action('clear')
    check(await target.locator('ul li').count() === 0, 'Workday selected item does not clear')
    results.push({ workdaySearch: { fill, clear } })
    await target.close()
  }
  await popup.close()
  if (failures.length) throw Error(JSON.stringify({ failures, results }))
  return results
}
