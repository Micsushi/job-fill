import React, { useState } from 'react'
import { Box, Button, Checkbox, FormControlLabel, TextField, Typography } from '@mui/material'
import { Answer } from '../types'

type Options = Pick<Answer, 'matchRule' | 'matchPhrase' | 'keywords' | 'keywordsMode' | 'nonExactMatch' | 'confirmWithEnter' | 'questionCountry'>

export const AnswerOptions = ({ value, onSave }: { value: Options & { fieldName?: string; path?: Answer['path'] }; onSave: (options: Options) => Promise<void> }) => {
  const [draft, setDraft] = useState<Options>(value)
  const [keywords, setKeywords] = useState((value.keywords || []).join(', '))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const fieldName = value.fieldName || value.path?.fieldName || ''
  const save = async () => {
    if (draft.matchRule === 'starts_with' && !draft.matchPhrase?.trim()) { setError('Enter a starting phrase.'); return }
    const words = keywords.split(/[,;]/).map(word => word.trim()).filter(Boolean)
    if (draft.matchRule === 'keywords' && !words.length) { setError('Enter at least one keyword.'); return }
    setBusy(true); setError(''); setSaved(false)
    try { await onSave({ ...draft, keywords: words }); setSaved(true) }
    catch { setError('Settings were not saved. Your edits are kept; try again.') }
    finally { setBusy(false) }
  }
  return <Box component="details" sx={{ mt: 1, fontSize: 13 }}>
    <Box component="summary" sx={{ cursor: 'pointer', py: 0.5 }}>Matching and confirmation</Box>
    <Box onChange={() => setSaved(false)} sx={{ display: 'grid', gap: 1, pt: 1 }}>
      <TextField select SelectProps={{ native: true }} size="small" label="Match questions by" value={draft.matchRule || 'legacy'} onChange={event => setDraft({ ...draft, matchRule: event.target.value === 'legacy' ? undefined : event.target.value as Options['matchRule'], nonExactMatch: false })}>
        <option value="legacy">Similar questions</option><option value="exact">Exact label</option><option value="starts_with">Starting phrase</option><option value="keywords">Keywords</option>
      </TextField>
      {draft.matchRule === 'starts_with' && <TextField size="small" label="Starting phrase" value={draft.matchPhrase || ''} onChange={event => setDraft({ ...draft, matchPhrase: event.target.value })} />}
      {draft.matchRule === 'keywords' && <><TextField size="small" label="Keywords, separated by commas" value={keywords} onChange={event => setKeywords(event.target.value)} /><TextField select SelectProps={{ native: true }} size="small" label="Required keywords" value={draft.keywordsMode || 'all'} onChange={event => setDraft({ ...draft, keywordsMode: event.target.value as Options['keywordsMode'] })}><option value="all">All keywords</option><option value="any">Any keyword</option></TextField></>}
      {(draft.questionCountry || (/\b(work|visa|sponsor)/i.test(fieldName) && /\b(entitled|authori[sz]ed|eligible|permission|right|sponsor)/i.test(fieldName))) &&
        <TextField size="small" label="Country (optional)" value={draft.questionCountry || ''} onChange={event => setDraft({ ...draft, questionCountry: event.target.value })} helperText="For generic country questions, enter a country. Reuse then requires the new question to name it." />}
      <FormControlLabel control={<Checkbox size="small" checked={Boolean(draft.confirmWithEnter)} onChange={event => setDraft({ ...draft, confirmWithEnter: event.target.checked })} />} label="Press Enter after filling" />
      <Typography variant="caption">Rules still apply only to the saved section. Review answers before submitting.</Typography>
      {error && <Typography role="alert" color="error" variant="caption">{error}</Typography>}
      {saved && <Typography role="status" variant="caption">Settings saved.</Typography>}
      <Button size="small" disabled={busy} onClick={save}>{busy ? 'Saving settings...' : 'Save matching settings'}</Button>
    </Box>
  </Box>
}
