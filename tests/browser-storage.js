async page => {
  const context = page.context()
  const popup = context.pages().find(p => p.url().endsWith('/popup.html'))
  const worker = context.serviceWorkers()[0]
  const check = (ok, message) => { if (!ok) throw Error(message) }
  const canonical = records => JSON.stringify([...records].sort((a, b) => a.id - b.id), (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value)
  const request = (operation, data) => popup.evaluate(({ operation, data }) => chrome.runtime.sendMessage({ type: 'JAF_STORE', operation, data }), { operation, data })
  const one = (await request('addRecord', { fieldName: 'Atomic fixture', fieldType: 'TextInput', section: '', answer: 'One' })).data
  const two = (await request('addRecord', { fieldName: 'Atomic fixture', fieldType: 'TextInput', section: '', answer: 'Two' })).data
  const asAnswer = record => ({ id: record.id, answer: record.answer, path: { fieldName: record.fieldName, fieldType: record.fieldType, section: record.section } })
  const replacement = { expected: [one, two].map(asAnswer), answer: { answer: 'Replacement', path: asAnswer(one).path } }
  const before = (await request('getAll')).data
  await worker.evaluate(() => {
    const original = chrome.storage.local.set.bind(chrome.storage.local)
    let writes = 0
    chrome.storage.local.set = async values => {
      // Both the mirrored write and the primary-only retry must fail.
      if (++writes === 2) chrome.storage.local.set = original
      throw Error('Synthetic failed write')
    }
  })
  check(!(await request('replaceAnswers', replacement)).ok, 'Failed replacement reported success')
  check(canonical((await request('getAll')).data) === canonical(before), 'Failed replacement lost originals')
  check((await request('replaceAnswers', replacement)).ok, 'Replacement failed')
  check((await request('undoAnswer')).ok, 'Undo failed')
  const restored = (await request('getAll')).data
  check(restored.some(r => r.id === one.id) && restored.some(r => r.id === two.id), 'Single undo did not restore both answers')

  await popup.bringToFront()
  await popup.getByRole('button', { name: 'Manage', exact: true }).click()
  await popup.getByRole('button', { name: 'Add Field', exact: true }).click()
  await popup.getByLabel('Field Name (e.g. First Name, LinkedIn URL)').fill('UI failure fixture')
  await popup.getByLabel('Answer Value', { exact: true }).fill('Keep this draft')
  await worker.evaluate(() => {
    const original = chrome.storage.local.set.bind(chrome.storage.local)
    let writes = 0
    chrome.storage.local.set = async values => {
      if (++writes === 2) chrome.storage.local.set = original
      throw Error('Synthetic failed write')
    }
  })
  await popup.getByRole('button', { name: 'Add to DB', exact: true }).click()
  await popup.getByText('Database operation failed. Your current edits were kept. Try again.', { exact: true }).waitFor()
  check(await popup.getByLabel('Answer Value', { exact: true }).inputValue() === 'Keep this draft', 'Failed save discarded draft')
  check(!(await request('getAll')).data.some(r => r.fieldName === 'UI failure fixture'), 'Failed UI write persisted')
  await popup.getByRole('button', { name: 'Cancel', exact: true }).click()
  await popup.getByRole('button', { name: 'Close', exact: true }).click()
  return { atomicFailurePreservesOriginals: true, singleUndoRestoresAll: true, failedUiSaveKeepsDraft: true }
}
