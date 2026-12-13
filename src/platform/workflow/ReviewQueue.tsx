import { useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, CircleAlert, Search, SlidersHorizontal, X } from 'lucide-react'
import { comparePriority, parseFieldEdit, proposalPriority, queueFilters, type QueueFilter } from './reviewPriorities'
import './reviewQueue.css'
import type {
  AcceleratorApplyResult,
  AcceleratorProposal,
  AcceleratorProposalField,
  AcceleratorRun,
} from '../types'

const formatFieldValue = (value: unknown) => {
  if (value === null || value === undefined || value === '') return 'Unknown'
  if (typeof value === 'object') return JSON.stringify(value, null, 2)
  return String(value)
}

const sourceLabel = (proposal: AcceleratorProposal) => {
  const fieldSource = proposal.fields?.find((field) => field.sourceArtifactId || field.sourceValidationId)
  if (fieldSource?.sourceArtifactId) return 'Registered source'
  if (fieldSource?.sourceValidationId) return 'Linked evidence'
  if (proposal.sourceSnapshotHash) return 'Saved snapshot'
  return 'Unregistered source'
}

const normaliseFields = (proposal: AcceleratorProposal): AcceleratorProposalField[] => {
  if (proposal.fields?.length) return proposal.fields
  if (proposal.provenance?.length) {
    return proposal.provenance.map((field) => ({
      ...field,
      proposedValue: proposal.proposedChanges[field.fieldPath],
      currentValue: undefined,
      decision: 'pending',
    }))
  }
  return Object.entries(proposal.proposedChanges).map(([fieldPath, proposedValue]) => ({
    fieldPath,
    proposedValue,
    decision: 'pending',
    confidence: 'unverified',
    sourceQuote: 'No source excerpt supplied by the proposal contract.',
  }))
}

export function ReviewQueue({
  proposals,
  runs = [],
  total,
  offset,
  limit,
  working,
  results,
  onPage,
  onFieldReview,
  onReview,
  onApply,
}: {
  proposals: AcceleratorProposal[]
  runs?: AcceleratorRun[]
  total: number
  offset: number
  limit: number
  working: string | null
  results: AcceleratorApplyResult[]
  onPage: (offset: number, showAll?: boolean) => void
  onFieldReview: (
    proposal: AcceleratorProposal,
    decisions: Array<{ fieldPath: string; decision: 'accepted' | 'rejected' | 'edited'; proposedValue?: unknown }>,
  ) => void
  onReview: (items: AcceleratorProposal[], action: 'accepted' | 'rejected', applyQuotes?: boolean) => void
  onApply: (items: AcceleratorProposal[]) => void
}) {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editedValues, setEditedValues] = useState<Record<string, string>>({})
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [filter, setFilter] = useState<QueueFilter>('open')
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const priorities = useMemo(() => new Map(proposals.map(item => [item.id, proposalPriority(item)])), [proposals])
  const filtered = useMemo(() => {
    const clean = query.trim().toLowerCase()
    return proposals.filter(proposal => priorities.get(proposal.id)?.flags[filter]).filter((proposal) =>
      !clean ||
      [
        proposal.runId,
        proposal.title,
        proposal.summary,
        proposal.kind,
        proposal.groupKey,
        proposal.targetId,
        sourceLabel(proposal),
        ...normaliseFields(proposal).map((field) => `${field.fieldPath} ${field.sourceQuote} ${formatFieldValue(field.proposedValue)}`),
      ].some((value) => value?.toLowerCase().includes(clean)),
    ).sort((a, b) => comparePriority(priorities.get(a.id)!, priorities.get(b.id)!))
  }, [filter, proposals, query, priorities])
  const groups = useMemo(() => {
    const byKey = new Map<string, AcceleratorProposal[]>()
    for (const proposal of filtered) {
      const key = [
        proposal.runId,
        priorities.get(proposal.id)?.rank,
        proposal.groupKey ?? proposal.runId,
        sourceLabel(proposal),
        proposal.targetId ?? 'assessment',
      ].join('::')
      byKey.set(key, [...(byKey.get(key) ?? []), proposal])
    }
    return [...byKey.entries()].map(([key, items]) => ({ key, items }))
  }, [filtered, priorities])
  const canReview = (proposal: AcceleratorProposal) => proposal.reviewStatus !== 'superseded' &&
    (proposal.allowedActions?.review.length ?? 1) > 0 && !['applied', 'skipped'].includes(proposal.applicationStatus)
  const selectionId = (proposal: AcceleratorProposal) => proposal.id + ':' + proposal.version
  const selection = filtered.filter(canReview)
  const selectedItems = selection.filter(item => selected.has(selectionId(item)))
  const allReady = selectedItems.every(item => priorities.get(item.id)?.flags.accepted)
  const allExact = selectedItems.every(item => item.reviewStatus === 'pending' && priorities.get(item.id)?.flags.verified)
  const clearSelection = () => setSelected(new Set())
  const dirty = (item: AcceleratorProposal) => Object.keys(editedValues).some(key => key.startsWith(selectionId(item) + ':'))
  const blocked = Boolean(working) || selectedItems.some(dirty)
  const move = (direction: number) => {
    const visible = groups.flatMap(group => group.items)
    if (!visible.length) return
    const current = visible.findIndex(item => item.id === expanded)
    const next = visible[current < 0 ? (direction === 1 ? 0 : visible.length - 1) : (current + visible.length + direction) % visible.length]
    setExpanded(next.id)
    requestAnimationFrame(() => {
      const button = buttons.current.get(next.id)
      button?.focus({ preventScroll: true })
      button?.scrollIntoView({ block: 'center' })
    })
  }
  const runById = new Map(runs.map((run) => [run.id, run]))

  return (
    <section className="production-data-sheet workflow-review-queue" aria-label="Proposal review" onKeyDown={event => {
      if (!event.altKey || !['ArrowDown', 'ArrowUp'].includes(event.key)) return
      event.preventDefault()
      move(event.key === 'ArrowDown' ? 1 : -1)
    }}>
      <header>
        <div>
          <SlidersHorizontal size={16} />
          <strong>Review accelerator proposals</strong>
        </div>
        <small>{total} proposal{total === 1 ? '' : 's'} · {filtered.length} in current page/search</small>
      </header>
      <div className="review-priority-filters" aria-label="Filter proposals">
        {(Object.keys(queueFilters) as QueueFilter[]).map(key => <button key={key} type="button" aria-pressed={filter === key}
          onClick={() => { setFilter(key); clearSelection() }}>
          {queueFilters[key]} <strong>{[...priorities.values()].filter(item => item.flags[key]).length}</strong>
        </button>)}
      </div>
      <p className="production-sheet-note">Conflicts come first, then financial changes ranked by relative size. Counts can overlap. Exact quotes still need evidence confirmation. Use Alt + ↑ or ↓ to step through the visible list.</p>
      {fieldError && <p className="workbench-error" role="alert">{fieldError}</p>}
      <div className="workflow-review-toolbar">
        <label>
          <Search size={14} />
          <input
            value={query}
            aria-label="Search proposals"
            onChange={(event) => { setQuery(event.target.value); clearSelection() }}
            placeholder="Search by run, source, opportunity, field or quote"
          />
        </label>
        <div>
          <button
            type="button"
            className="secondary-button"
            disabled={offset === 0 || Boolean(working)}
            onClick={() => { clearSelection(); onPage(Math.max(0, offset - limit)) }}
          >
            Previous page
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={offset + limit >= total || Boolean(working)}
            onClick={() => { clearSelection(); onPage(offset + limit) }}
          >
            Next page
          </button>
          <button type="button" className="text-button" disabled={!filtered.length} onClick={() => move(-1)}>Previous item</button>
          <button type="button" className="text-button" disabled={!filtered.length} onClick={() => move(1)}>Next item</button>
          <button type="button" className="text-button" disabled={!selection.length || Boolean(working)}
            onClick={() => selectedItems.length === selection.length ? clearSelection() : setSelected(new Set(selection.map(selectionId)))}>
            {selection.length && selectedItems.length === selection.length ? 'Clear selection' : 'Select visible'}
          </button>
        </div>
      </div>
      {selectedItems.length > 0 && (
        <div className="workflow-review-bulk">
          <strong>{selectedItems.length} visible item{selectedItems.length === 1 ? '' : 's'} selected</strong>
          <span>
            {!allReady && <button type="button" className="secondary-button" disabled={blocked} onClick={() => onReview(selectedItems, 'accepted')}>Accept selected</button>}
            <button type="button" className="secondary-button" disabled={blocked} onClick={() => onReview(selectedItems, 'rejected')}>Reject selected</button>
            {allExact && <button type="button" className="primary-button" disabled={blocked} onClick={() => onReview(selectedItems, 'accepted', true)}>Accept and add as unconfirmed evidence</button>}
            {allReady && <button type="button" className="primary-button" disabled={blocked} onClick={() => onApply(selectedItems)}>Apply reviewed</button>}
            {selectedItems.some(dirty) && <small>Save or discard edits before continuing.</small>}
          </span>
        </div>
      )}
      {results.length > 0 && (
        <div className="workflow-apply-results" role="status">
          {results.map((result) => (
            <span key={`${result.itemId}:${result.outcome}`}>
              <strong>{result.outcome.replaceAll('_', ' ')}</strong>
              <small>{proposals.find(item => item.id === result.itemId)?.title ?? result.itemId} {result.message ?? result.code ?? ''}</small>
            </span>
          ))}
        </div>
      )}
      {groups.length ? groups.map(({ key, items }) => {
        const first = items[0]
        const run = first ? runById.get(first.runId) : undefined
        return (
          <article key={key} className="workflow-review-group">
            <div className="workflow-review-group-heading">
              <span>
                <strong>{first?.kind.replaceAll('_', ' ') ?? 'Proposal group'}</strong>
                <small>{sourceLabel(first)} · {run?.kind.replaceAll('_', ' ') ?? 'Proposal run'} · {items.length} item{items.length === 1 ? '' : 's'}</small>
              </span>
              <span className="workflow-group-strategy">{first?.applicationStrategy ?? 'single'}</span>
            </div>
            {items.map((proposal) => {
              const fields = normaliseFields(proposal)
              const isExpanded = expanded === proposal.id
              const priority = priorities.get(proposal.id)!
              const canApply = priority.flags.accepted
              const busy = Boolean(working) || !canReview(proposal)
              const hasEdits = dirty(proposal)
              const requiresTarget = proposal.allowedActions?.requiresTargetExpectedVersion
              return (
                <div key={proposal.id} className="workflow-review-item">
                  <label className="workflow-review-select">
                    <input
                      type="checkbox"
                      aria-label={`Select ${proposal.title}`}
                      disabled={busy}
                      checked={selected.has(selectionId(proposal))}
                      onChange={(event) => {
                        setSelected((current) => {
                          const next = new Set(current)
                          if (event.target.checked) next.add(selectionId(proposal))
                          else next.delete(selectionId(proposal))
                          return next
                        })
                      }}
                    />
                  </label>
                  <div className="workflow-review-summary">
                    <button type="button" ref={button => { if (button) buttons.current.set(proposal.id, button); else buttons.current.delete(proposal.id) }}
                      aria-expanded={isExpanded} onClick={() => setExpanded(isExpanded ? null : proposal.id)}>
                      <strong>{proposal.title}</strong>
                      <small>{proposal.summary || proposal.rationale || 'Review every field before applying.'}</small>
                    </button>
                    <div className="workflow-review-stamps">
                      <span>{proposal.reviewStatus}</span>
                      <span>{proposal.applicationStatus.replaceAll('_', ' ')}</span>
                      {priority.flags.financial && <span>Financial {priority.changeLabel}</span>}
                      {priority.flags.unsupported && <span>Check sources</span>}
                      {priority.flags.verified && <span>Exact quote</span>}
                      {hasEdits && <span>Unsaved field edit</span>}
                      <span>v{proposal.version}</span>
                      {requiresTarget && <span>target version required</span>}
                    </div>
                    {priority.flags.verified && <blockquote>{String(proposal.proposedChanges.response)}</blockquote>}
                    {priority.flags.conflict && (
                      <div className="workflow-review-conflicts">
                        <CircleAlert size={14} />
                        <span>{[...priority.conflicts, priority.failed ? 'Application failed' : '', priority.blocked ? 'Open dependency' : ''].filter(Boolean).join(' · ')}</span>
                      </div>
                    )}
                    {isExpanded && (
                      <div className="workflow-field-ledger">
                        <div className="workflow-field-row workflow-field-head">
                          <span>Field</span>
                          <span>Current</span>
                          <span>Proposed / effective</span>
                          <span>Source and confidence</span>
                          <span>Review</span>
                        </div>
                        {fields.map((field) => {
                          const editKey = `${selectionId(proposal)}:${field.fieldPath}`
                          const editing = Object.hasOwn(editedValues, editKey)
                          const editValue = editedValues[editKey] ?? formatFieldValue(field.effectiveValue ?? field.proposedValue)
                          const readOnly = busy || !field.id || (hasEdits && !editing)
                          return (
                            <div key={field.fieldPath} className="workflow-field-row">
                              <strong>{field.fieldPath}<small>{('reviewDecision' in field && String(field.reviewDecision)) || field.decision}</small></strong>
                              <code>{formatFieldValue(field.currentValue)}</code>
                              <textarea
                                value={editValue}
                                aria-label={`Edit ${field.fieldPath}`}
                                readOnly={readOnly}
                                onChange={(event) => setEditedValues((current) => ({ ...current, [editKey]: event.target.value }))}
                                rows={2}
                              />
                              <span>
                                <small>{field.sourceQuote || 'No quote supplied'}</small>
                                <em>{field.confidence}</em>
                              </span>
                              <span className="workflow-field-actions">
                                <button type="button" className="text-button" disabled={readOnly || editing} onClick={() => onFieldReview(proposal, [{ fieldPath: field.fieldPath, decision: 'accepted' }])}><Check size={13} /> Accept</button>
                                {editing && <>
                                  <button type="button" className="text-button" disabled={readOnly} onClick={() => {
                                    try {
                                      const proposedValue = parseFieldEdit(field, editValue)
                                      setFieldError(null)
                                      onFieldReview(proposal, [{ fieldPath: field.fieldPath, decision: 'edited', proposedValue }])
                                    } catch {
                                      setFieldError(`Check the format of ${field.fieldPath}. Keep numbers, lists and objects in their original format.`)
                                    }
                                  }}>Save edit</button>
                                  <button type="button" className="text-button" disabled={busy} onClick={() => {
                                    setFieldError(null)
                                    setEditedValues(current => { const next = { ...current }; delete next[editKey]; return next })
                                  }}>Discard edit</button>
                                </>}
                                <button type="button" className="text-button" disabled={readOnly || editing} onClick={() => onFieldReview(proposal, [{ fieldPath: field.fieldPath, decision: 'rejected' }])}><X size={13} /> Reject</button>
                              </span>
                            </div>
                          )
                        })}
                        <details><summary>All proposed changes</summary><pre>{JSON.stringify(proposal.proposedChanges, null, 2)}</pre></details>
                        {!!proposal.dependencies?.length && (
                          <div className="workflow-dependency-note">
                            Dependencies: {proposal.dependencies.map((dependency) => `${dependency.dependencyType} ${dependency.satisfied ? 'satisfied' : 'open'}`).join(', ')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="workflow-review-actions">
                    <button type="button" className="text-button" disabled={busy || hasEdits} onClick={() => onReview([proposal], 'rejected')}>Reject</button>
                    <button type="button" className="secondary-button" disabled={busy || hasEdits || canApply} onClick={() => onReview([proposal], 'accepted')}>Accept</button>
                    <button type="button" className="primary-button" disabled={busy || hasEdits || !canApply} onClick={() => onApply([proposal])}>
                      Apply <ArrowRight size={14} />
                    </button>
                  </div>
                </div>
              )
            })}
          </article>
        )
      }) : (
        <div className="production-stage-empty">
          <h2>No proposals in this queue</h2>
          <p>Generate a launch, evidence, portfolio or delivery accelerator, then review every field here before anything is applied.</p>
        </div>
      )}
    </section>
  )
}
