import { ResponseBody } from '../types'
import type { SavedAnswer, NewAnswer } from '@src/contentScript/utils/storage/DataStoreTypes'
import type { DataStore } from '@src/contentScript/utils/storage/DataStore'

export const STORE_MESSAGE = 'JAF_STORE'

export async function storeRequest<T = any>(operation: string, data?: any): Promise<T> {
  const response: ResponseBody<T> = await chrome.runtime.sendMessage({ type: STORE_MESSAGE, operation, data })
  if (!response?.ok) throw new Error('Job Fill storage operation failed')
  return response.data
}

// Popup reads snapshots; the service worker alone owns mutation and IDs.
export const answerStore = {
  getAll: () => storeRequest<SavedAnswer[]>('getAll'),
  history: () => storeRequest<{ undo: string | null; redo: string | null }>('history'),
  add: (record: NewAnswer) => storeRequest<SavedAnswer>('addRecord', record),
  update: (record: SavedAnswer) => storeRequest<SavedAnswer>('updateRecord', record),
  delete: (id: number) => storeRequest<boolean>('deleteAnswer', id),
  undo: () => storeRequest<string | null>('undoAnswer'),
  redo: () => storeRequest<string | null>('redoAnswer'),
  cleanUp: () => storeRequest<Awaited<ReturnType<DataStore['cleanUp']>>>('cleanUp'),
  exportDb: () => storeRequest<ReturnType<DataStore['exportDb']>>('exportDb'),
  importDb: (data: any, mode: 'merge' | 'replace') =>
    storeRequest<Awaited<ReturnType<DataStore['importDb']>> & { documentsImported: number }>('importDb', { data, mode }),
}
