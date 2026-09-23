async page => {
  const context = page.context()
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const popup = await context.newPage()
  await popup.goto(worker.url().split('/').slice(0, 3).join('/') + '/popup.html')
  await context.route(/^https?:/, route => route.abort())

  const request = (operation, data) => popup.evaluate(
    ({ operation, data }) => chrome.runtime.sendMessage({ type: 'JAF_STORE', operation, data }),
    { operation, data },
  )
  for (const [section, answer] of [['Work Experience 1', 'First employer'], ['Work Experience 2', 'Second employer']]) {
    const response = await request('addRecord', {
      fieldName: 'Employer', fieldType: 'TextInput', section, answer, matchRule: 'exact',
    })
    if (!response.ok) throw Error(`Seed failed: ${JSON.stringify(response)}`)
  }

  const target = await context.newPage()
  const url = 'https://security.myworkdayjobs.com/work-experience'
  const entry = id => `<div class="experience-entry"><h4>Work Experience</h4><div data-automation-id="formField-employer-${id}"><label for="employer-${id}">Employer</label><input id="employer-${id}" type="text"></div></div>`
  await target.route(url, route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><div data-automation-id="experience-list">' + entry(1) + '</div>',
  }))
  await target.goto(url)
  await target.waitForFunction(() => document.querySelectorAll('.jaf-widget').length === 1)

  const tab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(tab => tab.url === url), url)
  await popup.evaluate(id => chrome.tabs.sendMessage(id, { type: 'JAF_PAGE_ACTION', action: 'fill' }), tab.id)
  if (await target.locator('#employer-1').inputValue() !== 'First employer') throw Error('First entry failed before Add another')
  await target.evaluate(html => document.querySelector('[data-automation-id="experience-list"]').insertAdjacentHTML('beforeend', html), entry(2))
  await target.waitForFunction(() => document.querySelectorAll('.jaf-widget').length === 2)
  const result = await popup.evaluate(id => chrome.tabs.sendMessage(id, { type: 'JAF_PAGE_ACTION', action: 'fill' }), tab.id)
  let values = await target.locator('input').evaluateAll(inputs => inputs.map(input => input.value))
  if (JSON.stringify(values) !== JSON.stringify(['First employer', 'Second employer'])) {
    throw Error(JSON.stringify({ values, result }))
  }
  await target.evaluate(html => document.querySelector('[data-automation-id="experience-list"]').insertAdjacentHTML('beforeend', html), entry(3))
  await target.waitForFunction(() => document.querySelectorAll('.jaf-widget').length === 3)
  const thirdResult = await popup.evaluate(id => chrome.tabs.sendMessage(id, { type: 'JAF_PAGE_ACTION', action: 'fill' }), tab.id)
  const repeatResult = await popup.evaluate(id => chrome.tabs.sendMessage(id, { type: 'JAF_PAGE_ACTION', action: 'fill' }), tab.id)
  values = await target.locator('input').evaluateAll(inputs => inputs.map(input => input.value))
  await target.close()
  if (JSON.stringify(values) !== JSON.stringify(['First employer', 'Second employer', ''])) {
    throw Error(JSON.stringify({ values, thirdResult, repeatResult }))
  }

  for (const [section, answer] of [['Work Experience 1 1', 'First title'], ['Work Experience 2', 'Second title']]) {
    const response = await request('addRecord', {
      fieldName: 'Job Title', fieldType: 'TextInput', section, answer, matchRule: 'exact',
    })
    if (!response.ok) throw Error(`Numbered seed failed: ${JSON.stringify(response)}`)
  }
  const numberedUrl = 'https://security.myworkdayjobs.com/numbered-experience'
  const numberedEntry = id => `<div class="experience-entry"><h4>Work Experience ${id}</h4><div data-automation-id="formField-title-${id}"><label for="title-${id}">Job Title</label><input id="title-${id}" type="text"></div></div>`
  const numbered = await context.newPage()
  await numbered.route(numberedUrl, route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><div data-automation-id="experience-list">' + numberedEntry(1) + numberedEntry(2) + numberedEntry(3) + '</div>',
  }))
  await numbered.goto(numberedUrl)
  await numbered.waitForFunction(() => document.querySelectorAll('.jaf-widget').length === 3)
  const numberedTab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(tab => tab.url === url), numberedUrl)
  await popup.evaluate(id => chrome.tabs.sendMessage(id, { type: 'JAF_PAGE_ACTION', action: 'fill' }), numberedTab.id)
  const numberedValues = await numbered.locator('input').evaluateAll(inputs => inputs.map(input => input.value))
  await numbered.close()
  await popup.close()
  if (JSON.stringify(numberedValues) !== JSON.stringify(['First title', 'Second title', ''])) {
    throw Error(JSON.stringify({ numberedValues }))
  }
  return { distinctRepeatingExperience: true, unansweredThirdEntry: true, repeatFillStable: true, numberedValues, values, result: result.result }
}
