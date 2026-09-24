import elasticlunr from 'elasticlunr'
import { NewAnswer, SavedAnswer } from './DataStoreTypes'
import { Answer, FieldPath } from '@src/shared/utils/types'
import {
  saveToPermanentDb,
  loadFromPermanentDb,
} from '@src/shared/utils/storage/PermanentDb'

const matchingMetadata = (raw: any): Partial<NewAnswer> => ({
  ...(typeof raw.confirmWithEnter === 'boolean' ? { confirmWithEnter: raw.confirmWithEnter } : {}),
  ...(typeof raw.nonExactMatch === 'boolean' ? { nonExactMatch: raw.nonExactMatch } : {}),
  ...(['exact', 'starts_with', 'keywords'].includes(raw.matchRule) ? { matchRule: raw.matchRule } : {}),
  ...(typeof raw.matchPhrase === 'string' ? { matchPhrase: raw.matchPhrase } : {}),
  ...(Array.isArray(raw.keywords) ? { keywords: raw.keywords.filter((value: any) => typeof value === 'string') } : {}),
  ...(['all', 'any'].includes(raw.keywordsMode) ? { keywordsMode: raw.keywordsMode } : {}),
  ...(typeof raw.questionCountry === 'string' ? { questionCountry: raw.questionCountry.trim() } : {}),
})

export const convert106To1010 = (
  answer106: Answer
): NewAnswer | SavedAnswer => {
  // `page` is the job posting title. Keeping it would make every answer
  // posting-specific: the same value saved on a second job would be stored
  // again instead of matching, and the store would grow without bound.
  const { page, ...path } = answer106.path || ({} as any)
  const answer1010: any = { answer: answer106.answer, ...path, ...matchingMetadata(answer106) }
  if (answer106.confirmWithEnter !== undefined) {
    answer1010.confirmWithEnter = answer106.confirmWithEnter
  }
  const { matchType, id } = answer106
  if (id !== undefined) {
    ;(answer1010 as SavedAnswer).id = id
  }
  if (matchType !== undefined) {
    ;(answer1010 as SavedAnswer).matchType = matchType
  }
  return answer1010
}

export const convert1010To106 = (
  answer1010: NewAnswer | SavedAnswer
): Answer => {
  const { section, fieldType, fieldName, answer, id, matchType, confirmWithEnter, builtIn } =
    answer1010 as SavedAnswer
  return {
    answer,
    id,
    matchType,
    confirmWithEnter,
    builtIn,
    ...matchingMetadata(answer1010),
    path: { section, fieldName, fieldType },
  }
}

/**
 * Bump when a new one-off repair is added, so it runs once for existing users.
 */
const MAINTENANCE_VERSION = 3

/**
 * How many actions can be taken back. Entries hold only the records an action
 * touched, not a copy of the whole store, so a long history stays cheap --
 * except for file answers, which are base64 and are kept in memory only.
 */
const MAX_HISTORY = 20
const MAX_PERSISTED_ENTRY_BYTES = 100_000

export type HistoryEntry = {
  label: string
  /** Records as they were. Restored on undo. */
  before: SavedAnswer[]
  /** Records as they are now. Restored on redo. */
  after: SavedAnswer[]
}

const tsIndex = () => {
  const index = elasticlunr<{ fieldName: string; id: number }>()
    .addField('fieldName')
    .addField('id')
  return index
}

export const normalizeFieldName = (name: string): string => {
  if (!name) return ''
  return name
    .toLowerCase()
    .replace(/[\*✱]/g, '')
    .replace(/\s*\((required|optional)\)\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Words that carry no identifying signal in a form label. Dropped before
 * comparing, so a long question is judged on its distinctive words rather
 * than on the grammar around them.
 */
const STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'for', 'to', 'in', 'on', 'at', 'as', 'by', 'is',
  'are', 'was', 'do', 'does', 'did', 'you', 'your', 'we', 'us', 'our', 'will',
  'would', 'can', 'may', 'if', 'or', 'and', 'be', 'been', 'it', 'this', 'that',
  'with', 'which', 'where', 'who', 'whom', 'what', 'when', 'have', 'has',
  'any', 'all', 'please', 'select', 'choose', 'enter', 'provide', 'now',
  'not', 'my', 'me', 'i', 'am', 'from', 'about', 'there', 'their',
])

const fieldTokens = (value: string): Set<string> => {
  const tokens = normalizeFieldName(value)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token && !STOPWORDS.has(token))
  return new Set(tokens)
}

/**
 * Fraction of distinctive words the two names share, measured against the
 * longer of the two.
 *
 * Measuring against the longer name is the point. "Country" appears inside
 * "Do you now, or will you in the future, require sponsorship for an
 * employment visa in the country where the position is located?", and a
 * one-sided containment check would call that a match -- which is how a
 * country dropdown ended up being offered a yes/no sponsorship answer.
 */
const tokenSymmetry = (a: Set<string>, b: Set<string>): number => {
  if (!a.size || !b.size) return 0
  let shared = 0
  a.forEach((token) => {
    if (b.has(token)) shared++
  })
  return shared / Math.max(a.size, b.size)
}

/**
 * Two names must be substantially the same set of words, not merely
 * overlapping. 0.5 keeps "Email" / "Email Address" and "Phone" /
 * "Phone Number" while rejecting a short label against a long question.
 */
const MIN_TOKEN_SYMMETRY = 0.5

const countryIn = (label: string): string => {
  const match = label.match(/\b(?:canada|united states|usa|united kingdom|australia)\b/i) ||
    label.replace(/\./g, '').match(/\b(?:US|UK)\b/)
  // Keep an unlisted named country distinct too; never turn two unfamiliar
  // destinations into the same generic question.
  const named = match || label.match(/\b(?:in|within)\s+(?!the\b|a\b|an\b|this\b|any\b|your\b|which\b|country\b|countries\b)([a-z]+)\b/i)
  if (!named) return ''
  const name = (named[1] || named[0]).toLowerCase().replace(/\./g, '')
  return name === 'us' || name === 'usa' ? 'united states' : name === 'uk' ? 'united kingdom' : name
}

const screeningTopic = (label: string): string => {
  const text = normalizeFieldName(label)
  if (/\b(not|never|no|without|unable|unwilling|restriction|prohibited|barred|ineligible|unauthorized)\b/.test(text)) return ''
  if (/\b(sponsor(?:ship|ed)?|visa)\b/.test(text)) {
    return /\b(sponsor(?:ship|ed)?)\b/.test(text) && /\b(need|require|seeking|request|employer)\b/.test(text) ? 'sponsorship' : ''
  }
  if (/\bwork\b/.test(text) && /\b(entitled|authori[sz](?:ed|ation)|eligible|permission|right|allowed|lawfully)\b/.test(text)) return 'work-authorization'
  if (/\b(relocat\w*|move)\b/.test(text) && /\b(willing|open|able|comfortable|prepared)\b/.test(text)) return 'relocation'
  if (/\bbackground\b/.test(text) && /\b(check|screen\w*|verification)\b/.test(text) &&
      /\b(willing|consent|agree|undergo|complete|through)\b/.test(text)) return 'background-check'
  if (/\bhybrid\b/.test(text) && /\b(willing|open|able|comfortable|prepared)\b/.test(text)) return 'hybrid-work'
  return ''
}

const universalScreeningAnswer = (label: string): 'Yes' | 'No' | null => {
  const text = normalizeFieldName(label)
  if (screeningTopic(text) === 'work-authorization') return 'Yes'
  if (/\b(?:at least\s+18|18\s+years?\s+(?:of\s+age\s+)?(?:or\s+)?(?:older|above)|18\s+or\s+(?:older|above))\b/.test(text)) return 'Yes'
  if (/\b(?:under|younger\s+than)\s+18\b/.test(text)) return 'No'
  if (/\b(?:current\s+(?:or|\/)\s+former|current|former)\s+(?:employee|worker)\s+(?:of|at|for|with)\b/.test(text) ||
      /\b(?:ever|previously)\s+(?:been\s+)?(?:employed|worked)\s+(?:by|for|at|with)\b/.test(text)) return 'No'
  if (/\b(?:immediate\s+)?family\s+member\b.*\b(?:employee|employed|work(?:s|ed)?|partner|director|officer|owner)\b/.test(text)) return 'No'
  if (/\b(?:were|are|have)\s+you\s+(?:been\s+)?referred\b/.test(text) ||
      /\bdid\s+(?:a|an|any|current)\s+employee\b.*\brefer\s+you\b/.test(text) ||
      /\bwere\s+you\s+an?\s+employee\s+referral\b/.test(text)) return 'No'
  return null
}

const BUILT_IN_FIELD_TYPES = new Set(['SimpleDropdown', 'LeverDropdown', 'LeverRadioGroup', 'BooleanRadio'])

const builtInAnswer = ({ fieldName, section, fieldType }: FieldPath): SavedAnswer | null => {
  if (!BUILT_IN_FIELD_TYPES.has(fieldType)) return null
  const answer = universalScreeningAnswer(fieldName)
  if (!answer) return null
  return {
    id: Number.MIN_SAFE_INTEGER,
    fieldName,
    section,
    fieldType,
    answer: fieldType === 'SimpleDropdown' ? [answer] : answer,
    matchType: 'Built-in default',
    builtIn: true,
  }
}

const sameScreeningQuestion = (query: string, candidate: string, country = ''): boolean | null => {
  const topic = screeningTopic(query)
  const savedTopic = screeningTopic(candidate)
  if (!topic && !savedTopic) return null
  if (!topic || topic !== savedTopic) return false
  if (topic === 'relocation') {
    // A move to a named destination is a different commitment.
    if (/\b(?:relocat\w*|move)\s+to\s+\w/.test(query.toLowerCase()) ||
        /\b(?:relocat\w*|move)\s+to\s+\w/.test(candidate.toLowerCase())) return false
    return true
  }
  if (topic === 'background-check') return true
  if (topic === 'hybrid-work') {
    const days = (label: string) => label.match(/\b\d+(?:\s*[-–]\s*\d+)?\s+days?\b/i)?.[0].replace(/\s+/g, '') || ''
    return days(query) === days(candidate)
  }
  const queryCountry = countryIn(query)
  const savedCountry = countryIn(candidate) || (country ? countryIn(`in ${country}`) : '')
  return Boolean(queryCountry && queryCountry === savedCountry)
}

export function areFieldNamesCompatible(
  query: string,
  candidate: string
): boolean {
  const q = normalizeFieldName(query)
  const c = normalizeFieldName(candidate)

  if (!q || !c) return false
  if (q === c) return true

  const screening = sameScreeningQuestion(query, candidate)
  if (screening !== null) return screening

  const nameRole = (label: string): string => {
    if (!/\b(name|surname|forename)\b/.test(label) ||
        /\b(company|employer|school|organization|institution)\b/.test(label)) return ''
    if (/\b(preferred|chosen|nickname)\b/.test(label)) return 'preferred'
    const first = /\b(first|given|forename)\b/.test(label)
    const last = /\b(last|family|surname)\b/.test(label)
    if (/\b(full|complete)\b/.test(label) || (first && last)) return 'full'
    return first ? 'first' : last ? 'last' : 'unspecified'
  }
  const queryNameRole = nameRole(q)
  const savedNameRole = nameRole(c)
  if (queryNameRole && savedNameRole && queryNameRole !== savedNameRole) return false

  // Scope check before the topical rules below. Without it a fuzzy index hit
  // on a single shared word is enough to pair unrelated questions.
  if (tokenSymmetry(fieldTokens(q), fieldTokens(c)) < MIN_TOKEN_SYMMETRY) {
    return false
  }

  // Middle name vs first/last/full name
  const qHasMiddle = /\b(middle)\b/.test(q)
  const cHasMiddle = /\b(middle)\b/.test(c)
  if (qHasMiddle !== cHasMiddle) return false

  // Email vs non-email
  const qHasEmail = /\b(email|e-mail)\b/.test(q)
  const cHasEmail = /\b(email|e-mail)\b/.test(c)
  if (qHasEmail !== cHasEmail) return false

  // First name vs Last name
  const qHasFirst = /\b(first|given|forename)\b/.test(q)
  const cHasFirst = /\b(first|given|forename)\b/.test(c)
  const qHasLast = /\b(last|family|surname)\b/.test(q)
  const cHasLast = /\b(last|family|surname)\b/.test(c)
  if (qHasFirst && cHasLast) return false
  if (qHasLast && cHasFirst) return false

  // Address lines: line 1 vs line 2 vs line 3 / apt / suite
  const qIsLine2 =
    /\b(line\s*2|address\s*2|apt|suite|unit|bldg|building|floor)\b/.test(q)
  const cIsLine2 =
    /\b(line\s*2|address\s*2|apt|suite|unit|bldg|building|floor)\b/.test(c)
  if (qIsLine2 !== cIsLine2) return false

  const qIsLine1 =
    /\b(line\s*1|address\s*1|street\s*address)\b/.test(q) && !qIsLine2
  const cIsLine1 =
    /\b(line\s*1|address\s*1|street\s*address)\b/.test(c) && !cIsLine2
  if (qIsLine1 && cIsLine2) return false
  if (qIsLine2 && cIsLine1) return false

  // Company vs personal name
  const qHasCompany = /\b(company|employer|organization|org)\b/.test(q)
  const cHasCompany = /\b(company|employer|organization|org)\b/.test(c)
  if (qHasCompany !== cHasCompany) return false

  // School vs other
  const qHasSchool =
    /\b(school|university|college|institution|bootcamp)\b/.test(q)
  const cHasSchool =
    /\b(school|university|college|institution|bootcamp)\b/.test(c)
  if (qHasSchool !== cHasSchool) return false

  // Start vs End dates
  const qHasStart = /\b(start|from)\b/.test(q)
  const cHasStart = /\b(start|from)\b/.test(c)
  const qHasEnd = /\b(end|to|graduation)\b/.test(q)
  const cHasEnd = /\b(end|to|graduation)\b/.test(c)
  if (qHasStart && cHasEnd) return false
  if (qHasEnd && cHasStart) return false

  // Month vs Year
  const qHasMonth = /\b(month)\b/.test(q)
  const cHasMonth = /\b(month)\b/.test(c)
  const qHasYear = /\b(year)\b/.test(q)
  const cHasYear = /\b(year)\b/.test(c)
  if (qHasMonth && cHasYear) return false
  if (qHasYear && cHasMonth) return false

  return true
}

/**
 * Imported files are hand editable, so nothing about their shape is
 * guaranteed. Drop anything that can't be stored safely rather than letting
 * it into the store, where the fill logic would dereference it later.
 */
const TEXT_FIELD_TYPES = new Set(['TextInput', 'TextArea', 'LeverTextInput', 'LeverTextarea'])
export const areFieldTypesCompatible = (query: string, candidate: string): boolean =>
  query === candidate || (TEXT_FIELD_TYPES.has(query) && TEXT_FIELD_TYPES.has(candidate))

export const matchesAnswerRule = (query: string, record: SavedAnswer): boolean => {
  const text = normalizeFieldName(query)
  if (!record.matchRule && record.questionCountry) {
    const screening = sameScreeningQuestion(query, record.fieldName, record.questionCountry)
    if (screening !== null) return screening
  }
  if (record.matchRule === 'exact') return text === normalizeFieldName(record.fieldName)
  if (record.matchRule === 'starts_with') {
    const phrase = normalizeFieldName(record.matchPhrase || '')
    return Boolean(phrase && text.startsWith(phrase))
  }
  if (record.matchRule === 'keywords') {
    const keywords = (record.keywords || []).map(normalizeFieldName).filter(Boolean)
    const contains = (keyword: string) => (` ${text.replace(/[^a-z0-9\s]/g, ' ')} `).includes(` ${keyword} `)
    return keywords.length > 0 && (record.keywordsMode === 'any' ? keywords.some(contains) : keywords.every(contains))
  }
  // Legacy broad matching remains opt-in. Never infer cross-company answers.
  if (record.nonExactMatch && record.fieldName.includes('*')) {
    const parts = record.fieldName.toLowerCase().split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    return new RegExp('^' + parts.join('.*') + '$').test(text)
  }
  return areFieldNamesCompatible(query, record.fieldName)
}

export function sanitizeImportedRecord(raw: any): NewAnswer | null {
  if (!raw || typeof raw !== 'object') return null
  if (typeof raw.fieldName !== 'string' || !raw.fieldName.trim()) return null
  if (!('answer' in raw)) return null

  return {
    fieldName: raw.fieldName,
    answer: raw.answer,
    section: typeof raw.section === 'string' ? raw.section : '',
    fieldType: typeof raw.fieldType === 'string' ? raw.fieldType : 'TextInput',
    ...matchingMetadata(raw),
  } as NewAnswer
}

class ExactMatchIndex {
  store: { [key: string]: number[] }
  constructor() {
    this.store = Object.create(null)
  }
  add(key: string, id: number) {
    const rawKey = key || ''
    const normKey = normalizeFieldName(rawKey)
    for (const k of [rawKey, normKey]) {
      if (!k) continue
      const ids = this.store[k] || []
      if (!ids.includes(id)) {
        ids.push(id)
      }
      this.store[k] = ids
    }
  }

  delete(key: string, id: number) {
    const rawKey = key || ''
    const normKey = normalizeFieldName(rawKey)
    for (const k of [rawKey, normKey]) {
      if (!k) continue
      let ids = this.store[k] || []
      ids = ids.filter((i) => i !== id)
      if (ids.length === 0) {
        delete this.store[k]
      } else {
        this.store[k] = ids
      }
    }
  }

  get(key: string): number[] {
    const rawKey = key || ''
    const normKey = normalizeFieldName(rawKey)
    const rawMatches = this.store[rawKey] || []
    const normMatches = this.store[normKey] || []
    const combined = [...rawMatches]
    for (const id of normMatches) {
      if (!combined.includes(id)) {
        combined.push(id)
      }
    }
    return combined
  }
}

export class DataStore {
  store: Map<number, SavedAnswer>
  autoIncrement: number
  name: string
  loaded: boolean
  exactMatchIndex: ExactMatchIndex
  ts_index: elasticlunr.Index<{
    fieldName: string
    id: number
  }>

  listenerAttached: boolean
  /** Set while a compound action records a single entry of its own. */
  private suspendHistory = false
  private past: HistoryEntry[] = []
  private future: HistoryEntry[] = []

  constructor(name: string) {
    this.name = name
    this.store = new Map()
    this.autoIncrement = 0 // Auto-incrementing ID counter
    this.exactMatchIndex = new ExactMatchIndex()
    this.ts_index = tsIndex()
    this.loaded = false
    this.listenerAttached = false
  }
  // BUT WHAT ABOUT DATE VALUES AND ARRAY VALUES.
  findExisting(newAnswer: NewAnswer): SavedAnswer | null {
    return this.exactSearch(newAnswer.fieldName).find((savedAnswer) => {
      return Object.entries(newAnswer).every(([key, value]) => {
        return JSON.stringify(savedAnswer[key]) === JSON.stringify(value)
      })
    })
  }

  // Method to add a new item, auto-generating an ID
  add(item: NewAnswer, id: number = null): SavedAnswer {
    if (!this.loaded) {
      throw new Error('load it first')
    }
    if (id === null || id === undefined) {
      id = this.autoIncrement++
    } else {
      this.autoIncrement = Math.max(this.autoIncrement, id + 1)
    }
    const existingMatch = this.findExisting(item)
    if (existingMatch) {
      return existingMatch
    }
    const savedAnswer = { ...item, id } as SavedAnswer
    this.store.set(id, savedAnswer) // Store the item with the new ID
    this.exactMatchIndex.add(item.fieldName, id)
    this.ts_index.addDoc({ fieldName: item.fieldName, id })
    if (!this.suspendHistory) {
      this.record(`Save "${item.fieldName}"`, [], [savedAnswer])
    }
    return savedAnswer // Return the assigned ID
  }

  // Method to retrieve an item by ID
  get(id: number): SavedAnswer {
    return this.store.get(id)
  }

  // Method to remove an item by ID
  delete(id: number) {
    if (!this.loaded) {
      throw new Error('load it first')
    }
    const record = this.store.get(id)
    if (record) {
      this.exactMatchIndex.delete(record.fieldName, id)
      this.ts_index.removeDoc({ fieldName: record.fieldName, id })
      this.store.delete(id)
      if (!this.suspendHistory) {
        this.record(`Delete "${record.fieldName}"`, [record], [])
      }
      return true
    }
    return false
  }

  update(item: SavedAnswer): SavedAnswer {
    if (!this.loaded) {
      throw new Error('load it first')
    }
    const old = this.get(item.id)
    // delete() and add() each record their own entry; an edit is one action.
    const outer = this.suspendHistory
    this.suspendHistory = true
    if (old) {
      this.delete(old.id)
    }
    this.add(item, item.id)
    this.suspendHistory = outer
    if (!this.suspendHistory) {
      this.record(`Edit "${item.fieldName}"`, old ? [old] : [], [item])
    }
    return item
  }

  deleteMany(ids: number[]): void {
    const before = ids.map(id => this.get(id))
    if (before.some(record => !record)) throw new Error('Saved answers changed')
    const outer = this.suspendHistory
    this.suspendHistory = true
    try { ids.forEach(id => this.delete(id)) }
    finally { this.suspendHistory = outer }
    this.record(`Delete ${ids.length} saved answers`, before, [])
  }

  // Method to retrieve all items
  replace(ids: number[], item: NewAnswer): SavedAnswer {
    const existingIds = new Set(this.store.keys())
    const before = ids.map(id => this.get(id))
    if (before.some(record => !record)) throw new Error('Saved answers changed; refresh before replacing')
    const outer = this.suspendHistory
    this.suspendHistory = true
    let saved: SavedAnswer
    try {
      ids.forEach(id => this.delete(id))
      saved = this.add(item)
    } finally {
      this.suspendHistory = outer
    }
    this.record(`Replace answers for "${item.fieldName}"`, before, existingIds.has(saved.id) ? [] : [saved])
    return saved
  }

  getAll() {
    return Array.from(this.store.values())
  }

  // Only the service worker owns this store. Commit one complete state per operation.
  async persist(): Promise<void> {
    if (!this.loaded) throw new Error('load it first')
    const data = structuredClone({
      store: Array.from(this.store.entries()),
      autoIncrement: this.autoIncrement,
    })
    const trim = (entries: HistoryEntry[]) =>
      entries.filter(e => JSON.stringify(e).length <= MAX_PERSISTED_ENTRY_BYTES)
    const primary = { [this.name]: data }
    try {
      await chrome.storage.local.set({
        ...primary,
        [`${this.name}_backup`]: { ...data, updatedAt: new Date().toISOString(), recordCount: data.store.length },
        [`${this.name}_history`]: structuredClone({ past: trim(this.past), future: trim(this.future) }),
      })
    } catch (error) {
      // A large backup/history mirror must not make the answer itself unsaveable.
      // Keep the last good mirror for recovery and commit the primary snapshot.
      console.warn('Job Fill: secondary storage snapshot failed; saving answers only', error)
      await chrome.storage.local.set(primary)
    }
    try {
      await saveToPermanentDb(data.store.map(([, record]) => record), data.autoIncrement)
    } catch (error) {
      // IndexedDB is a recovery mirror, not the write acknowledged to the user.
      console.warn('Job Fill: permanent answer mirror failed', error)
    }
  }

  // Load the store and current ID from chrome.storage.local with automatic recovery
  async load() {
    const backupKey = `${this.name}_backup`
    const result = await chrome.storage.local.get([this.name, backupKey])
    let storeData = result[this.name]

    // Recover only when the key is absent or unreadable. An empty store is a
    // legitimate state -- the user deleted their last answer -- and restoring
    // over it would silently undo the deletion.
    const isMissing =
      !storeData || typeof storeData !== 'object' || !Array.isArray(storeData.store)
    if (isMissing) {
      if (
        result[backupKey] &&
        result[backupKey].store &&
        result[backupKey].store.length > 0
      ) {
        console.info('Auto-recovering DataStore from secondary backup...')
        storeData = result[backupKey]
        await chrome.storage.local.set({ [this.name]: storeData })
      } else {
        // Try IndexedDB permanent storage
        const idbData = await loadFromPermanentDb().catch(() => null)
        if (idbData && idbData.records && idbData.records.length > 0) {
          console.info('Auto-recovering DataStore from IndexedDB permanent store...')
          const entries: [number, SavedAnswer][] = idbData.records.map(
            (r: SavedAnswer) => [r.id, r]
          )
          storeData = { store: entries, autoIncrement: idbData.autoIncrement }
          await chrome.storage.local.set({ [this.name]: storeData })
        }
      }
    }

    this.store = new Map()
    this.exactMatchIndex = new ExactMatchIndex()
    this.ts_index = tsIndex()

    if (storeData && storeData.store) {
      const { store, autoIncrement } = storeData
      const entries: [number, SavedAnswer][] = store.map((entry: any) => Array.isArray(entry) ? entry : [entry.id, entry])
      if (entries.some(([id, record]) => !Number.isSafeInteger(id) || id < 0 || !sanitizeImportedRecord(record))) throw new Error('Invalid stored answers')
      this.store = new Map(entries)
      this.autoIncrement = Math.max(autoIncrement || 0, ...entries.map(([id]) => Number(id) + 1))
      entries.forEach(([id, { fieldName }]: [number, SavedAnswer]) => {
        this.exactMatchIndex.add(fieldName, id)
        this.ts_index.addDoc({ fieldName, id })
      })
    }
    this.loaded = true

    await this.loadHistory()
    await this.runMaintenanceIfNeeded()
  }

  /**
   * Repairs that must happen once per store, not once per click.
   *
   * Older versions keyed answers on the job posting title, so stores built by
   * them carry duplicates. Running this on load means a user only has to
   * reload to get a clean store, rather than knowing to press a button.
   */
  private async runMaintenanceIfNeeded(): Promise<void> {
    const key = `${this.name}_maintenanceVersion`
    try {
      const stored = await chrome.storage.local.get(key)
      if ((stored[key] || 0) >= MAINTENANCE_VERSION) return

      const { duplicatesRemoved, recordsRepaired } = await this.cleanUp()
      await chrome.storage.local.set({ [key]: MAINTENANCE_VERSION })

      if (duplicatesRemoved || recordsRepaired) {
        console.info(
          `Job Fill: tidied saved answers (${duplicatesRemoved} duplicate(s) removed, ${recordsRepaired} repaired).`
        )
      }
    } catch (err) {
      // Never block loading over a tidy-up.
      console.warn('Job Fill: maintenance skipped', err)
    }
  }

  exportDb() {
    return {
      version: 1,
      format: 'job_app_filler_db',
      exportedAt: new Date().toISOString(),
      totalRecords: this.store.size,
      autoIncrement: this.autoIncrement,
      records: this.getAll(),
      raw: {
        store: Array.from(this.store.entries()),
        autoIncrement: this.autoIncrement,
      },
    }
  }

  async importDb(
    importedData: any,
    mode: 'merge' | 'replace' = 'merge'
  ): Promise<{ added: number; updated: number; total: number }> {
    if (!this.loaded) {
      await this.load()
    }

    let recordsToImport: SavedAnswer[] = []
    let maxId = this.autoIncrement

    if (Array.isArray(importedData?.records)) {
      recordsToImport = importedData.records
      if (typeof importedData.autoIncrement === 'number') {
        maxId = Math.max(maxId, importedData.autoIncrement)
      }
    } else if (importedData?.answers1010?.store) {
      if (!Array.isArray(importedData.answers1010.store)) throw new Error('Invalid database format')
      recordsToImport = importedData.answers1010.store.map(
        (entry: any) => Array.isArray(entry) ? entry[1] : entry
      )
      maxId = Math.max(maxId, importedData.answers1010.autoIncrement || 0)
    } else if (importedData?.store) {
      if (!Array.isArray(importedData.store)) throw new Error('Invalid database format')
      recordsToImport = importedData.store.map((entry: any) => Array.isArray(entry) ? entry[1] : entry)
      maxId = Math.max(maxId, importedData.autoIncrement || 0)
    } else {
      throw new Error('Invalid database format')
    }

    if (recordsToImport.some(record => !sanitizeImportedRecord(record)) || !Number.isSafeInteger(maxId) || maxId < 0) {
      throw new Error('Invalid database records')
    }

    const importBefore = this.getAll().map((r) => structuredClone(r))
    if (mode === 'replace') {
      this.store.clear()
      this.exactMatchIndex = new ExactMatchIndex()
      this.ts_index = tsIndex()
      this.autoIncrement = 0
    }

    let added = 0
    let updated = 0
    const outerSuspend = this.suspendHistory
    this.suspendHistory = true

    for (const raw of recordsToImport) {
      const record = sanitizeImportedRecord(raw)
      if (!record) continue
      const existing = this.findExisting(record)
      if (existing) {
        this.update({ ...record, id: existing.id })
        updated++
      } else {
        this.add(record)
        added++
      }
    }

    if (mode === 'replace') {
      this.autoIncrement = Math.max(this.autoIncrement, maxId)
    }

    this.suspendHistory = outerSuspend
    if (!this.suspendHistory) {
      this.record(
        `Import ${added + updated} answer(s)`,
        importBefore,
        this.getAll().map((r) => structuredClone(r))
      )
    }

    await this.persist()
    return { added, updated, total: this.store.size }
  }



  /**
   * Repair records left behind by older versions.
   *
   * Answers used to be keyed on `page`, the job posting title, so saving the
   * same answer on a second posting stored a second copy rather than matching
   * the first. That is why a field can show the same value listed twice.
   *
   * Removes exact duplicates (same normalised question, section, type and
   * value) keeping the earliest, and strips the stale `page` key so what
   * remains matches across postings.
   */
  async cleanUp(): Promise<{
    duplicatesRemoved: number
    recordsRepaired: number
    total: number
  }> {
    // Undoable: cleanUp records one history entry for everything it removes.
    if (!this.loaded) {
      await this.load()
    }

    const before = this.getAll().map(record => structuredClone(record))
    const seen = new Set<string>()
    const duplicates: number[] = []
    let recordsRepaired = 0

    // An answer with no value fills nothing, and competes with real answers
    // for the same question. It is dead weight, not a preference.
    const isBlank = (value: any) =>
      value === null ||
      value === undefined ||
      (typeof value === 'string' && !value.trim()) ||
      (Array.isArray(value) && value.filter((v) => String(v ?? '').trim()).length === 0)

    for (const record of this.getAll()) {
      const loose = record as any
      if (loose.fieldType === 'text') {
        loose.fieldType = 'TextInput'
        if (loose.section === 'personal') loose.section = ''
        recordsRepaired++
      }
      if ('page' in loose) {
        delete loose.page
        recordsRepaired++
      }

      if (!loose.section && loose.fieldType === 'SimpleDropdown' && normalizeFieldName(loose.fieldName) === 'country' &&
          (Array.isArray(loose.answer) ? loose.answer : [loose.answer]).some(value => /\+\d{1,4}\b/.test(String(value)))) {
        loose.section = 'phone country'
        recordsRepaired++
      }

      const key = [
        normalizeFieldName(loose.fieldName || ''),
        loose.section || '',
        loose.fieldType || '',
        JSON.stringify(loose.answer ?? null),
        JSON.stringify(matchingMetadata(loose)),
      ].join(String.fromCharCode(0))

      if (isBlank(loose.answer) || seen.has(key)) {
        duplicates.push(loose.id)
      } else {
        seen.add(key)
      }
    }

    // Remove directly rather than through delete(), which persists each time.
    const removed: SavedAnswer[] = []
    duplicates.forEach((id) => {
      const record = this.store.get(id)
      if (!record) return
      removed.push(structuredClone(record))
      this.exactMatchIndex.delete(record.fieldName, id)
      this.ts_index.removeDoc({ fieldName: record.fieldName, id })
      this.store.delete(id)
    })

    const changed = before.filter(record => JSON.stringify(record) !== JSON.stringify(this.get(record.id)))
    if (changed.length && !this.suspendHistory) {
      this.record(`Tidy up ${changed.length} answer(s)`, changed, changed.map(record => this.get(record.id)).filter(Boolean))
    }

    await this.persist()
    return {
      duplicatesRemoved: duplicates.length,
      recordsRepaired,
      total: this.store.size,
    }
  }


  // ---------------------------------------------------------------- history

  /**
   * Record an action so it can be taken back.
   *
   * Stores the affected records either side of the change rather than a
   * snapshot of everything, so undo stays cheap on a large store.
   */
  private record(label: string, before: SavedAnswer[], after: SavedAnswer[]) {
    this.past.push({
      label,
      before: structuredClone(before),
      after: structuredClone(after),
    })
    if (this.past.length > MAX_HISTORY) this.past.shift()
    // A new action invalidates anything that was undone.
    this.future = []
  }

  private putRecord(record: SavedAnswer) {
    this.store.set(record.id, record)
    this.exactMatchIndex.add(record.fieldName, record.id)
    this.ts_index.addDoc({ fieldName: record.fieldName, id: record.id })
    this.autoIncrement = Math.max(this.autoIncrement, record.id + 1)
  }

  private dropRecord(id: number) {
    const record = this.store.get(id)
    if (!record) return
    this.exactMatchIndex.delete(record.fieldName, id)
    this.ts_index.removeDoc({ fieldName: record.fieldName, id })
    this.store.delete(id)
  }

  /** Remove what the action produced, put back what it replaced. */
  private applyRecords(remove: SavedAnswer[], restore: SavedAnswer[]) {
    const restored = new Set(restore.map((r) => r.id))
    remove.forEach((r) => {
      if (!restored.has(r.id)) this.dropRecord(r.id)
    })
    restore.forEach((r) => this.putRecord(structuredClone(r)))
  }

  canUndo(): boolean {
    return this.past.length > 0
  }

  /** What undo would take back, for labelling the control. */
  nextUndoLabel(): string | null {
    return this.past.length ? this.past[this.past.length - 1].label : null
  }

  nextRedoLabel(): string | null {
    return this.future.length ? this.future[this.future.length - 1].label : null
  }

  canRedo(): boolean {
    return this.future.length > 0
  }

  /** Returns the label of what was undone, or null if there was nothing. */
  async undo(): Promise<string | null> {
    const entry = this.past.pop()
    if (!entry) return null
    this.applyRecords(entry.after, entry.before)
    this.future.push(entry)
    await this.persist()
    return entry.label
  }

  async redo(): Promise<string | null> {
    const entry = this.future.pop()
    if (!entry) return null
    this.applyRecords(entry.before, entry.after)
    this.past.push(entry)
    await this.persist()
    return entry.label
  }

  /**
   * History lives in storage so an action taken on a job page can be undone
   * from the popup, which is a separate context with its own instance.
   */
  private async loadHistory(): Promise<void> {
    try {
      const key = `${this.name}_history`
      const stored = await chrome.storage.local.get(key)
      this.past = stored[key]?.past || []
      this.future = stored[key]?.future || []
    } catch {
      this.past = []
      this.future = []
    }
  }

  exactSearch(fieldName: string): SavedAnswer[] {
    const matchingIds = this.exactMatchIndex.get(fieldName)
    return matchingIds.map((id: number) => {
      return { ...this.get(id), matchType: 'exact' }
    })
  }

  tsSearch(fieldName: string): SavedAnswer[] {
    const results = this.ts_index.search(fieldName, {})
    return results
      .filter(({ ref, score }) => {
        const item = this.get(parseInt(ref))
        if (!item || score < 0.2) return false
        return areFieldNamesCompatible(fieldName, item.fieldName)
      })
      .map(({ ref, score }) => {
        return {
          ...this.get(parseInt(ref)),
          matchType: `Similar: ${score.toFixed(2)}`,
        }
      })
  }

  pushResults(results: SavedAnswer[], matches: SavedAnswer[]) {
    const currentIds = results.map(({ id }) => id)
    matches.forEach((match) => {
      if (!currentIds.includes(match.id)) {
        results.push(match)
      }
    })
  }

  search({ fieldName, section, fieldType }: FieldPath): SavedAnswer[] {
    const limit = 10
    // Older Workday builds appended a second index to numbered headings.
    const canonicalSection = (value: string) =>
      value.replace(/^(Work Experience \d+) (\d+)$/i, (full, first, last) =>
        first.endsWith(` ${last}`) ? first : full
      )
    // get matches
    const exactMatches = this.exactSearch(fieldName)
    const tsMatches = this.tsSearch(fieldName)
    // combine matches
    const results = []
    this.pushResults(results, exactMatches)
    this.pushResults(results, Array.from(this.store.values()).filter(record =>
      (record.matchRule === 'starts_with' || record.matchRule === 'keywords' || record.nonExactMatch) && matchesAnswerRule(fieldName, record)
    ).map(record => ({ ...record, matchType: record.matchRule || 'Non-exact' })))
    this.pushResults(results, tsMatches)
    // Synonyms can share no index tokens ("right to work" / "legally entitled").
    if (screeningTopic(fieldName)) this.pushResults(results, Array.from(this.store.values()).filter(record =>
      !record.matchRule && sameScreeningQuestion(fieldName, record.fieldName, record.questionCountry) === true
    ).map(record => ({ ...record, matchType: 'Screening question' })))
    // filter matches
    const filteredResults = results.filter((answer: SavedAnswer) => {
      const booleanChoice = /^(yes|no)$/i.test(String(answer.answer ?? '')) &&
        ['LeverRadioGroup', 'BooleanRadio', 'LeverDropdown'].includes(fieldType) &&
        ['LeverRadioGroup', 'BooleanRadio', 'LeverDropdown'].includes(answer.fieldType) &&
        sameScreeningQuestion(fieldName, answer.fieldName, answer.questionCountry) === true
      return (areFieldTypesCompatible(fieldType, answer.fieldType) || booleanChoice) &&
        canonicalSection(answer.section) === canonicalSection(section) && matchesAnswerRule(fieldName, answer)
    })
    if (filteredResults.length) return filteredResults.slice(0, limit)
    const fallback = builtInAnswer({ fieldName, section, fieldType })
    return fallback ? [fallback] : []
  }
}
