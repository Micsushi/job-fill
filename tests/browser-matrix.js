async page => {
  const context = page.context()
  const popup = context.pages().find(p => p.url().endsWith('/popup.html'))
  const check = (ok, message) => { if (!ok) throw Error(message) }
  const records = [
    ['Matrix notes', 'LeverTextarea', 'Notes'], ['Matrix country', 'LeverDropdown', ['Unavailable country', 'Canada']],
    ['Matrix radio', 'LeverRadioGroup', 'Yes'], ['Matrix checks', 'LeverCheckbox', ['A', 'B']],
    ['Matrix false', 'SingleCheckbox', false], ['Matrix true', 'SingleCheckbox', true],
    ['Matrix date', 'MonthYear', ['5', '2024']],
  ]
  for (const [fieldName, fieldType, answer] of records) {
    await popup.evaluate(data => chrome.runtime.sendMessage({ type: 'JAF_STORE', operation: 'addRecord', data }), { fieldName, fieldType, answer, section: '' })
  }
  const fixtures = [
    ['lever', 'https://jobs.lever.co/security/matrix', `<form id="application-form"><ul>
      <li class="application-question"><label class="application-label" for="notes">Matrix notes</label><textarea id="notes"></textarea></li>
      <li class="application-question"><label class="application-label" for="country">Matrix country</label><select id="country"><option value=""></option><option value="ca">Canada</option></select></li>
      <li class="application-question"><div class="application-label">Matrix radio</div><label><input id="yes" type="radio" name="choice" value="Yes"><span class="application-answer-alternative">Yes</span></label><label><input type="radio" name="choice" value="No"><span class="application-answer-alternative">No</span></label></li>
      <li class="application-question"><div class="application-label">Matrix checks</div><label><input id="a" type="checkbox" value="A"><span class="application-answer-alternative">A</span></label><label><input id="b" type="checkbox" value="B"><span class="application-answer-alternative">B</span></label></li>
      </ul></form>`, 4],
    ['greenhouse-react', 'https://job-boards.greenhouse.io/security/matrix', `<div class="application--container">
      <fieldset class="checkbox"><legend class="label">Matrix false</legend><div class="checkbox__wrapper"><label for="false">Matrix false</label><input id="false" type="checkbox"></div></fieldset>
      <fieldset class="checkbox"><legend class="label">Matrix true</legend><div class="checkbox__wrapper"><label for="true">Matrix true</label><input id="true" type="checkbox"></div></fieldset>
      </div>`, 2],
    ['workday', 'https://security.myworkdayjobs.com/matrix', `<div data-automation-id="formField-matrixdate"><label>Matrix date</label><div data-automation-id="dateInputWrapper"><input id="month" type="number" aria-label="Month"><input id="year" type="number" aria-label="Year"></div></div>
      <div data-automation-id="formField-matrixtrue"><label for="true">Matrix true</label><input id="true" type="checkbox" aria-checked="false"></div>
      <script>document.addEventListener('keydown',event=>{if(event.key==='ArrowUp'){event.target.value=String(Number(event.target.value)+1);window.dateEvents=(window.dateEvents||0)+1}});document.addEventListener('change',event=>{if(event.target.type==='checkbox')event.target.setAttribute('aria-checked',String(event.target.checked))});</script>`, 2],
  ]
  const results = []
  for (const [name, url, body, count] of fixtures) {
    const target = await context.newPage()
    await target.route(url, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><style>body{padding:30px}li,fieldset,[data-automation-id]{margin:30px;position:relative}label{display:block}</style>' + body }))
    await target.goto(url)
    await target.waitForFunction(count => document.querySelectorAll('.jaf-widget').length === count, count)
    const tab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url), url)
    const response = await popup.evaluate(id => chrome.tabs.sendMessage(id, { type: 'JAF_PAGE_ACTION', action: 'fill' }), tab.id)
    if (name === 'lever') {
      check(await target.locator('#notes').inputValue() === 'Notes', 'Lever textarea')
      check(await target.locator('#country').inputValue() === 'ca', 'Lever select')
      check(await target.locator('#yes').isChecked(), 'Lever radio')
      check(await target.locator('#a').isChecked() && await target.locator('#b').isChecked(), 'Lever checkbox array')
      check(response.result.changed === 4 && response.result.failed === 0, 'Lever result')
    } else if (name === 'greenhouse-react') {
      check(!await target.locator('#false').isChecked() && await target.locator('#true').isChecked(), 'Boolean values')
      check(response.result.changed === 1 && response.result.unchanged === 1 && response.result.failed === 0, 'Boolean result')
    } else {
      check(await target.locator('#month').inputValue() === '5' && await target.locator('#year').inputValue() === '2024', 'Workday date')
      check(await target.locator('#true').isChecked(), 'Workday checkbox')
      check(response.result.changed === 2 && response.result.failed === 0, 'Workday result')
    }
    results.push({ name, result: response.result })
    await target.close()
  }
  return results
}
