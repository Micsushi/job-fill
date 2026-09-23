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
  const target = await context.newPage()
  const url = 'https://security.myworkdayjobs.com/save-widget'
  await target.route(url, route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><div data-automation-id="formField-email"><label>Email Address</label><input id="email" type="text" value="synthetic@example.test"></div>',
  }))

  let dialogMessage = null
  target.on('dialog', async dialog => {
    dialogMessage = dialog.message()
    await dialog.accept()
  })
  await target.goto(url)
  await target.waitForFunction(() => document.querySelector('.jaf-widget'))
  const widget = await target.locator('.jaf-widget').boundingBox()
  if (!widget) throw Error('Save widget was not visible')

  // No answer exists in the fresh profile, so the Save button is the second
  // 24px control after Fill and its divider.
  await target.mouse.click(widget.x + 37, widget.y + widget.height / 2)
  await popup.waitForTimeout(200)

  const saved = (await request('getAll')).data.filter(record => record.fieldName === 'Email Address')
  if (dialogMessage) throw Error(`Save showed an alert: ${dialogMessage}`)
  if (saved.length !== 1 || saved[0].answer !== 'synthetic@example.test') {
    throw Error(`Save did not persist the field: ${JSON.stringify(saved)}`)
  }

  await target.close()
  await popup.close()
  return { widgetSave: true, saved: saved[0].answer }
}
