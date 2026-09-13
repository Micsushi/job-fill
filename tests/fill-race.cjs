const { test } = require('node:test')
const assert = require('node:assert/strict')
const { load } = require('./regression.cjs')

test('delayed text fill preserves typing and edit-then-clear', async () => {
  const { captureFillGuard } = load('src/inject/app/services/formFields/utils/fillGuard.ts')
  const { TextInput } = load('src/inject/app/services/formFields/greenhouseReact/TextInput.ts', {
    '@src/shared/utils/getElements': {}, './xpaths': { xpaths: {} },
    './GreenhouseReactBaseInput': { GreenhouseReactBaseInput: class {} },
    '../utils': { fillReactTextInput: (input, value) => { input.value = value } },
  })
  for (const typed of ['User is typing', '']) {
    let resolve
    const field = { element: { isConnected: true }, editRevision: 0, inputElement: { value: '' },
      currentValue() { return this.inputElement.value },
      captureFillGuard() { return captureFillGuard(this) },
      answer: () => new Promise(r => { resolve = r }),
    }
    const filling = TextInput.prototype.fill.call(field)
    field.inputElement.value = typed
    field.editRevision++
    resolve([{ answer: 'Stored answer' }])
    await assert.rejects(filling, { name: 'FillCancelledError' })
    assert.equal(field.inputElement.value, typed)
  }
})

test('fill guard catches changed values without events and edits between steps', async () => {
  const { captureFillGuard } = load('src/inject/app/services/formFields/utils/fillGuard.ts')
  let value = ''
  const field = { element: { isConnected: true }, editRevision: 0, currentValue: () => value }
  const changed = captureFillGuard(field)
  value = 'Changed while waiting'
  assert.throws(() => changed.check(), { name: 'FillCancelledError' })
  const later = captureFillGuard(field)
  later.check()
  value = 'Extension intermediate value'
  await later.wait(Promise.resolve())
  field.editRevision++
  await assert.rejects(later.wait(Promise.resolve()), { name: 'FillCancelledError' })
})

test('a classic text fill rechecks after waiting in the queue', async () => {
  const { captureFillGuard } = load('src/inject/app/services/formFields/utils/fillGuard.ts')
  let queued, queuedReady
  const ready = new Promise(resolve => { queuedReady = resolve })
  const { TextInput } = load('src/inject/app/services/formFields/greenhouse/TextInput.ts', {
    '@src/shared/utils/getElements': {}, './xpaths': { xpaths: {} },
    './GreenhouseBaseInput': { GreenhouseBaseInput: class {} },
    '../utils': { fillReactTextInput: (input, value) => { input.value = value } },
    '@src/shared/utils/fieldFillerQueue': { enqueue: fn => new Promise((resolve, reject) => {
      queued = () => fn().then(resolve, reject); queuedReady()
    }) },
  })
  const input = { value: '', dispatchEvent() {} }
  const field = { element: { isConnected: true }, editRevision: 0,
    inputElement: () => input, currentValue: () => input.value,
    captureFillGuard() { return captureFillGuard(this) }, answer: async () => [{ answer: 'Stored' }],
  }
  const filling = TextInput.prototype.fill.call(field)
  await ready
  input.value = 'Typed while queued'
  field.editRevision++
  queued()
  await assert.rejects(filling, { name: 'FillCancelledError' })
  assert.equal(input.value, 'Typed while queued')
})
