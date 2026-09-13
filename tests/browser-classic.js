async page => {
  const context = page.context()
  const popup = context.pages().find(p => p.url().endsWith('/popup.html'))
  const request = (operation, data) => popup.evaluate(({ operation, data }) => chrome.runtime.sendMessage({ type: 'JAF_STORE', operation, data }), { operation, data })
  for (const [fieldName, fieldType, answer] of [['Classic name', 'TextInput', 'Taylor'], ['Classic notes', 'TextInput', 'Notes'], ['Classic country', 'SimpleDropdown', ['Canada']], ['Classic date', 'MonthYear', ['5', '2024']]]) {
    await request('addRecord', { fieldName, fieldType, answer, section: '' })
  }
  const target = await context.newPage()
  const url = 'https://boards.greenhouse.io/security/classic'
  await target.route(url, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><style>.field{margin:30px;padding:10px}label{display:block}</style><form id="application_form">
    <div class="field"><label for="name">Classic name</label><input id="name" type="text"></div>
    <div class="field"><label for="notes">Classic notes</label><textarea id="notes"></textarea></div>
    <div class="field"><label for="country">Classic country</label><select id="country"><option value=""></option><option value="ca">Canada</option></select></div>
    <div class="field"><label>Classic date</label><fieldset><input id="month" type="text" placeholder="MM"><input id="year" type="text" placeholder="YYYY"></fieldset></div></form>
    <script>window.committed={};for(const type of ['input','change'])document.addEventListener(type,event=>{window.committed[event.target.id]=event.target.value});</script>` }))
  await target.goto(url)
  await target.waitForFunction(() => document.querySelectorAll('.jaf-widget').length === 4)
  const tab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url), url)
  const result = await popup.evaluate(id => chrome.tabs.sendMessage(id, { type: 'JAF_PAGE_ACTION', action: 'fill' }), tab.id)
  const committed = await target.evaluate(() => window.committed)
  if (committed.name !== 'Taylor' || committed.notes !== 'Notes' || committed.country !== 'ca' || committed.month !== '5' || committed.year !== '2024') throw Error('Classic controls did not notify delegated host listeners: ' + JSON.stringify(committed))
  if (result.result.changed !== 4 || result.result.failed !== 0) throw Error('Wrong classic result')
  await target.close()
  return { classicDelegatedEvents: true, result: result.result }
}
