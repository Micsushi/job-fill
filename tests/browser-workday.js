async page => {
  const context = page.context(), popup = context.pages().find(p => p.url().endsWith('/popup.html'))
  const request = (operation, data) => popup.evaluate(({ operation, data }) => chrome.runtime.sendMessage({ type: 'JAF_STORE', operation, data }), { operation, data })
  const file = { name: `synthetic 'quoted".txt`, type: 'text/plain', size: 9, lastModified: 0, body: 'data:text/plain;base64,c3ludGhldGlj' }
  for (const [fieldName, fieldType, answer] of [['WD eligibility', 'BooleanRadio', 'Yes'], ['WD travel', 'BooleanRadio', 'Yes'], ['WD country', 'SimpleDropdown', ['Canada']], ['formField-fixtureUpload', 'MultiFileUpload', [file]]]) {
    await request('addRecord', { fieldName, fieldType, answer, section: '' })
  }
  const radio = (id, label) => `<div data-automation-id="formField-${id}"><fieldset><legend>${label}</legend><div><label for="${id}-yes">Yes</label><input id="${id}-yes" type="radio" name="${id}" aria-checked="false"></div><div><label for="${id}-no">No</label><input id="${id}-no" type="radio" name="${id}" aria-checked="false"></div></fieldset></div>`
  const target = await context.newPage(), url = 'https://security.myworkdayjobs.com/more-controls'
  await target.route(url, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><style>body{padding:30px}[data-automation-id^=formField]{margin:25px;position:relative}label{display:block}button{min-height:25px;min-width:150px}</style>
    ${radio('eligibility','WD eligibility')}${radio('travel','WD travel')}
    <div data-automation-id="formField-country"><label>WD country</label><button id="country" aria-haspopup="listbox" aria-controls="choices" type="button"></button></div>
    <div data-automation-id="formField-fixtureUpload"><label>Resume upload</label><div><div id="drop" data-automation-id="file-upload-drop-zone">Drop a file</div></div></div>
    <script>document.addEventListener('change',event=>{if(event.target.type==='radio')for(const input of document.querySelectorAll('input[name="'+event.target.name+'"]'))input.setAttribute('aria-checked',String(input.checked))});
    document.getElementById('country').onclick=event=>{const button=event.currentTarget;button.setAttribute('aria-expanded','true');const list=document.createElement('ul');list.id='choices';list.innerHTML='<li><div>Canada</div></li>';list.firstChild.onclick=()=>{button.textContent='Canada';button.removeAttribute('aria-expanded');list.remove()};document.body.append(list)};
    document.getElementById('drop').ondrop=async event=>{event.preventDefault();const file=event.dataTransfer.files[0];window.uploadedText=await file.text();const item=document.createElement('div');item.setAttribute('data-automation-id','file-upload-item');const name=document.createElement('div');name.setAttribute('data-automation-id','file-upload-item-name');name.textContent=file.name;item.append(name);event.target.append(item)};</script>` }))
  await target.goto(url)
  await target.waitForFunction(() => document.querySelectorAll('.jaf-widget').length === 4)
  const tab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url), url)
  const response = await popup.evaluate(id => chrome.tabs.sendMessage(id, { type: 'JAF_PAGE_ACTION', action: 'fill' }), tab.id)
  if (!await target.locator('#eligibility-yes').isChecked() || !await target.locator('#travel-yes').isChecked()) throw Error('Workday radio groups were not independently filled')
  if (await target.locator('#country').innerText() !== 'Canada') throw Error('Workday custom dropdown')
  await target.waitForFunction(() => window.uploadedText === 'synthetic')
  if (await target.locator('[data-automation-id="file-upload-item-name"]').innerText() !== file.name) throw Error('Wrong uploaded file')
  if (response.result.failed !== 0 || response.result.changed !== 4) throw Error('Workday adapter outcome: ' + JSON.stringify(response))
  await target.close()
  return { independentRadioGroups: true, customDropdown: true, nativeDrop: true, result: response.result }
}
