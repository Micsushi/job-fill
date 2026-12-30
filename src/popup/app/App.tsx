import React, { FC, useState, useEffect, useRef } from 'react'
import './popup.css'
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  Radio,
  RadioGroup,
  Snackbar,
  SnackbarCloseReason,
  Stack,
  ThemeProvider,
  Typography,
} from '@mui/material'

import { theme } from '@src/shared/utils/react'
import {
  GitHubIcon,
  OpenInNewIcon,
  StorageIcon,
  FileDownloadIcon,
  UploadFileIcon,
  AutoFixHighIcon,
  ClearIcon,
  CleaningServicesIcon,
  UndoIcon,
  RedoIcon,
} from '@src/shared/utils/icons'
import { answerStore as answers1010, storeRequest } from '@src/shared/utils/storage/storeClient'
import { DatabaseManager } from './DatabaseManager'
import {
  DefaultDocuments,
} from '@src/shared/utils/storage/defaultDocuments'
import { fileToLocalStorage } from '@src/shared/utils/file'
import {
  AUTO_FILL_MESSAGE,
  runTabAction,
  describePageResult,
} from '@src/shared/utils/pageActions'

/** One compact control style, so the action rows line up exactly. */
const buttonSx = {
  textTransform: 'none' as const,
  fontWeight: 600,
  fontSize: 12,
  px: 1,
  whiteSpace: 'nowrap' as const,
  '& .MuiButton-startIcon': { mr: 0.5 },
  '& .MuiButton-startIcon > *': { fontSize: 15 },
  '@media (max-width: 360px)': { '& .MuiButton-startIcon': { display: 'none' } },
}

const linkSx = {
  textTransform: 'none' as const,
  fontWeight: 600,
  fontSize: 12,
  color: 'text.secondary',
  minWidth: 0,
}

export const App: FC<{}> = () => {
  const [snackbarOpen, setSnackbarOpen] = useState<boolean>(false)
  const [snackbarMessage, setSnackbarMessage] = useState<string>('')
  const [recordCount, setRecordCount] = useState<number>(0)
  const [dbManagerOpen, setDbManagerOpen] = useState<boolean>(false)
  const [importDialogOpen, setImportDialogOpen] = useState<boolean>(false)
  const [pendingImportJson, setPendingImportJson] = useState<any>(null)
  const [importFileName, setImportFileName] = useState<string>('')
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge')
  const [documents, setDocuments] = useState<DefaultDocuments>({})
  const [undoLabel, setUndoLabel] = useState<string | null>(null)
  const [redoLabel, setRedoLabel] = useState<string | null>(null)
  const pageActionPending = useRef(false)
  const [pageBusy, setPageBusy] = useState(false)
  const [pageStatus, setPageStatus] = useState('Manual fill keeps existing entries. Review the form before submitting.')
  const [autoFill, setAutoFill] = useState(false)
  const [autoFillReady, setAutoFillReady] = useState(false)

  const handleAutoFillChange = async (enabled: boolean) => {
    setAutoFill(enabled)
    setAutoFillReady(false)
    try {
      await storeRequest('setAutoFill', enabled)
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      if (tab?.id !== undefined) {
        await chrome.tabs.sendMessage(tab.id, { type: AUTO_FILL_MESSAGE, enabled }).catch(() => {})
      }
    } catch {
      setAutoFill(!enabled)
      showNotify('Could not save the auto-fill setting. Try again.')
    } finally {
      setAutoFillReady(true)
    }
  }

  /**
   * Page wide fill/clear. Lives here rather than as an on-page toolbar so we
   * never paint anything over the job site itself.
   */
  const sendPageAction = async (action: 'fill' | 'clear') => {
    if (pageActionPending.current) return
    if (action === 'clear' && !window.confirm('Clear every field Job Fill manages on this page? Saved answers stay safe. Saved-answer undo cannot restore cleared page fields.')) return

    pageActionPending.current = true
    setPageBusy(true)
    setPageStatus(action === 'fill' ? 'Finding and filling empty fields...' : 'Clearing page...')
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      if (tab?.id === undefined) {
        setPageStatus('No active tab found. Open the application page and try again.')
        return
      }
      setPageStatus(describePageResult(await runTabAction(tab.id, action)))
    } catch {
      setPageStatus('Could not complete the action. Open or reload the application page and try again.')
    } finally {
      pageActionPending.current = false
      setPageBusy(false)
    }
  }

  // Ctrl+Z / Ctrl+Shift+Z. Bound in the popup only: binding them on the job
  // page would hijack normal text undo inside the form fields.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return
      if ((e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable="true"]')) return
      e.preventDefault()
      if (e.shiftKey) {
        handleRedo().catch(() => showNotify('Could not redo. Try again.'))
      } else {
        handleUndo().catch(() => showNotify('Could not undo. Try again.'))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  /**
   * One-off repair for stores built by older versions, which keyed answers on
   * the job posting title and so accumulated duplicates.
   */
  const handleCleanUp = async () => {
    const ok = window.confirm(
      'Remove duplicate and empty answers, and repair old records?\n\n' +
        'Empty answers fill nothing. Duplicates share a question, section and value. ' +
        'The earliest copy of each is kept. Export first if you want a backup.'
    )
    if (!ok) return
    try {
      const { duplicatesRemoved, recordsRepaired, total } =
        await answers1010.cleanUp()
      await refreshCount()
      if (!duplicatesRemoved && !recordsRepaired) {
        showNotify('Database is already clean.')
      } else {
        showNotify(
          `Removed ${duplicatesRemoved}, repaired ${recordsRepaired}. ${total} left. Undo is available.`
        )
      }
    } catch (e) {
      showNotify('Clean up failed.')
    }
  }

  const refreshDocuments = async () => setDocuments(await storeRequest<DefaultDocuments>('getDocuments'))

  /**
   * One resume for every file field on every site. Saving against a single
   * job's field only ever helped that field.
   */
  const handleDocumentUpload = async (
    kind: 'resume' | 'coverLetter',
    fileList: FileList | null
  ) => {
    const file = fileList?.[0]
    if (!file) return
    try {
      await storeRequest('setDocument', { kind, file: await fileToLocalStorage(file) })
      await refreshDocuments()
      showNotify(`${file.name} saved as your default.`)
    } catch {
      showNotify('Could not read or save that file. Try again.')
    }
  }

  const handleDocumentRemove = async (kind: 'resume' | 'coverLetter') => {
    await storeRequest('setDocument', { kind, file: null })
    await refreshDocuments()
    showNotify('Default document removed.')
  }

  const refreshHistory = async () => {
    const history = await answers1010.history()
    setUndoLabel(history.undo)
    setRedoLabel(history.redo)
  }

  const handleUndo = async () => {
    const label = await answers1010.undo()
    await refreshCount()
    await refreshHistory()
    showNotify(label ? `Undid: ${label}` : 'Nothing to undo.')
  }

  const handleRedo = async () => {
    const label = await answers1010.redo()
    await refreshCount()
    await refreshHistory()
    showNotify(label ? `Redid: ${label}` : 'Nothing to redo.')
  }

  const showWhatsNew = () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tabId = tabs[0]?.id
      if (tabId === undefined) return
      chrome.tabs
        .sendMessage(tabId, { type: 'SHOW_WHATS_NEW' })
        .catch(() => showNotify('Open a supported job page first.'))
    })
  }

  const refreshCount = async () => {
    try {
        setRecordCount((await answers1010.getAll()).length)
    } catch (e) {
      console.warn('Could not load record count:', e)
    }
  }

  useEffect(() => {
    refreshCount().then(refreshHistory)
    refreshDocuments()
    storeRequest<boolean>('getAutoFill')
      .then(setAutoFill)
      .catch(() => showNotify('Could not load the auto-fill setting.'))
      .finally(() => setAutoFillReady(true))
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      const listener = (changes: any, area: string) => {
        if (area === 'local' && changes.answers1010) {
          refreshCount().then(refreshHistory)
        }
      }
      chrome.storage.onChanged.addListener(listener)
      return () => chrome.storage.onChanged.removeListener(listener)
    }
  }, [])

  const handleCloseSnackbar = (
    event: React.SyntheticEvent | Event,
    reason?: SnackbarCloseReason
  ) => {
    setSnackbarOpen(false)
  }

  const showNotify = (msg: string) => {
    setSnackbarMessage(msg)
    setSnackbarOpen(true)
  }

  const handleExportDb = async () => {
    try {
      const data = await answers1010.exportDb()
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `job_fill_backup_${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      // Revoking synchronously can abort a download that hasn't started,
      // and the popup may close first.
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      showNotify(`Exported ${data.totalRecords} answers and your default documents.`)
    } catch (e) {
      showNotify('Failed to export database.')
    }
  }

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const json = JSON.parse(text)
      setPendingImportJson(json)
      setImportFileName(file.name)
      setImportDialogOpen(true)
    } catch (err) {
      showNotify('Invalid JSON backup file.')
    }
    e.target.value = ''
  }

  const handleConfirmImport = async () => {
    if (!pendingImportJson) return
    try {
      const result = await answers1010.importDb(pendingImportJson, importMode)
      await refreshCount()
      setImportDialogOpen(false)
      setPendingImportJson(null)
      showNotify(
        `Import complete! ${result.added} added, ${result.updated} updated, ${result.documentsImported} document(s) imported (total ${result.total}).`
      )
    } catch (err) {
      showNotify('Failed to import database file.')
    }
  }

  return (
    <ThemeProvider theme={theme}>
      <Box
        component="header"
        sx={{
          px: 2,
          py: 1.5,
          borderBottom: '1px solid',
          borderColor: 'divider',
        }}
      >
        <Typography
          component="h1"
          sx={{
            fontSize: 20,
            fontWeight: 700,
            letterSpacing: '-0.02em',
            color: 'primary.dark',
            lineHeight: 1,
          }}
        >
          Job Fill
        </Typography>
      </Box>

      <Box component="main" sx={{ px: 2, py: 2 }}>
        <Stack spacing={2}>
          {/* The two things this popup exists to do. */}
          <Stack
            direction="row"
            spacing={1}
            sx={{
              '& button[aria-disabled="true"], & button[aria-disabled="true"]:hover': {
                color: 'action.disabled',
                backgroundColor: 'action.disabledBackground',
                borderColor: 'transparent',
                cursor: 'not-allowed',
              },
            }}
          >
            <Button
              variant="contained"
              disableElevation
              startIcon={<AutoFixHighIcon />}
              onClick={() => sendPageAction('fill')}
              aria-disabled={pageBusy}
              sx={{ flex: 1, textTransform: 'none', fontWeight: 600 }}
            >
              Fill page
            </Button>
            <Button
              variant="outlined"
              startIcon={<ClearIcon />}
              onClick={() => sendPageAction('clear')}
              aria-disabled={pageBusy}
              sx={{ flex: 1, textTransform: 'none', fontWeight: 600 }}
            >
              Clear page
            </Button>
          </Stack>

          <FormControlLabel
            sx={{ m: 0, alignItems: 'flex-start', '& .MuiFormControlLabel-label': { fontSize: 13, lineHeight: 1.35 } }}
            control={
              <Checkbox
                size="small"
                checked={autoFill}
                disabled={!autoFillReady}
                onChange={event => handleAutoFillChange(event.target.checked)}
                sx={{ py: 0, pl: 0, pr: 1 }}
              />
            }
            label="Auto-fill all supported fields on recognized job pages, replacing existing values"
          />

          {/* Saved answers */}
          <Typography role="status" aria-live="polite" sx={{ fontSize: 12, color: 'text.secondary' }}>{pageStatus}</Typography>
          <Box>
            <Stack
              direction="row"
              alignItems="baseline"
              justifyContent="space-between"
              sx={{ mb: 1 }}
            >
              <Typography
                sx={{ fontSize: 13, fontWeight: 700, color: 'text.primary' }}
              >
                Saved answers
              </Typography>
              <Typography
                sx={{ fontSize: 13, fontWeight: 600, color: 'primary.main' }}
              >
                {recordCount}
              </Typography>
            </Stack>

            <Stack
              direction="row"
              spacing={0.75}
              sx={{ '& > *': { flex: 1, minWidth: 0 } }}
            >
              <Button
                size="small"
                variant="outlined"
                startIcon={<StorageIcon />}
                onClick={() => setDbManagerOpen(true)}
                sx={buttonSx}
              >
                Manage
              </Button>
              <Button
                size="small"
                variant="outlined"
                startIcon={<FileDownloadIcon />}
                onClick={handleExportDb}
                sx={buttonSx}
              >
                Export
              </Button>
              <Button
                size="small"
                variant="outlined"
                component="label"
                startIcon={<UploadFileIcon />}
                sx={buttonSx}
              >
                Import
                <input
                  type="file"
                  accept=".json"
                  hidden
                  onChange={handleFileSelected}
                />
              </Button>
              <Button
                size="small"
                variant="outlined"
                startIcon={<CleaningServicesIcon />}
                onClick={handleCleanUp}
                sx={buttonSx}
              >
                Tidy
              </Button>
            </Stack>
          </Box>

          {/* Documents used by any file field with no answer of its own. */}
          <Box>
            <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 1 }}>
              Default documents
            </Typography>
            <Stack spacing={0.75}>
              {(['resume', 'coverLetter'] as const).map((kind) => {
                const doc = documents[kind]
                const label = kind === 'resume' ? 'Resume' : 'Cover letter'
                return (
                  <Stack
                    key={kind}
                    direction="row"
                    spacing={0.75}
                    alignItems="center"
                  >
                    <Typography
                      sx={{
                        fontSize: 12,
                        color: doc ? 'text.primary' : 'text.secondary',
                        flex: 1,
                        minWidth: 0,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={doc ? doc.name : undefined}
                    >
                      {doc ? `${label}: ${doc.name}` : `${label}: none`}
                    </Typography>
                    <Button
                      size="small"
                      variant="outlined"
                      component="label"
                      sx={buttonSx}
                    >
                      {doc ? 'Replace' : 'Upload'}
                      <input
                        type="file"
                        hidden
                        onChange={(e) => handleDocumentUpload(kind, e.target.files)}
                      />
                    </Button>
                    {doc && (
                      <Button
                        size="small"
                        variant="text"
                        onClick={() => handleDocumentRemove(kind).catch(() => showNotify('Could not remove the document. Try again.'))}
                        sx={{ ...buttonSx, color: 'text.secondary' }}
                      >
                        Remove
                      </Button>
                    )}
                  </Stack>
                )
              })}
            </Stack>
          </Box>

          {/* History. Labelled with the action so it is clear what reverts. */}
          <Box>
            <Typography
              sx={{ fontSize: 13, fontWeight: 700, mb: 1 }}
            >
              Saved-answer history
            </Typography>
            <Stack direction="row" spacing={0.75}>
              <Button
                size="small"
                variant="outlined"
                startIcon={<UndoIcon />}
                disabled={!undoLabel}
                onClick={() => handleUndo().catch(() => showNotify('Could not undo. Try again.'))}
                sx={{ ...buttonSx, flex: 1, whiteSpace: 'normal', overflowWrap: 'anywhere' }}
              >
                {undoLabel ? `Undo ${undoLabel}` : 'Nothing to undo'}
              </Button>
              <Button
                size="small"
                variant="outlined"
                startIcon={<RedoIcon />}
                disabled={!redoLabel}
                onClick={() => handleRedo().catch(() => showNotify('Could not redo. Try again.'))}
                sx={{ ...buttonSx, flexShrink: 0 }}
              >
                Redo
              </Button>
            </Stack>
            <Typography
              sx={{ fontSize: 11, color: 'text.secondary', mt: 0.75 }}
            >
              Ctrl+Z to undo, Ctrl+Shift+Z to redo
            </Typography>
          </Box>
        </Stack>
      </Box>

      <Box
        component="footer"
        sx={{
          px: 1,
          py: 0.5,
          borderTop: '1px solid',
          borderColor: 'divider',
          display: 'flex',
          justifyContent: 'space-between',
        }}
      >
        <Button size="small" variant="text" sx={linkSx} onClick={showWhatsNew}>
          What's new
        </Button>
        <Button
          size="small"
          variant="text"
          sx={linkSx}
          href="https://youtu.be/JYMATq9siIY"
          target="_blank"
          endIcon={<OpenInNewIcon sx={{ fontSize: 14 }} />}
        >
          Tutorial
        </Button>
        <Button
          size="small"
          variant="text"
          sx={linkSx}
          href="https://github.com/Micsushi/job-fill"
          target="_blank"
          startIcon={<GitHubIcon sx={{ fontSize: 14 }} />}
        >
          GitHub
        </Button>
      </Box>

      <Box sx={{ px: 2, pb: 2 }}>

                {/* Database Records Manager Modal */}
        <DatabaseManager
          open={dbManagerOpen}
          onClose={() => setDbManagerOpen(false)}
          onNotify={showNotify}
          onDataChanged={refreshCount}
        />

        {/* Import Database Options Dialog */}
        <Dialog
          open={importDialogOpen}
          onClose={() => setImportDialogOpen(false)}
          maxWidth="xs"
          fullWidth
        >
          <DialogTitle>Import Database File</DialogTitle>
          <DialogContent>
            <Typography variant="body2" sx={{ mb: 1.5 }}>
              Selected file: <strong>{importFileName}</strong>
            </Typography>
            <FormControl component="fieldset">
              <Typography variant="subtitle2" fontWeight="bold" gutterBottom>
                Import Mode:
              </Typography>
              <RadioGroup
                value={importMode}
                onChange={(e) =>
                  setImportMode(e.target.value as 'merge' | 'replace')
                }
              >
                <FormControlLabel
                  value="merge"
                  control={<Radio size="small" />}
                  label={
                    <Box>
                      <Typography variant="body2" fontWeight="bold">
                        Merge (Recommended)
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Adds new answers and updates existing ones without losing
                        other saved data.
                      </Typography>
                    </Box>
                  }
                />
                <FormControlLabel
                  value="replace"
                  control={<Radio size="small" />}
                  label={
                    <Box>
                      <Typography
                        variant="body2"
                        fontWeight="bold"
                        color="error.main"
                      >
                        Replace Entire Database
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Overwrites all current data with the contents of this
                        file.
                      </Typography>
                    </Box>
                  }
                />
              </RadioGroup>
            </FormControl>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setImportDialogOpen(false)}>Cancel</Button>
            <Button variant="contained" onClick={handleConfirmImport}>
              Confirm Import
            </Button>
          </DialogActions>
        </Dialog>

        <Snackbar
          open={snackbarOpen}
          autoHideDuration={2500}
          onClose={handleCloseSnackbar}
          message={snackbarMessage}
        />
      </Box>
    </ThemeProvider>
  )
}
