async page => {
  const context = page.context()
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const popup = await context.newPage()
  await popup.goto(worker.url().split('/').slice(0, 3).join('/') + '/popup.html')
  const check = (ok, message) => { if (!ok) throw Error(message) }
  await context.route(/^https?:/, route => route.abort())
  const records = [
    ['Only year', 'Year', '2027'],
    ['Absolute date', 'MonthDayYear', { relative: false, value: ['2', '28', '2027'] }],
    ['Relative date', 'MonthDayYear', { relative: true, value: 'today' }],
  ]
  for (const [fieldName, fieldType, answer] of records) {
    const response = await popup.evaluate(data => chrome.runtime.sendMessage({ type: 'JAF_STORE', operation: 'addRecord', data }), { fieldName, fieldType, answer, section: '' })
    check(response.ok, 'Date seed failed: ' + JSON.stringify(response))
  }
  const target = await context.newPage()
  const url = 'https://security.myworkdayjobs.com/dates'
  const field = (id, label, parts) => `<div data-automation-id="formField-${id}"><label>${label}</label><div data-automation-id="dateInputWrapper">${parts.map(part => `<input type="number" id="${id}-${part}" aria-label="${part}">`).join('')}</div></div>`
  await target.route(url, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' +
    field('year', 'Only year', ['Year']) + field('absolute', 'Absolute date', ['Month', 'Day', 'Year']) + field('relative', 'Relative date', ['Month', 'Day', 'Year']) +
    `<script>window.values={};document.addEventListener('keydown',event=>{if(event.key==='ArrowUp'){event.target.value=String(Number(event.target.value)+1);window.values[event.target.id]=event.target.value}});document.addEventListener('input',event=>{window.values[event.target.id]=event.target.value});document.addEventListener('change',event=>{window.values[event.target.id]=event.target.value});</script>` }))
  await target.goto(url)
  await target.waitForFunction(() => document.querySelectorAll('.jaf-widget').length === 3)
  const tab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url), url)
  const action = action => popup.evaluate(({ id, action }) => chrome.tabs.sendMessage(id, { type: 'JAF_PAGE_ACTION', action }), { id: tab.id, action })
  const today = await target.evaluate(() => { const d = new Date(); return [String(d.getMonth()+1), String(d.getDate()), String(d.getFullYear())] })
  const fill = await action('fill')
  check(fill.ok && fill.result.changed === 3 && fill.result.failed === 0, 'Date fill: ' + JSON.stringify(fill))
  const expected = { 'year-Year': '2027' }
  for (const [id, values] of [['absolute', ['2', '28', '2027']], ['relative', today]]) {
    for (const [index, part] of ['Month', 'Day', 'Year'].entries()) expected[id + '-' + part] = values[index]
  }
  for (const [id, value] of Object.entries(expected)) {
    check(await target.locator('#' + id).inputValue() === value, id + ' DOM mismatch')
    check(await target.evaluate(id => window.values[id], id) === value, id + ' host state mismatch')
  }
  const clear = await action('clear')
  check(clear.ok && clear.result.changed === 3 && clear.result.failed === 0, 'Date clear: ' + JSON.stringify(clear))
  for (const id of Object.keys(expected)) {
    check(await target.locator('#' + id).inputValue() === '', id + ' did not clear')
    check(await target.evaluate(id => window.values[id], id) === '', id + ' host state did not clear')
  }
  await target.close()
  await popup.close()
  return { yearOnly: true, absoluteDate: true, relativeToday: true, fill: fill.result, clear: clear.result }
}
