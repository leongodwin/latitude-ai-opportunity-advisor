import { registerOpenDraft } from '../lib/api'
import { useCallback, useEffect, useState, type SetStateAction } from 'react'

import { acknowledge, equal, type Draft } from '../lib/draftSync'

function readDraft<T>(key: string, baseline: T, revision: number): Draft<T> {
  try {
    const stored = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Draft<T> | null
    if (
      stored?.key === key &&
      typeof stored.revision === 'number' &&
      stored.value !== undefined &&
      stored.baseline !== undefined
    )
      return stored
  } catch {
    /* Start with the server record if browser storage is unavailable. */
  }
  return { key, baseline, value: baseline, revision }
}

/** Drafts stay in this browser tab and are scoped by user, organisation and record. */
export function useRecoverableDraft<T>(key: string, initialValue: T, revision = 0,
  merge?: (base: T, local: T, latest: T) => { value: T, conflicts: string[] }) {
  const [state, setState] = useState(() => readDraft(key, initialValue, revision))
  const [storageError, setStorageError] = useState(false)
  const dirty = !equal(state.value, state.baseline)
  const conflict = dirty && state.revision !== revision
  if (state.key !== key) setState(readDraft(key, initialValue, revision))
  else if (!dirty && state.revision !== revision)
    setState({ key, baseline: initialValue, value: initialValue, revision })

  else if (conflict && merge) {
    const result = merge(state.baseline, state.value, initialValue)
    if (!result.conflicts.length)
      setState({ key, baseline: initialValue, value: result.value, revision })
  }

  useEffect(() => {
    if (dirty && state.key === key) return registerOpenDraft(conflict)
  }, [key, state.key, dirty, conflict])

  useEffect(() => {
    if (state.key !== key) return
    let failed = false
    let active = true
    try {
      if (dirty) sessionStorage.setItem(key, JSON.stringify(state))
      else sessionStorage.removeItem(key)
    } catch {
      failed = true
    }
    window.queueMicrotask(() => {
      if (active) setStorageError(failed)
    })
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirty) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      active = false
      window.removeEventListener('beforeunload', warn)
    }
  }, [dirty, key, state])

  const setValue = useCallback(
    (next: SetStateAction<T>) => {
      setState((current) => {
        const active = current.key === key ? current : readDraft(key, initialValue, revision)
        return {
          ...active,
          value: typeof next === 'function' ? (next as (value: T) => T)(active.value) : next,
        }
      })
    },
    [initialValue, key, revision],
  )

  const discard = () => setState({ key, baseline: initialValue, value: initialValue, revision })
  const markSaved = (submitted: T) => {
    // The editor may already have unmounted. Also acknowledge its stored copy.
    try {
      const raw = sessionStorage.getItem(key)
      if (raw) {
        const stored = JSON.parse(raw) as Draft<T>
        const next = acknowledge(stored, state, submitted)
        if (stored !== next) {
          if (equal(next.value, submitted)) sessionStorage.removeItem(key)
          else sessionStorage.setItem(key, JSON.stringify(next))
        }
      }
    } catch {
      // The mounted editor handles storage errors in its persistence effect.
    }
    setState((current) => acknowledge(current, state, submitted))
  }
  // Rebase preserves only locally edited fields. The user explicitly reviews conflicts first.
  const changedFields =
    typeof state.value === 'object' && state.value !== null
      ? Object.keys(state.value).filter(
          (field) => !equal(state.value[field as keyof T], state.baseline[field as keyof T]),
        )
      : []
  const conflictingFields = changedFields.filter(
    (field) => !equal(initialValue[field as keyof T], state.baseline[field as keyof T]),
  )
  const rebase = () => {
    if (typeof state.value !== 'object' || state.value === null) {
      setState({ key, baseline: initialValue, value: state.value, revision })
      return
    }
    const edits = Object.fromEntries(changedFields.map((field) => [field, state.value[field as keyof T]]))
    setState({ key, baseline: initialValue, value: { ...initialValue, ...edits }, revision })
  }
  return {
    value: state.value,
    baseline: state.baseline,
    setValue,
    dirty,
    conflict,
    conflictingFields,
    storageError,
    discard,
    markSaved,
    rebase,
  }
}
