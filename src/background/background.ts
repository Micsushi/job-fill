import { DataStore, convert106To1010, convert1010To106, sanitizeImportedRecord } from '@src/contentScript/utils/storage/DataStore'
import { migrate1010 } from '@src/contentScript/utils/storage/Answers1010'
import { migrateEducation } from '@src/contentScript/utils/storage/migrateEducationSectionNames'
import { STORE_MESSAGE } from '@src/shared/utils/storage/storeClient'
import {
  documentKindFor,
  getDefaultDocuments,
  importDefaultDocuments,
  parseDefaultDocuments,
  setDefaultDocument,
} from '@src/shared/utils/storage/defaultDocuments'
import isEqual from 'lodash/isEqual'
import { runTabAction } from '@src/shared/utils/pageActions'

const FILL_MENU_ID = 'job-fill-page'
const AUTO_FILL_KEY = 'autoFillRecognizedPages'
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: FILL_MENU_ID,
    title: 'Fill page with Job Fill',
    contexts: ['all'],
    documentUrlPatterns: ['http://*/*', 'https://*/*'],
  })
})
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== FILL_MENU_ID || tab?.id === undefined) return
  void runTabAction(tab.id, 'fill').catch(error => console.warn('Job Fill: right-click fill failed', error))
})

const answers = new DataStore('answers1010')
// ponytail: one queue for this small local store; no cross-context snapshot writers.
let operations: Promise<unknown> = Promise.resolve()
const protectedStorage = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
const popupOperations = new Set(['getAll', 'history', 'addRecord', 'updateRecord', 'exportDb', 'importDb', 'cleanUp', 'getDocuments', 'setDocument', 'getAutoFill', 'setAutoFill'])
const fieldOperations = new Set(['getAnswer', 'addAnswer', 'saveAnswer', 'updateAnswer', 'replaceAnswers', 'deleteAnswers', 'deleteAnswer', 'undoAnswer', 'redoAnswer', 'getDefaultDocument', 'getAutoFill'])

function recordOf(data: any) {
  const record = sanitizeImportedRecord(data)
  if (!record) throw new Error('Invalid answer')
  return record
}

function idOf(id: any): number {
  if (!Number.isSafeInteger(id) || id < 0) throw new Error('Invalid answer ID')
  return id
}

async function dispatch(operation: string, data: any) {
  await protectedStorage
  if (operation === 'getAutoFill') {
    return Boolean((await chrome.storage.local.get(AUTO_FILL_KEY))[AUTO_FILL_KEY])
  }
  if (operation === 'setAutoFill') {
    if (typeof data !== 'boolean') throw new Error('Invalid auto-fill setting')
    await chrome.storage.local.set({ [AUTO_FILL_KEY]: data })
    return data
  }
  if (!answers.loaded) {
    await migrate1010()
    await migrateEducation()
    await answers.load()
  }
  switch (operation) {
    case 'getAll': return answers.getAll()
    case 'history': return { undo: answers.nextUndoLabel(), redo: answers.nextRedoLabel() }
    case 'exportDb': return {
      ...answers.exportDb(),
      version: 2,
      documents: await getDefaultDocuments(),
    }
    case 'getDocuments': return getDefaultDocuments()
    case 'setDocument':
      if (data?.kind !== 'resume' && data?.kind !== 'coverLetter') throw new Error('Invalid document kind')
      return setDefaultDocument(data.kind, data.file)
    case 'getDefaultDocument':
      if (typeof data !== 'string') throw new Error('Invalid field name')
      return (await getDefaultDocuments())[documentKindFor(data)] || null
    case 'getAnswer':
      if (!data || !['fieldName', 'section', 'fieldType'].every(key => typeof data[key] === 'string')) throw new Error('Invalid field path')
      return answers.search(data).map(convert1010To106)
    case 'addAnswer':
    case 'saveAnswer': return convert1010To106(answers.add(recordOf(convert106To1010(data))))
    case 'updateAnswer':
      return convert1010To106(answers.update({ ...recordOf(convert106To1010(data)), id: idOf(data.id) }))
    case 'addRecord': return answers.add(recordOf(data))
    case 'replaceAnswers': {
      const replacement = recordOf(convert106To1010(data.answer))
      if (!Array.isArray(data.expected)) throw new Error('Invalid replacement')
      const ids = data.expected.map(expected => {
        const id = idOf(expected.id)
        if (!isEqual(recordOf(answers.get(id)), recordOf(convert106To1010(expected)))) {
          throw new Error('Saved answers changed; refresh before replacing')
        }
        return id
      })
      if (new Set(ids).size !== ids.length) throw new Error('Duplicate answer ID')
      return convert1010To106(answers.replace(ids, replacement))
    }
    case 'updateRecord': return answers.update({ ...recordOf(data), id: idOf(data.id) })
    case 'deleteAnswers': {
      if (!Array.isArray(data)) throw new Error('Invalid deletion')
      const ids = data.map(expected => {
        const id = idOf(expected.id)
        if (!isEqual(recordOf(answers.get(id)), recordOf(convert106To1010(expected)))) throw new Error('Saved answers changed')
        return id
      })
      if (new Set(ids).size !== ids.length) throw new Error('Duplicate answer ID')
      return answers.deleteMany(ids)
    }
    case 'deleteAnswer': return answers.delete(idOf(data))
    case 'undoAnswer': return answers.undo()
    case 'redoAnswer': return answers.redo()
    case 'cleanUp': return answers.cleanUp()
    case 'importDb': {
      if (data?.mode !== 'merge' && data?.mode !== 'replace') throw new Error('Invalid import mode')
      const hasDocuments = data.data && Object.prototype.hasOwnProperty.call(data.data, 'documents')
      const documents = hasDocuments ? parseDefaultDocuments(data.data.documents) : null
      const result = await answers.importDb(data.data, data.mode)
      const documentsImported = documents
        ? await importDefaultDocuments(documents, data.mode)
        : 0
      return { ...result, documentsImported }
    }
  }
  throw new Error('Unknown operation')
}

const mutations = new Set(['addAnswer', 'saveAnswer', 'updateAnswer', 'replaceAnswers', 'addRecord', 'updateRecord', 'deleteAnswer', 'deleteAnswers'])
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== STORE_MESSAGE) return
  const popup = sender.url === chrome.runtime.getURL('popup.html')
  if (sender.id !== chrome.runtime.id ||
      (!fieldOperations.has(message.operation) && !(popup && popupOperations.has(message.operation)))) {
    respond({ ok: false })
    return
  }
  const operation = operations.then(async () => {
    try {
      const data = await dispatch(message.operation, message.data)
      if (mutations.has(message.operation)) await answers.persist()
      return { ok: true, data }
    } catch {
      answers.loaded = false
      return { ok: false }
    }
  })
  operations = operation.catch(() => {})
  operation.then(respond, () => respond({ ok: false }))
  return true
})
