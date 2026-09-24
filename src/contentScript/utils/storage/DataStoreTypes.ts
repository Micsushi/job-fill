export type MatchRule = 'exact' | 'starts_with' | 'keywords'
export type KeywordsMode = 'all' | 'any'

export type NewAnswer = {
  page?: string
  section: string
  fieldType: string
  fieldName: string
  answer: any
  /**
   * Some controls (searchable dropdowns, the phone country picker) only
   * commit a typed value once it is confirmed. Setting this makes the fill
   * press Enter afterwards.
   */
  confirmWithEnter?: boolean
  /**
   * Matches questions with similar intent across different companies
   * or wildcard patterns (e.g. "Have you previously worked at...").
   */
  nonExactMatch?: boolean
  /** Configured matching rule: exact match, starts with phrase, or keywords matching. */
  matchRule?: MatchRule
  /** Phrase to match when matchRule is 'starts_with'. */
  matchPhrase?: string
  /** Keywords or phrases to match when matchRule is 'keywords'. */
  keywords?: string[]
  /** When matchRule is 'keywords', whether 'all' keywords are required or 'any' matches. */
  keywordsMode?: KeywordsMode
  /** Limits a generic work-eligibility answer to this country. */
  questionCountry?: string
}
export type SavedAnswer = NewAnswer & {
  id: number
  matchType?: string
  /** Generated at lookup time; never persisted or editable. */
  builtIn?: boolean
}
