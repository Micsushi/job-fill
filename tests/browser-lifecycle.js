async page => {
  const context = page.context(), failures = [], results = []
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const popup = await context.newPage()
  await popup.goto(worker.url().split('/').slice(0, 3).join('/') + '/popup.html')
  await context.route(/^https?:/, route => route.abort())
  const check = (ok, message) => { if (!ok) failures.push(message) }
  for (const [section, answer] of [['education 1', 'First school'], ['education 2', 'Second school'], ['', 'Frame answer']]) {
    await popup.evaluate(data => chrome.runtime.sendMessage({ type: 'JAF_STORE', operation: 'addRecord', data }), { fieldName: section ? 'School' : 'Frame name', fieldType: 'TextInput', section, answer })
  }
  const field = (id, label = 'School') => `<div class="text-input-wrapper"><label for="${id}">${label}</label><input id="${id}" type="text"></div>`
  const actionFor = async url => {
    const tab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url), url)
    return action => popup.evaluate(({id,action}) => chrome.tabs.sendMessage(id,{type:'JAF_PAGE_ACTION',action}),{id:tab.id,action})
  }
  {
    const target = await context.newPage(), url = 'https://job-boards.greenhouse.io/security/hydration'
    await target.route(url, route => route.fulfill({contentType:'text/html',body:'<!doctype html><div class="application--container"><div class="education--container"><div>'+field('first')+'</div><button class="add-another-button">Add another</button></div></div>'}))
    await target.goto(url)
    await target.waitForFunction(()=>document.querySelectorAll('.jaf-widget').length===1)
    const action = await actionFor(url)
    await action('fill')
    await target.evaluate(html=>document.querySelector('.add-another-button').insertAdjacentHTML('beforebegin','<div>'+html+'</div>'),field('second'))
    await target.waitForFunction(()=>document.querySelectorAll('.jaf-widget').length===2)
    check(await target.locator('#second').inputValue()==='', 'Hydration filled without explicit action')
    await action('fill')
    check(await target.locator('#first').inputValue()==='First school'&&await target.locator('#second').inputValue()==='Second school','Repeating sections collide')
    await target.evaluate(html=>document.querySelector('.add-another-button').insertAdjacentHTML('beforebegin','<div>'+html+'</div>'),field('third'))
    await target.waitForFunction(()=>document.querySelectorAll('.jaf-widget').length===3)
    await action('fill')
    check(await target.locator('#third').inputValue()==='', 'Missing third answer borrows sibling')
    await target.locator('#first').fill('Manual correction')
    await target.locator('#first').fill('')
    await target.evaluate(()=>document.querySelector('.jaf-widget').remove())
    await target.waitForFunction(()=>document.querySelectorAll('.jaf-widget').length===3)
    const afterRemount=await action('fill')
    check(afterRemount.result.total===3,'Widget remount duplicates registered fields: '+JSON.stringify(afterRemount))
    check(await target.locator('#first').inputValue()==='', 'Widget remount loses user edit protection')
    results.push({repeatHydration:afterRemount})
    await target.close()
  }
  {
    const target=await context.newPage(),url='https://job-boards.greenhouse.io/security/frames',child='https://other.job-boards.greenhouse.io/security/frame'
    await target.route(child,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><div class="application--container">'+field('child','Frame name')+'</div>'}))
    await target.route('https://unpermitted.example.test/frame',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><p>Unpermitted third-party frame</p>'}))
    await target.route(url,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><div class="application--container">'+field('parent','Frame name')+'</div><iframe src="'+child+'"></iframe><iframe src="https://unpermitted.example.test/frame"></iframe>'}))
    await target.goto(url)
    await target.waitForFunction(()=>document.querySelectorAll('.jaf-widget').length===1)
    const frame=target.frames().find(frame=>frame.url()===child)
    await frame.waitForFunction(()=>document.querySelectorAll('.jaf-widget').length===1)
    const tab=await popup.evaluate(async url=>(await chrome.tabs.query({})).find(t=>t.url===url),url)
    await popup.evaluate(id=>chrome.tabs.update(id,{active:true}),tab.id)
    await popup.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Fill page').click())
    await target.waitForFunction(()=>document.querySelector('#parent').value==='Frame answer')
    await frame.waitForFunction(()=>document.querySelector('#child').value==='Frame answer')
    await popup.getByText('2 changed, 0 unchanged, 0 failed. 1 frame(s) could not be reached.',{exact:true}).waitFor()
    await popup.evaluate(()=>{window.confirm=()=>true;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Clear page').click()})
    await target.waitForFunction(()=>document.querySelector('#parent').value==='')
    await frame.waitForFunction(()=>document.querySelector('#child').value==='')
    await popup.getByText('2 changed, 0 unchanged, 0 failed. 1 frame(s) could not be reached.',{exact:true}).waitFor()
    results.push({frames:{fill:2,clear:2,actualPopup:true}})
    await target.close()
  }
  await popup.close()
  if(failures.length)throw Error(JSON.stringify({failures,results}))
  return results
}
