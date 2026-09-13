const { test } = require('node:test')
const assert = require('node:assert/strict')
const { load } = require('./regression.cjs')

test('reconciled matching preserves explicit rules, field types and section boundaries', async () => {
  const memory = {}
  const chrome = { storage: { local: { get: async () => ({}), set: async values => Object.assign(memory, values) } } }
  const { DataStore, convert106To1010, convert1010To106 } = load('src/contentScript/utils/storage/DataStore.ts', {
    '@src/shared/utils/storage/PermanentDb': { saveToPermanentDb: async () => true, loadFromPermanentDb: async () => null },
  }, { chrome })
  const store = new DataStore('matching'); store.loaded = true
  const record = { fieldName: 'First name', section: '', fieldType: 'TextInput', answer: 'Taylor', matchRule: 'keywords', keywords: ['first', 'name'], keywordsMode: 'all' }
  const saved = store.add(record)
  store.add({ ...record, matchRule: 'exact' })
  assert.deepEqual(JSON.parse(JSON.stringify(convert106To1010(convert1010To106(saved)))).keywords, ['first', 'name'])
  const search = (fieldName, section = '', fieldType = 'LeverTextInput') => store.search({ fieldName, section, fieldType })
  assert.equal(search('Your first name').length, 1)
  assert.equal(search('Your last name').length, 0)
  assert.equal(search('Your firstname').length, 0)
  assert.equal(search('Your first name', 'education 2').length, 0)
  assert.equal(search('Your first name', '', 'MonthYear').length, 0)
  store.add({ fieldName: 'Have you worked at Example A?', fieldType: 'TextInput', section: '', answer: 'Yes', matchRule: 'exact' })
  assert.equal(search('Have you worked at Example B?').length, 0)
  store.add({ fieldName: 'Prior work', fieldType: 'TextInput', section: '', answer: 'No', matchRule: 'starts_with', matchPhrase: 'Have you previously worked at' })
  assert.equal(search('Have you previously worked at Example B?').length, 1)
  await store.cleanUp()
  assert.equal(store.getAll().filter(item => item.answer === 'Taylor').length, 2, 'Different rules must not deduplicate')
  await store.importDb({ store: [{ fieldName: 'Legacy object', fieldType: 'TextInput', section: '', answer: 'Object format' }] })
  assert.equal(search('Legacy object').length, 1)
})

test('manual activation injects only into the captured document and never on Clear', async () => {
  let loaded = false
  const injected = []
  const chrome = {
    webNavigation: { getAllFrames: async () => [{ documentId: 'captured' }] },
    tabs: { sendMessage: async () => { if (!loaded) throw Error('No receiver'); return { ok: true, result: { total: 1, changed: 1, unchanged: 0, failed: 0 } } } },
    scripting: { executeScript: async options => { injected.push(JSON.parse(JSON.stringify(options))); loaded = true } },
  }
  const { runTabAction } = load('src/shared/utils/pageActions.ts', {}, { chrome })
  assert.equal((await runTabAction(7, 'clear')).unavailableFrames, 1)
  assert.equal(injected.length, 0)
  assert.equal((await runTabAction(7, 'fill')).changed, 1)
  assert.deepEqual(injected, [{ target: { tabId: 7, documentIds: ['captured'] }, files: ['contentScript.js'] }])
})
