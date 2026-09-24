const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

test('tab actions aggregate captured documents and report unreachable frames', async () => {
  const calls = []
  const chrome = {
    webNavigation: { getAllFrames: async query => {
      assert.deepEqual(JSON.parse(JSON.stringify(query)), { tabId: 12 })
      return [{ documentId: 'parent' }, { documentId: 'child' }, { documentId: 'gone' }]
    } },
    tabs: { sendMessage: async (tabId, message, target) => {
      calls.push([tabId, message.action, target.documentId])
      if (target.documentId === 'gone') throw Error('Document navigated away')
      return { ok: true, result: { total: 2, changed: 1, unchanged: 1, failed: 0 } }
    } },
  }
  const { runTabAction, describePageResult } = load('src/shared/utils/pageActions.ts', {}, { chrome })
  const result = await runTabAction(12, 'fill')
  assert.equal(result.total, 4)
  assert.equal(result.changed, 2)
  assert.equal(result.unchanged, 2)
  assert.equal(result.unavailableFrames, 1)
  assert.match(describePageResult(result), /1 frame\(s\) could not be reached/)
  assert.deepEqual(calls, [[12, 'fill', 'parent'], [12, 'fill', 'child'], [12, 'fill', 'gone']])
})

function load(path, dependencies = {}, globals = {}) {
  const exports = {}
  const source = fs.readFileSync(path, 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } })
  vm.runInNewContext(outputText, { exports, require: name => dependencies[name] || require(name),
    console, structuredClone, setTimeout, clearTimeout, ...globals })
  return exports
}

test('a failed fill settles and the next queued task still runs', async () => {
  const queue = load('src/shared/utils/fieldFillerQueue.ts').default
  const result = await Promise.race([
    queue.enqueue(async () => { throw Error('synthetic failure') }).then(() => 'resolved', () => 'rejected'),
    new Promise(resolve => setTimeout(() => resolve('pending'), 100)),
  ])
  assert.equal(result, 'rejected')
  let next = false
  await queue.enqueue(async () => { next = true })
  assert.equal(next, true)
})

test('website contexts cannot open the answer mirror', async () => {
  let opened = false
  const db = load('src/shared/utils/storage/PermanentDb.ts', {}, {
    location: { protocol: 'https:' }, indexedDB: { open() { opened = true; throw Error('must not open') } },
  })
  assert.equal(await db.loadFromPermanentDb(), null)
  assert.equal(opened, false)
})

test('numbered sections do not borrow sibling records', async () => {
  const memory = {}
  const chrome = { storage: { local: {
    get: async key => ({ [key]: memory[key] }),
    set: async values => Object.assign(memory, structuredClone(values)),
  } } }
  const { DataStore } = load('src/contentScript/utils/storage/DataStore.ts', {
    '@src/shared/utils/storage/PermanentDb': { saveToPermanentDb: async () => true, loadFromPermanentDb: async () => null },
  }, { chrome })
  const store = new DataStore('synthetic')
  store.loaded = true
  store.add({ fieldName: 'Company', fieldType: 'TextInput', section: 'Work Experience 1', answer: 'Example A' })
  store.add({ fieldName: 'Job Title', fieldType: 'TextInput', section: 'Work Experience 1 1', answer: 'First role' })
  store.add({ fieldName: 'Role Description', fieldType: 'TextArea', section: 'Work Experience 2', answer: 'Second role details' })
  assert.equal(store.search({ fieldName: 'Company', fieldType: 'TextInput', section: 'Work Experience 2' }).length, 0)
  assert.equal(store.search({ fieldName: 'Job Title', fieldType: 'TextInput', section: 'Work Experience 1' })[0].answer, 'First role')
  assert.equal(store.search({ fieldName: 'Job Title', fieldType: 'TextInput', section: 'Work Experience 2' }).length, 0)
  assert.equal(store.search({ fieldName: 'Role Description', fieldType: 'TextInput', section: 'Work Experience 2' })[0].answer, 'Second role details')
})

test('content entrypoint exposes no storage server or main-world bundle', () => {
  const source = fs.readFileSync('src/contentScript/contentScript.ts', 'utf8')
  assert.doesNotMatch(source, /new Server|injectScript|new DataStore/)
  const manifest = JSON.parse(fs.readFileSync('src/static/manifest.json', 'utf8'))
  assert.equal((manifest.web_accessible_resources || []).some(group => group.resources.includes('inject.js')), false)
})

test('service worker serializes concurrent callers, protects storage, and persists history', async () => {
  const memory = { answers1010_maintenanceVersion: 100 }
  let access
  let listener
  let failWrite = false
  let failMirrorOnce = true
  let installedMenu, clickedMenu, menuOptions
  const menuFills = []
  const chrome = {
    runtime: { id: 'synthetic-extension', getURL: p => 'chrome-extension://synthetic-extension/' + p,
      onMessage: { addListener: fn => { listener = fn } },
      onInstalled: { addListener: fn => { installedMenu = fn } } },
    contextMenus: { create: options => { menuOptions = options }, onClicked: { addListener: fn => { clickedMenu = fn } } },
    storage: { local: {
      setAccessLevel: async options => { access = options.accessLevel },
      get: async keys => keys === undefined ? structuredClone(memory) : Object.fromEntries(
        (Array.isArray(keys) ? keys : [keys]).map(key => [key, structuredClone(memory[key])])),
      set: async values => {
         if (failWrite) throw Error('synthetic storage failure')
         if (failMirrorOnce && Object.prototype.hasOwnProperty.call(values, 'answers1010_backup')) {
           failMirrorOnce = false
           throw Error('synthetic mirror quota')
         }
         await new Promise(r => setTimeout(r, 1))
         Object.assign(memory, structuredClone(values))
       },
    } },
  }
  const storageModule = load('src/contentScript/utils/storage/DataStore.ts', {
    '@src/shared/utils/storage/PermanentDb': { saveToPermanentDb: async () => true, loadFromPermanentDb: async () => null },
  }, { chrome })
  const documentModule = load('src/shared/utils/storage/defaultDocuments.ts', {}, { chrome })
  const dependencies = {
    '@src/contentScript/utils/storage/DataStore': storageModule,
    '@src/contentScript/utils/storage/Answers1010': { migrate1010: async () => {} },
    '@src/contentScript/utils/storage/migrateEducationSectionNames': { migrateEducation: async () => {} },
    '@src/shared/utils/storage/storeClient': { STORE_MESSAGE: 'JAF_STORE' },
    '@src/shared/utils/storage/defaultDocuments': documentModule,
    '@src/shared/utils/pageActions': { runTabAction: async (tabId, action) => { menuFills.push([tabId, action]); return { changed: 0 } } },
  }
  const start = () => load('src/background/background.ts', dependencies, { chrome })
  start()
  installedMenu()
  assert.equal(menuOptions.id, 'job-fill-page')
  clickedMenu({ menuItemId: menuOptions.id }, { id: 12 })
  clickedMenu({ menuItemId: 'other' }, { id: 12 })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(menuFills, [[12, 'fill']])
  const sender = { id: chrome.runtime.id, url: chrome.runtime.getURL('popup.html') }
  const send = (operation, data, from = sender) => new Promise(resolve => listener({ type: 'JAF_STORE', operation, data }, from, resolve))
  const record = name => ({ fieldName: name, fieldType: 'TextInput', section: '', answer: 'synthetic' })
  const results = await Promise.all([send('addRecord', record('Alpha')), send('addRecord', record('Beta'))])
  assert.ok(results.every(r => r.ok))
  assert.equal(memory.answers1010.store.length, 2)
  assert.equal(new Set(memory.answers1010.store.map(([id]) => id)).size, 2)
  assert.equal(access, 'TRUSTED_CONTEXTS')
  const fieldSender = { id: chrome.runtime.id, url: 'https://jobs.example.test/apply' }
  assert.equal((await send('getAutoFill', null, fieldSender)).data, false)
  assert.equal((await send('setAutoFill', true, fieldSender)).ok, false)
  assert.equal((await send('setAutoFill', true)).data, true)
  assert.equal((await send('getAutoFill', null, fieldSender)).data, true)
  assert.equal((await send('getAll', null, { id: chrome.runtime.id, url: 'https://example.test/' })).ok, false)
  assert.equal((await send('deleteAnswer', 0, { id: 'other', url: sender.url })).ok, false)
  start() // simulated worker restart: same durable memory, no previous queue/state
  assert.equal((await send('getAll')).data.length, 2)
  assert.equal((await send('undoAnswer')).ok, true)
  assert.equal((await send('getAll')).data.length, 1)
  assert.equal((await send('redoAnswer')).ok, true)
  assert.equal((await send('getAll')).data.length, 2)
  const resume = { name: 'resume.txt', type: 'text/plain', size: 6, lastModified: 0, body: 'data:text/plain;base64,cmVzdW1l' }
  assert.equal((await send('setDocument', { kind: 'resume', file: resume })).ok, true)
  const exported = (await send('exportDb')).data
  assert.equal(exported.version, 2)
  assert.deepEqual(exported.documents.resume, resume)
  await send('setDocument', { kind: 'resume', file: null })
  assert.equal((await send('getDocuments')).data.resume, undefined)
  const imported = (await send('importDb', { mode: 'merge', data: exported })).data
  assert.equal(imported.documentsImported, 1)
  assert.deepEqual((await send('getDocuments')).data.resume, resume)
  failWrite = true
  assert.equal((await send('addRecord', record('Failed write'))).ok, false)
  failWrite = false
  assert.equal((await send('getAll')).data.length, 2)
  assert.equal((await send('addRecord', { ...record('Enter preference'), confirmWithEnter: true })).data.confirmWithEnter, true)
  const expected = (await send('getAll')).data.slice(0, 2).map(storageModule.convert1010To106)
  const replacement = { expected, answer: storageModule.convert1010To106(record('Combined')) }
  const previous = structuredClone(memory.answers1010)
  failWrite = true
  assert.equal((await send('replaceAnswers', replacement)).ok, false)
  failWrite = false
  assert.deepEqual(memory.answers1010, previous)
  assert.equal((await send('getAll')).data.length, 3)
  assert.equal((await send('replaceAnswers', replacement)).ok, true)
  assert.equal((await send('getAll')).data.length, 2)
  assert.equal((await send('undoAnswer')).ok, true)
  assert.equal((await send('getAll')).data.length, 3)
  await send('updateAnswer', { ...expected[0], answer: 'Concurrent edit' })
  assert.equal((await send('replaceAnswers', replacement)).ok, false)
  assert.ok((await send('getAll')).data.some(r => r.answer === 'Concurrent edit'))
  const beforeImport = structuredClone(memory.answers1010)
  assert.equal((await send('importDb', { mode: 'replace', data: { wrong: [] } })).ok, false)
  assert.equal((await send('importDb', { mode: 'replace', data: { records: [{ fieldName: '' }] } })).ok, false)
  assert.deepEqual(memory.answers1010, beforeImport)
  const rows = (await send('getAll')).data
  const retained = rows[0]
  const removed = rows[1]
  assert.equal((await send('replaceAnswers', {
    expected: [storageModule.convert1010To106(removed)], answer: storageModule.convert1010To106(retained),
  })).ok, true)
  await send('undoAnswer')
  const undone = (await send('getAll')).data
  assert.ok(undone.some(r => r.id === retained.id))
  assert.ok(undone.some(r => r.id === removed.id))
  const structured = (await send('addRecord', { ...record('Structured fixture'), answer: { first: 'A', second: 'B' } })).data
  const reordered = { ...storageModule.convert1010To106(structured), answer: { second: 'B', first: 'A' } }
  assert.equal((await send('replaceAnswers', { expected: [reordered], answer: { ...reordered, answer: 'Replaced' } })).ok, true)
  const deleting = (await send('getAll')).data.slice(0, 2).map(storageModule.convert1010To106)
  const beforeDelete = structuredClone(memory.answers1010)
  failWrite = true
  assert.equal((await send('deleteAnswers', deleting)).ok, false)
  failWrite = false
  assert.deepEqual(memory.answers1010, beforeDelete)
  assert.equal((await send('deleteAnswers', deleting)).ok, true)
  assert.equal((await send('getAll')).data.length, beforeDelete.store.length - 2)
  assert.equal((await send('undoAnswer')).ok, true)
  assert.equal((await send('getAll')).data.length, beforeDelete.store.length)
  assert.equal((await send('deleteAnswers', [{ ...deleting[0], answer: 'stale' }])).ok, false)
})

test('keyboard undo leaves closed widget editors and synthetic keys alone', async () => {
  let listener
  let requests = 0
  const document = { activeElement: null, addEventListener: (_, fn) => { listener = fn }, dispatchEvent() {} }
  const { listenForUndoShortcut } = load('src/inject/undoShortcut.ts', {
    './app/services/formFields/baseFormInput': { registeredInputs: () => [] },
    './app/services/contentScriptApi': { contentScriptAPI: { send: async () => { requests++; return { ok: false } } } },
    '@src/shared/utils/debug': { debugError() {} },
  }, { document })
  listenForUndoShortcut()
  const event = { isTrusted: true, ctrlKey: true, key: 'z', preventDefault() {} }
  await listener({ ...event, target: { tagName: 'DIV', classList: { contains: name => name === 'jaf-widget' } } })
  await listener({ ...event, isTrusted: false })
  assert.equal(requests, 0)
  await listener(event)
  assert.equal(requests, 1)
})

test('bulk actions preserve corrections and count no-op outcomes honestly', async () => {
  const inputs = [
    { element: {}, currentValue: () => 'manual correction', fill: async () => { throw Error('must preserve') } },
    { element: {}, currentValue: () => '', fill: async () => {} },
    { element: {}, currentValue: () => false, userEdited: true, fill: async () => { throw Error('must preserve false') } },
    { element: {}, currentValue: () => '', fill: async () => { throw Error('synthetic failure') } },
  ]
  let value = ''
  inputs.push({ element: {}, currentValue: () => value, fill: async () => { value = 'filled' } })
  inputs.forEach(input => { input.triggerReactUpdate = () => {} })
  const { runPageAction } = load('src/inject/pageActions.ts', {
    './app/services/formFields/baseFormInput': { registeredInputs: () => inputs },
  }, { document: { contains: () => true, querySelectorAll: () => [] } })
  const result = await runPageAction('fill')
  assert.equal(result.changed, 1)
  assert.equal(result.unchanged, 3)
  assert.equal(result.failed, 1)
})

test('opt-in automatic fill overwrites existing values', async () => {
  let value = 'Existing application value'
  const input = {
    element: {},
    userEdited: true,
    currentValue: () => value,
    fill: async () => { value = 'Saved answer' },
    triggerReactUpdate: () => {},
  }
  const { runPageAction } = load('src/inject/pageActions.ts', {
    './app/services/formFields/baseFormInput': { registeredInputs: () => [input] },
  }, { document: { contains: () => true, querySelectorAll: () => [] } })
  const result = await runPageAction('fill', { overwrite: true })
  assert.equal(value, 'Saved answer')
  assert.equal(result.changed, 1)
  assert.equal(result.unchanged, 0)
})

test('recognized pages automatically fill each newly discovered field once', async () => {
  const inputs = []
  const fills = []
  let discoveries = 0
  let observe
  const register = async () => {
    discoveries++
    if (discoveries <= 2) inputs.push({ id: discoveries, element: {} })
  }
  const idleRegister = async () => {}
  const { startFields } = load('src/inject/inject.ts', {
    './app/services/formFields/workday': { RegisterInputs: register },
    './app/services/formFields/greenhouse': { RegisterInputs: idleRegister },
    './app/services/formFields/greenhouseReact': { RegisterInputs: idleRegister },
    './app/services/formFields/lever': { RegisterInputs: idleRegister },
    './app/services/formFields/generic': { RegisterInputs: idleRegister },
    './app/services/formFields/baseFormInput': { registeredInputs: () => inputs },
    './pageActions': { runPageAction: async (action, options) => fills.push({ action, ...options }) },
    './undoShortcut': { listenForUndoShortcut() {} },
    '@src/shared/utils/debug': {},
  }, {
    document: { documentElement: {}, querySelector: () => null },
    window: { location: { host: 'jobs.myworkdayjobs.com' } },
    MutationObserver: class {
      constructor(callback) { observe = callback }
      observe() {}
    },
  })

  await startFields(true)
  assert.equal(fills.length, 1)
  assert.equal(fills[0].overwrite, true)
  assert.deepEqual(fills[0].inputs.map(input => input.id), [1])
  observe()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(fills[1].inputs.map(input => input.id), [2])
  observe()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(fills.length, 2)
})

module.exports = { load }
