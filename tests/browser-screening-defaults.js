async page => {
  const context = page.context()
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const origin = worker.url().split('/').slice(0, 3).join('/')
  const popup = await context.newPage()
  await popup.goto(origin + '/popup.html')
  const request = (operation, data) => popup.evaluate(({ operation, data }) =>
    chrome.runtime.sendMessage({ type: 'JAF_STORE', operation, data }), { operation, data })
  const check = (ok, message) => { if (!ok) throw Error(message) }
  await request('setAutoFill', true)

  const dropdown = (id, label) => `<div data-automation-id="formField-${id}"><label>${label}</label><button id="${id}" aria-haspopup="listbox" aria-controls="${id}-choices" type="button">Select One</button></div>`
  const radio = (id, label) => `<div data-automation-id="formField-${id}"><fieldset><legend>${label}</legend><div><label for="${id}-yes">Yes</label><input id="${id}-yes" type="radio" name="${id}" aria-checked="false"></div><div><label for="${id}-no">No</label><input id="${id}-no" type="radio" name="${id}" aria-checked="false"></div></fieldset></div>`
  const url = 'https://security.myworkdayjobs.com/screening-defaults'
  const target = await context.newPage()
  await target.route(url, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><style>body{padding:30px}[data-automation-id^=formField]{margin:25px;position:relative}label{display:block}button{min-height:25px;min-width:220px}</style>
    ${dropdown('age', "As of today's date, are you 18 years of age or older?")}
    ${dropdown('employee', 'Are you a current or former employee of Ernst & Young?')}
    ${dropdown('family', 'Are you an immediate family member of a partner at Ernst & Young?')}
    ${radio('authorization', 'Are you legally allowed to work in Canada?')}
    ${radio('referral', 'Were you referred by a current employee?')}
    ${dropdown('ip', 'Do you own or control any intellectual property rights?')}
    <script>
      document.addEventListener('change',event=>{if(event.target.type==='radio')for(const input of document.querySelectorAll('input[name="'+event.target.name+'"]'))input.setAttribute('aria-checked',String(input.checked))});
      for(const button of document.querySelectorAll('button[aria-haspopup="listbox"]'))button.onclick=()=>{button.setAttribute('aria-expanded','true');const list=document.createElement('ul');list.id=button.getAttribute('aria-controls');list.innerHTML='<li><div>Yes</div></li><li><div>No</div></li>';for(const item of list.children)item.onclick=()=>{button.textContent=item.textContent;button.removeAttribute('aria-expanded');list.remove()};document.body.append(list)};
    </script>` }))

  try {
    await target.goto(url)
    await target.waitForFunction(() => document.querySelectorAll('.jaf-widget').length === 6)
    await target.waitForTimeout(2000)
    check(await target.locator('#age').innerText() === 'Yes', 'Age default')
    check(await target.locator('#employee').innerText() === 'No', 'Employee default')
    check(await target.locator('#family').innerText() === 'No', 'Family default')
    check(await target.locator('#authorization-yes').isChecked(), 'Work authorization default')
    check(await target.locator('#referral-no').isChecked(), 'Referral default')
    check(await target.locator('#ip').innerText() === 'Select One', 'Unrelated compliance question was guessed')
    check((await request('getAll')).data.length === 0, 'Built-in defaults were persisted')
  } finally {
    await request('setAutoFill', false)
    await target.close()
    await popup.close()
  }
  return { age: 'Yes', employee: 'No', family: 'No', authorization: 'Yes', referral: 'No', unrelatedCompliance: 'blank', storedAnswers: 0 }
}
