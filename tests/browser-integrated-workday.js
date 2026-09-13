async page => {
  const context=page.context(),worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker')
  const popup=await context.newPage()
  await popup.goto(worker.url().split('/').slice(0,3).join('/')+'/popup.html')
  await context.route(/^https?:/,route=>route.abort())
  for(const [section,answer] of [['Education 1','School One'],['Education 2','School Two']])await popup.evaluate(data=>chrome.runtime.sendMessage({type:'JAF_STORE',operation:'addRecord',data}),{fieldName:'Integrated school',fieldType:'TextInput',section,answer,matchRule:'exact'})
  const target=await context.newPage(),url='https://security.myworkdayjobs.com/integrated-repeats'
  await target.route(url,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><div data-automation-id="panelSet">'+[1,2,3].map(n=>`<div role="group"><h4 id="education-${n}">Education</h4><div data-automation-id="formField-school-${n}"><label for="school-${n}">Integrated school</label><input id="school-${n}" type="text"></div></div>`).join('')+'</div>'}))
  await target.goto(url)
  await target.waitForFunction(()=>document.querySelectorAll('.jaf-widget').length===3)
  const tab=await popup.evaluate(async url=>(await chrome.tabs.query({})).find(t=>t.url===url),url)
  const result=await popup.evaluate(id=>chrome.tabs.sendMessage(id,{type:'JAF_PAGE_ACTION',action:'fill'}),tab.id)
  const values=await target.locator('input').evaluateAll(inputs=>inputs.map(input=>input.value))
  if(JSON.stringify(values)!==JSON.stringify(['School One','School Two','']))throw Error(JSON.stringify({values,result}))
  await target.close();await popup.close()
  return {workdayExplicitRepeatContainer:true,missingThirdPreserved:true,result}
}
