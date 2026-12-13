interface DraftStatusProps {
  dirty: boolean
  conflict: boolean
  conflictingFields: string[]
  storageError: boolean
  discard: () => void
  rebase: () => void
}

export function DraftStatus({
  dirty,
  conflict,
  conflictingFields,
  storageError,
  discard,
  rebase,
}: DraftStatusProps) {
  if (!dirty && !storageError) return null
  return (
    <div className={conflict || storageError ? 'workbench-error' : 'production-sheet-note'} role="status">
      <span>
        {storageError
          ? 'Browser recovery storage is unavailable. Keep this page open until your changes are saved.'
          : 'Unsaved draft retained in this tab. Return here to resume after navigation or reload.'}
      </span>
      {conflict && (
        <span>
          The server record has changed. Review your draft against the latest record before saving.{' '}
          {conflictingFields.length > 0 && `Both versions edited ${conflictingFields.join(', ')}.`}
        </span>
      )}
      {conflict && (
        <button type="button" className="secondary-button" onClick={rebase}>
          Keep my edited fields on latest record
        </button>
      )}
      <button type="button" className="text-button" onClick={discard}>
        Discard local draft
      </button>
    </div>
  )
}
