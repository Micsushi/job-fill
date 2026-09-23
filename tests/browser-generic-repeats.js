async page => {
  const context = page.context()
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const popup = await context.newPage()
  await popup.goto(worker.url().split('/').slice(0, 3).join('/') + '/popup.html')
  const request = (operation, data) => popup.evaluate(({ operation, data }) =>
    chrome.runtime.sendMessage({ type: 'JAF_STORE', operation, data }), { operation, data })
  for (const [fieldName, section, answer] of [
    ['Employer', 'Work Experience 1', 'First employer'],
    ['Employer', 'Work Experience 2', 'Second employer'],
    ['Website', '', 'https://first.example'],
    ['Website', 'Website 2', 'https://second.example'],
  ]) {
    if (!(await request('addRecord', { fieldName, section, answer, fieldType: 'TextInput', matchRule: 'exact' })).ok) throw Error('Seed failed')
  }
  const target = await context.newPage()
  const url = 'https://job-boards.greenhouse.io/generic-repeats'
  const entry = n => `<fieldset><legend>Work Experience</legend><label for="employer-${n}">Employer</label><input id="employer-${n}"></fieldset>`
  await target.route(url, route => route.fulfill({ contentType: 'text/html', body:
    `<!doctype html><form><div id="jobs">${entry(1)}</div><label for="link-1">Website</label><input id="link-1" type="url"><button type="submit">Submit</button></form>` }))
  await target.goto(url)
  const tab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(tab => tab.url === url), url)
  const fill = () => popup.evaluate(id => chrome.tabs.sendMessage(id, { type: 'JAF_PAGE_ACTION', action: 'fill' }), tab.id)
  await fill()
  if (await target.locator('#employer-1').inputValue() !== 'First employer') throw Error('Single first experience did not match its saved section')
  await target.evaluate(html => {
    document.querySelector('#jobs').insertAdjacentHTML('beforeend', html)
    document.querySelector('form').insertAdjacentHTML('beforeend', '<label for="link-2">Website</label><input id="link-2" type="url"><label for="link-3">Website</label><input id="link-3" type="url">')
  }, entry(2) + entry(3))
  await fill()
  const values = await target.locator('input').evaluateAll(inputs => inputs.map(input => input.value))
  const expected = ['First employer', 'Second employer', '', 'https://first.example', 'https://second.example', '']
  if (JSON.stringify(values) !== JSON.stringify(expected)) throw Error(JSON.stringify({ values, expected }))
  await fill()
  if (JSON.stringify(await target.locator('input').evaluateAll(inputs => inputs.map(input => input.value))) !== JSON.stringify(expected)) throw Error('Repeated fill changed entries')
  await target.close()
  await popup.close()
  return { distinctExperience: true, distinctLinks: true, dynamicAddition: true, missingThirdLeftBlank: true, repeatFillStable: true }
}
