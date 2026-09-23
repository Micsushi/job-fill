async page => {
  const context = page.context()
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const popup = await context.newPage()
  await popup.goto(worker.url().split('/').slice(0, 3).join('/') + '/popup.html')
  await context.route(/^https?:/, route => route.abort())

  const target = await context.newPage()
  const url = 'https://security.myworkdayjobs.com/layout'
  const field = (id, label, parts) => `<div class="field" data-automation-id="formField-${id}"><div class="anchor"><label>${label}</label><div data-automation-id="dateInputWrapper">${parts.map(part => `<input type="number" id="${id}-${part}" aria-label="${part}">`).join('')}</div></div></div>`
  await target.route(url, route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html>' +
      '<style>body{margin:0;padding:24px;font:16px sans-serif}.row{display:flex;gap:32px;margin-top:48px}.field{width:164px}.anchor{position:relative;margin-top:32px}.anchor label{position:absolute;bottom:calc(100% + 8px);left:0}input{box-sizing:border-box;width:100%;height:40px}</style>' +
      '<div class="row">' +
      field('from', 'From', ['Month', 'Day', 'Year']) +
      field('to', 'To', ['Month', 'Day', 'Year']) +
      '</div>',
  }))
  await target.goto(url)
  await target.waitForFunction(() => document.querySelectorAll('.jaf-widget').length === 2)

  const overlaps = await target.evaluate(() => {
    const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
    return [...document.querySelectorAll('.jaf-widget')].map(widget => ({
      widget: widget.getBoundingClientRect().toJSON(),
      controls: [...(widget.closest('[data-automation-id^="formField-"]') || widget.parentElement).querySelectorAll('input, textarea, select, [contenteditable="true"]')]
        .filter(control => !widget.contains(control))
        .map(control => ({ id: control.id, rect: control.getBoundingClientRect().toJSON() }))
        .filter(control => intersects(widget.getBoundingClientRect(), control.rect)),
    }))
  })
  await target.close()
  await popup.close()
  if (overlaps.some(({ controls }) => controls.length)) throw Error(`Widget overlaps a form control: ${JSON.stringify(overlaps)}`)
  return { collisionFree: true, overlaps }
}
