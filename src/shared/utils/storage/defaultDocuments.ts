import { LocalStorageFile } from '../file'

/**
 * Documents that stand in for any file field with no answer of its own.
 *
 * Saving a resume against one job's "Resume/CV" field only helps on that
 * field. This is the upload-once store: attach it in the popup, and every
 * file field on every supported site falls back to it.
 */
const KEY = 'defaultDocuments'

export type DefaultDocuments = {
  resume?: LocalStorageFile
  coverLetter?: LocalStorageFile
}

export type DocumentKind = keyof DefaultDocuments

const documentKinds: DocumentKind[] = ['resume', 'coverLetter']

export const parseDefaultDocuments = (value: unknown): DefaultDocuments => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid default documents')
  }

  const documents: DefaultDocuments = {}
  for (const kind of documentKinds) {
    const file = (value as Record<string, unknown>)[kind]
    if (file === undefined) continue
    if (!file || typeof file !== 'object' || Array.isArray(file)) {
      throw new Error('Invalid default document')
    }
    const { name, size, type, body, lastModified } = file as Record<string, unknown>
    if (
      typeof name !== 'string' || !name ||
      !Number.isSafeInteger(size) || (size as number) < 0 ||
      typeof type !== 'string' ||
      typeof body !== 'string' || !body.startsWith('data:') ||
      typeof lastModified !== 'number' || !Number.isFinite(lastModified)
    ) {
      throw new Error('Invalid default document')
    }
    documents[kind] = { name, size: size as number, type, body, lastModified }
  }
  return documents
}

export const getDefaultDocuments = async (): Promise<DefaultDocuments> => {
  try {
    const stored = await chrome.storage.local.get(KEY)
    return stored[KEY] || {}
  } catch {
    return {}
  }
}

export const setDefaultDocument = async (
  kind: DocumentKind,
  file: LocalStorageFile | null
): Promise<void> => {
  const docs = await getDefaultDocuments()
  if (file) {
    docs[kind] = file
  } else {
    delete docs[kind]
  }
  await chrome.storage.local.set({ [KEY]: docs })
}

export const importDefaultDocuments = async (
  imported: DefaultDocuments,
  mode: 'merge' | 'replace'
): Promise<number> => {
  const documents = mode === 'replace'
    ? imported
    : { ...await getDefaultDocuments(), ...imported }
  await chrome.storage.local.set({ [KEY]: documents })
  return Object.keys(imported).length
}

/**
 * Which document a field should fall back to, guessed from its label.
 * Anything that isn't clearly a cover letter is treated as a resume, since
 * that is what the overwhelming majority of file fields want.
 */
export const documentKindFor = (fieldName: string): DocumentKind => {
  return /cover\s*letter|lettre/i.test(fieldName || '') ? 'coverLetter' : 'resume'
}
