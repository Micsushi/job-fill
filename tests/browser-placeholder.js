async page => {
  const context=page.context(),worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker')
  const popup=await context.newPage()
  await popup.goto(worker.url().split('/').slice(0,3).join('/')+'/popup.html')
  await context.route(/^https?:/,route=>route.abort())
  await popup.evaluate(data=>chrome.runtime.sendMessage({type:'JAF_STORE',operation:'addRecord',data}),{fieldName:'Placeholder WD',fieldType:'SimpleDropdown',section:'',answer:['Canada']})
  const target=await context.newPage(),url='https://security.myworkdayjobs.com/placeholder'
  await target.route(url,route=>route.fulfill({contentType:'text/html',body:`<!doctype html><div data-automation-id="formField-placeholder"><label>Placeholder WD</label><button id="country" aria-haspopup="listbox" aria-expanded="false" aria-controls="choices">Select One</button></div><script>
    document.getElementById('country').onclick=e=>{const button=e.currentTarget;if(button.getAttribute('aria-expanded')==='true'){button.setAttribute('aria-expanded','false');document.getElementById('choices')?.remove();return}button.setAttribute('aria-expanded','true');const ul=document.createElement('ul');ul.id='choices';for(const text of (window.options||['Select One','Canada'])){const li=document.createElement('li');li.setAttribute('role','presentation');const div=document.createElement('div');div.setAttribute('role','option');div.textContent=text;li.append(div);div.onclick=()=>{button.textContent=text;button.setAttribute('aria-expanded','false');ul.remove()};ul.append(li)}document.body.append(ul)};</script>`}))
  await target.goto(url);await target.waitForFunction(()=>document.querySelectorAll('.jaf-widget').length===1)
  const tab=await popup.evaluate(async url=>(await chrome.tabs.query({})).find(t=>t.url===url),url)
  const action=action=>popup.evaluate(({id,action})=>chrome.tabs.sendMessage(id,{type:'JAF_PAGE_ACTION',action}),{id:tab.id,action}),failures=[]
  const fill=await action('fill')
  if(await target.locator('#country').innerText()!=='Canada')failures.push('Workday placeholder/aria-expanded=false prevents fill')
  await target.evaluate(()=>{document.getElementById('country').click();[...document.querySelectorAll('#choices [role="option"]')].find(el=>el.textContent==='Canada').click()})
  const clear=await action('clear')
  if(await target.locator('#country').innerText()!=='Select One')failures.push('Workday custom selection does not clear')
  if(await target.locator('#choices').count())failures.push('Workday dropdown left open')
  await target.evaluate(()=>{window.options=['Canada'];document.getElementById('country').textContent='Canada'})
  const unavailable=await action('clear')
  if(unavailable.result.failed!==1||await target.locator('#country').innerText()!=='Canada'||await target.locator('#choices').count())failures.push('Dropdown without empty option must fail and preserve selection')
  await target.close();await popup.close()
  if(failures.length)throw Error(JSON.stringify({failures,fill,clear}))
  return {fill,clear,noEmptyOption:unavailable}
}
