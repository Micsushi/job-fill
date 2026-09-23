async page => {
  const target = await page.context().newPage()
  const url = 'https://job-boards.greenhouse.io/body-replacement'
  const form = '<div class="application--container"><div class="text-input-wrapper"><label for="first">First Name</label><input id="first" type="text"></div></div>'
  await target.route(url, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' + form }))
  await target.goto(url)
  await target.locator('.jaf-widget').waitFor()
  await target.evaluate(html => {
    const body = document.createElement('body')
    body.innerHTML = html
    document.body.replaceWith(body)
  }, form)
  await target.locator('.jaf-widget').waitFor({ timeout: 3000 })
  if (await target.locator('.jaf-widget').count() !== 1) throw Error('Duplicate widget after body replacement')
  await target.close()
  return { automaticDiscoveryAfterBodyReplacement: true }
}
