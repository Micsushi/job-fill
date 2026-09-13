import React, { FC, CSSProperties } from 'react'
import {
  SaveIcon,
  PostAddIcon,
  SyncAltIcon,
  DeleteIcon,
} from '@src/shared/utils/icons'
import { useAppContext } from '../AppContext'

const baseStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '24px',
  height: '22px',
  border: 'none',
  background: 'none',
  cursor: 'pointer',
  padding: '0',
}

const iconStyle: CSSProperties = {
  width: '15px',
  height: '15px',
  fill: 'currentColor',
}

export const SaveButton: FC = () => {
  const {
    saveButton: { clickHandler, replaceHandler, deleteHandler, hasExistingAnswers },
  } = useAppContext()

  // Nothing stored yet: one button, no ambiguity to resolve.
  if (!hasExistingAnswers) {
    return (
      <button
        type="button"
        onClick={() => clickHandler()}
        title="Save current value as answer."
        aria-label="Save current value as answer"
        style={{ ...baseStyle, color: '#78909c' }}
      >
        <SaveIcon style={iconStyle} />
      </button>
    )
  }

  // Already has answers:
  // - Add additional answer (+)
  // - Replace displayed answers (sync/arrows)
  // - Delete displayed answers for this question (trash bin)
  return (
    <>
      <button
        type="button"
        onClick={() => clickHandler()}
        title="Save as an additional answer (keeps the ones already saved)."
        aria-label="Save as an additional answer"
        style={{ ...baseStyle, color: '#1976d2' }}
      >
        <PostAddIcon style={iconStyle} />
      </button>
      <button
        type="button"
        onClick={() => replaceHandler()}
        title="Replace displayed saved answers with the current value."
        aria-label="Replace displayed saved answers"
        style={{ ...baseStyle, color: '#ef6c00' }}
      >
        <SyncAltIcon style={iconStyle} />
      </button>
      <button
        type="button"
        onClick={() => deleteHandler()}
        title="Delete displayed saved answers for this question."
        aria-label="Delete displayed saved answers"
        style={{ ...baseStyle, color: '#d32f2f' }}
      >
        <DeleteIcon style={iconStyle} />
      </button>
    </>
  )
}
