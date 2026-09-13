async page => {
  const context=page.context(), failures=[]
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker')
  const popup=await context.newPage()
  await popup.goto(worker.url().split('/').slice(0,3).join('/')+'/popup.html')
  await context.route(/^https?:/,route=>route.abort())
  const check=(ok,message)=>{if(!ok)failures.push(message)}
  for(const [fieldName,answer] of [['Classic location',['Denver']],['Classic multi',['Canada']],['Classic placeholder',['Canada']]]) {
    await popup.evaluate(data=>chrome.runtime.sendMessage({type:'JAF_STORE',operation:'addRecord',data}),{fieldName,fieldType:'SimpleDropdown',answer,section:''})
  }
  const target=await context.newPage(),url='https://boards.greenhouse.io/security/remaining'
  await target.route(url,route=>route.fulfill({contentType:'text/html',body:`<!doctype html><style>.field{margin:30px}label{display:block}auto-complete{display:block}</style><form id="application_form">
  <div class="field"><label>Classic location</label><auto-complete value=""><input id="location" type="text"><ul></ul></auto-complete></div>
  <div class="field"><label>Classic multi</label><div class="select2-container select2-container-multi"><ul class="select2-choices"></ul><input id="multi" type="text"></div><select multiple hidden><option value="ca">Canada</option></select></div>
  <div class="field"><label>Classic placeholder</label><select id="native"><option value="" selected disabled>Select one</option><option value="ca">Canada</option></select></div></form><script>
  document.addEventListener('input',e=>{if(e.target.id==='location'){const ac=e.target.parentElement;ac.querySelector('ul').replaceChildren();if(e.target.value==='Denver'){ac.setAttribute('open','');const li=document.createElement('li');li.textContent='Denver';li.onclick=()=>{ac.setAttribute('value','Denver');ac.removeAttribute('open')};ac.querySelector('ul').append(li)}else if(!e.target.value){ac.setAttribute('value','')}}});
  document.getElementById('multi').onclick=()=>{if(document.getElementById('select2-drop'))return;document.querySelector('.select2-container').classList.add('select2-dropdown-open');const d=document.createElement('div');d.id='select2-drop';d.innerHTML='<ul><li class="select2-highlighted">Canada</li></ul>';document.body.append(d)};
  document.getElementById('multi').onkeydown=e=>{if(e.key==='Escape'){document.getElementById('select2-drop')?.remove();document.querySelector('.select2-container').classList.remove('select2-dropdown-open')}if(e.key==='Enter'){const li=document.createElement('li');li.className='select2-search-choice';li.textContent='Canada';const a=document.createElement('a');a.href='#';a.onclick=e=>{e.preventDefault();li.remove()};li.append(a);document.querySelector('.select2-choices').append(li)}};</script>`}))
  await target.goto(url)
  await target.waitForFunction(()=>document.querySelectorAll('.jaf-widget').length===3)
  const tab=await popup.evaluate(async url=>(await chrome.tabs.query({})).find(t=>t.url===url),url)
  const action=action=>popup.evaluate(({id,action})=>chrome.tabs.sendMessage(id,{type:'JAF_PAGE_ACTION',action}),{id:tab.id,action})
  const fill=await action('fill')
  check(await target.locator('auto-complete').getAttribute('value')==='Denver','Classic address delegated search does not fill')
  check(await target.locator('.select2-search-choice').count()===1,'Classic multiselect fill')
  check(await target.locator('#native').inputValue()==='ca','Classic placeholder prevents filling')
  // Seed selection through host handlers too, so clear is tested even if fill failed.
  await target.locator('#native').selectOption('ca')
  await target.locator('#location').fill('Denver')
  await target.locator('auto-complete li').click()
  const clear=await action('clear')
  check(await target.locator('auto-complete').getAttribute('value')==='','Classic address does not clear')
  check(await target.locator('.select2-search-choice').count()===0,'Classic multiselect does not clear')
  check(await target.locator('#native').inputValue()==='','Classic select does not clear')
  await target.close();await popup.close()
  if(failures.length)throw Error(JSON.stringify({failures,fill,clear}))
  return {fill,clear}
}
