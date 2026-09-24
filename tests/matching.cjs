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

test('screening answers follow intent and country without swapping legal questions', () => {
  const { DataStore, convert1010To106, convert106To1010 } = load('src/contentScript/utils/storage/DataStore.ts', {
    '@src/shared/utils/storage/PermanentDb': { saveToPermanentDb: async () => true, loadFromPermanentDb: async () => null },
  })
  const store = new DataStore('screening'); store.loaded = true
  const legal = 'Are you legally entitled to work in the country you are applying for?'
  const sponsor = 'Do you now or in the future require sponsorship from an employer to work in the country for which you are applying?'
  const legalRecord = store.add({ fieldName: legal, fieldType: 'LeverRadioGroup', section: '', answer: 'Yes', questionCountry: 'Canada' })
  assert.equal(convert106To1010(convert1010To106(legalRecord)).questionCountry, 'Canada')
  store.add({ fieldName: sponsor, fieldType: 'LeverRadioGroup', section: '', answer: 'No', questionCountry: 'Canada' })
  store.add({ fieldName: 'Are you willing to move for work?', fieldType: 'LeverRadioGroup', section: '', answer: 'Yes' })
  const search = (fieldName, fieldType = 'BooleanRadio') => JSON.parse(JSON.stringify(store.search({ fieldName, fieldType, section: '' }).map(item => item.answer)))
  assert.deepEqual(search('Are you legally authorized to work in Canada?'), ['Yes'])
  assert.deepEqual(search('Do you need employer sponsorship to work in Canada?'), ['No'])
  assert.deepEqual(search('Are you open to relocating for this role?'), ['Yes'])
  assert.deepEqual(search('Are you legally entitled to work in the United States?'), ['Yes'])
  assert.deepEqual(search('Are you legally authorized to work in Germany?'), ['Yes'])
  assert.deepEqual(search('Are you legally entitled to work in the country you are applying for?', 'LeverRadioGroup'), ['Yes'])
  assert.deepEqual(search('Can you work without sponsorship in Canada?'), [])
  assert.deepEqual(search('Are you willing to move to Toronto?'), [])
  assert.deepEqual(search('Do you consent to a background check?'), [])
  assert.deepEqual(search('Are you legally authorized to work in Canada?', 'TextInput'), [])
  store.add({ fieldName: 'Do you have the right to work in Germany?', fieldType: 'BooleanRadio', section: '', answer: 'No' })
  assert.deepEqual(search('Are you legally authorized to work in Germany?'), ['No'])
  assert.deepEqual(search('Are you legally authorized to work in France?'), ['Yes'])
  store.add({ fieldName: 'Are you willing to go through a background check?', fieldType: 'LeverRadioGroup', section: '', answer: 'Yes' })
  store.add({ fieldName: 'Are you comfortable working hybrid 2-3 days a week?', fieldType: 'LeverRadioGroup', section: '', answer: 'Yes' })
  assert.deepEqual(search('Do you consent to background screening?'), ['Yes'])
  assert.deepEqual(search('Are you open to a hybrid arrangement 2-3 days per week?'), ['Yes'])
  assert.deepEqual(search('Are you comfortable working hybrid 5 days a week?'), [])
  assert.deepEqual(search('Have you completed a background check?'), [])
  store.add({ fieldName: 'Are you eligible to work in the country of this position?', fieldType: 'BooleanRadio', section: '', answer: 'Yes' })
  assert.deepEqual(search('Do you have the right to work in the country where you applied?'), ['Yes'])
})

test('built-in screening defaults cover universal answers without touching unrelated compliance', () => {
  const { DataStore } = load('src/contentScript/utils/storage/DataStore.ts', {
    '@src/shared/utils/storage/PermanentDb': { saveToPermanentDb: async () => true, loadFromPermanentDb: async () => null },
  })
  const store = new DataStore('defaults'); store.loaded = true
  const search = (fieldName, fieldType = 'SimpleDropdown') => store.search({ fieldName, fieldType, section: '' })
  const answer = (fieldName, fieldType) => JSON.parse(JSON.stringify(search(fieldName, fieldType)[0]?.answer))

  assert.deepEqual(answer("As of today's date, are you 18 years of age or older?"), ['Yes'])
  assert.deepEqual(answer('Are you under 18 years of age?'), ['No'])
  assert.deepEqual(answer('Are you a current or former employee of Ernst & Young?'), ['No'])
  assert.deepEqual(answer('Have you ever worked for Example Company?', 'BooleanRadio'), 'No')
  assert.deepEqual(answer('Are you an immediate family member of a partner at Example Company?'), ['No'])
  assert.deepEqual(answer('Were you referred by a current employee?'), ['No'])
  assert.deepEqual(answer('Are you legally allowed to work in Canada?'), ['Yes'])
  assert.deepEqual(answer('Do you have authorization to work in the United States?', 'LeverRadioGroup'), 'Yes')
  assert.equal(search('Do you require employer sponsorship to work in Canada?').length, 0)
  assert.equal(search('Are you aware of a non-competition agreement?').length, 0)
  assert.equal(search('Do you own intellectual property rights?').length, 0)
  assert.equal(search('Current employer name', 'TextInput').length, 0)

  store.add({ fieldName: 'Are you a current or former employee of Example Company?', fieldType: 'SimpleDropdown', section: '', answer: ['Yes'] })
  assert.deepEqual(answer('Are you a current or former employee of Example Company?'), ['Yes'], 'Explicit saved answers must override defaults')
  assert.equal(store.getAll().length, 1, 'Built-in defaults must not be stored')
})

test('a full-name field never borrows a first, last, or preferred name', () => {
  const { DataStore } = load('src/contentScript/utils/storage/DataStore.ts', {
    '@src/shared/utils/storage/PermanentDb': { saveToPermanentDb: async () => true, loadFromPermanentDb: async () => null },
  })
  const store = new DataStore('names'); store.loaded = true
  for (const [fieldName, answer] of [['First name', 'Taylor'], ['Last name', 'Smith'], ['Preferred name', 'Tay']]) {
    store.add({ fieldName, answer, fieldType: 'TextInput', section: '' })
  }
  const search = fieldName => store.search({ fieldName, fieldType: 'LeverTextInput', section: '' })
  assert.equal(search('Full name').length, 0)
  assert.equal(search('Name').length, 0)
  store.add({ fieldName: 'Full name', answer: 'Taylor Smith', fieldType: 'TextInput', section: '' })
  assert.equal(search('Full name')[0].answer, 'Taylor Smith')
})
