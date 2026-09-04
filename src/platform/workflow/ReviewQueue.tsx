import { useMemo, useState } from 'react'
import { ArrowRight, Check, CircleAlert, Search, SlidersHorizontal, X } from 'lucide-react'
import type {
  AcceleratorApplyResult,
  AcceleratorProposal,
  AcceleratorProposalField,
  AcceleratorRun,
} from '../types'

const formatFieldValue = (value: unknown) => {
  if (value === null || value === undefined || value === '') return 'Unknown'
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'object') return JSON.stringify(value, null, 2)
  return String(value)
}

const sourceLabel = (proposal: AcceleratorProposal) => {
  const fieldSource = proposal.fields?.find((field) => field.sourceArtifactId || field.sourceValidationId)
  if (fieldSource?.sourceArtifactId) return `Source ${fieldSource.sourceArtifactId.slice(0, 8)}`
  if (fieldSource?.sourceValidationId) return `Evidence ${fieldSource.sourceValidationId.slice(0, 8)}`
  if (proposal.sourceSnapshotHash) return `Snapshot ${proposal.sourceSnapshotHash.slice(0, 8)}`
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
  onReview: (items: AcceleratorProposal[], action: 'accepted' | 'rejected') => void
  onApply: (items: AcceleratorProposal[]) => void
}) {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editedValues, setEditedValues] = useState<Record<string, string>>({})
  const filtered = useMemo(() => {
    const clean = query.trim().toLowerCase()
    if (!clean) return proposals
    return proposals.filter((proposal) =>
      [
        proposal.title,
        proposal.summary,
        proposal.kind,
        proposal.groupKey,
        proposal.targetId,
        sourceLabel(proposal),
        ...normaliseFields(proposal).map((field) => `${field.fieldPath} ${field.sourceQuote} ${formatFieldValue(field.proposedValue)}`),
      ].some((value) => value?.toLowerCase().includes(clean)),
    )
  }, [proposals, query])
  const groups = useMemo(() => {
    const byKey = new Map<string, AcceleratorProposal[]>()
    for (const proposal of filtered) {
      const key = [
        proposal.groupKey ?? proposal.runId,
        sourceLabel(proposal),
        proposal.targetId ?? 'assessment',
      ].join('::')
      byKey.set(key, [...(byKey.get(key) ?? []), proposal])
    }
    return [...byKey.entries()].map(([key, items]) => ({ key, items }))
  }, [filtered])
  const selectedItems = proposals.filter((proposal) => selected.has(proposal.id))
  const runById = new Map(runs.map((run) => [run.id, run]))

  return (
    <section className="production-data-sheet workflow-review-queue">
      <header>
        <div>
          <SlidersHorizontal size={16} />
          <strong>Complete proposal review queue</strong>
        </div>
        <small>{total} proposal{total === 1 ? '' : 's'} · {filtered.length} in current page/search</small>
      </header>
      <div className="workflow-review-toolbar">
        <label>
          <Search size={14} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by run, source, opportunity, field or quote"
          />
        </label>
        <div>
          <button
            type="button"
            className="secondary-button"
            disabled={offset === 0 || Boolean(working)}
            onClick={() => onPage(Math.max(0, offset - limit))}
          >
            Previous
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={offset + limit >= total || Boolean(working)}
            onClick={() => onPage(offset + limit)}
          >
            Next
          </button>
          <button
            type="button"
            className="text-button"
            disabled={total <= proposals.length || Boolean(working)}
            onClick={() => onPage(0, true)}
          >
            Show all
          </button>
        </div>
      </div>
      {selectedItems.length > 0 && (
        <div className="workflow-review-bulk">
          <strong>{selectedItems.length} reviewed item{selectedItems.length === 1 ? '' : 's'} selected</strong>
          <span>
            <button type="button" className="secondary-button" disabled={Boolean(working)} onClick={() => onReview(selectedItems, 'accepted')}>Accept selected</button>
            <button type="button" className="secondary-button" disabled={Boolean(working)} onClick={() => onReview(selectedItems, 'rejected')}>Reject selected</button>
            <button type="button" className="primary-button" disabled={Boolean(working)} onClick={() => onApply(selectedItems)}>Apply reviewed</button>
          </span>
        </div>
      )}
      {results.length > 0 && (
        <div className="workflow-apply-results" role="status">
          {results.slice(0, 6).map((result) => (
            <span key={`${result.proposalId}:${result.outcome}`}>
              <strong>{result.outcome.replaceAll('_', ' ')}</strong>
              <small>{result.message ?? result.code ?? result.proposalId}</small>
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
                <strong>{first?.groupKey ?? first?.kind.replaceAll('_', ' ') ?? 'Proposal group'}</strong>
                <small>{sourceLabel(first)} · {run?.kind.replaceAll('_', ' ') ?? first?.runId.slice(0, 8)} · {items.length} item{items.length === 1 ? '' : 's'}</small>
              </span>
              <span className="workflow-group-strategy">{first?.applicationStrategy ?? 'single'}</span>
            </div>
            {items.map((proposal) => {
              const fields = normaliseFields(proposal)
              const isExpanded = expanded === proposal.id
              const canApply = proposal.allowedActions?.apply ?? proposal.reviewStatus === 'accepted'
              const requiresTarget = proposal.allowedActions?.requiresTargetExpectedVersion
              return (
                <div key={proposal.id} className="workflow-review-item">
                  <label className="workflow-review-select">
                    <input
                      type="checkbox"
                      checked={selected.has(proposal.id)}
                      onChange={(event) => {
                        setSelected((current) => {
                          const next = new Set(current)
                          if (event.target.checked) next.add(proposal.id)
                          else next.delete(proposal.id)
                          return next
                        })
                      }}
                    />
                  </label>
                  <div className="workflow-review-summary">
                    <button type="button" onClick={() => setExpanded(isExpanded ? null : proposal.id)}>
                      <strong>{proposal.title}</strong>
                      <small>{proposal.summary || proposal.rationale || 'Review every field before applying.'}</small>
                    </button>
                    <div className="workflow-review-stamps">
                      <span>{proposal.reviewStatus}</span>
                      <span>{proposal.applicationStatus}</span>
                      <span>v{proposal.version}</span>
                      {requiresTarget && <span>target version required</span>}
                    </div>
                    {!!proposal.conflicts.length && (
                      <div className="workflow-review-conflicts">
                        <CircleAlert size={14} />
                        <span>{proposal.conflicts.map((conflict) => conflict.reason ?? conflict.fieldPath ?? 'Conflict').join('; ')}</span>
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
                          const editKey = `${proposal.id}:${field.fieldPath}`
                          const editValue = editedValues[editKey] ?? formatFieldValue(field.effectiveValue ?? field.proposedValue)
                          return (
                            <div key={field.fieldPath} className="workflow-field-row">
                              <strong>{field.fieldPath}</strong>
                              <code>{formatFieldValue(field.currentValue)}</code>
                              <textarea
                                value={editValue}
                                onChange={(event) => setEditedValues((current) => ({ ...current, [editKey]: event.target.value }))}
                                rows={2}
                              />
                              <span>
                                <small>{field.sourceQuote || 'No quote supplied'}</small>
                                <em>{field.confidence}</em>
                              </span>
                              <span className="workflow-field-actions">
                                <button type="button" className="text-button" disabled={Boolean(working)} onClick={() => onFieldReview(proposal, [{ fieldPath: field.fieldPath, decision: 'accepted' }])}><Check size={13} /> Accept</button>
                                <button type="button" className="text-button" disabled={Boolean(working)} onClick={() => onFieldReview(proposal, [{ fieldPath: field.fieldPath, decision: 'edited', proposedValue: editValue }])}>Save edit</button>
                                <button type="button" className="text-button" disabled={Boolean(working)} onClick={() => onFieldReview(proposal, [{ fieldPath: field.fieldPath, decision: 'rejected' }])}><X size={13} /> Reject</button>
                              </span>
                            </div>
                          )
                        })}
                        {!!proposal.dependencies?.length && (
                          <div className="workflow-dependency-note">
                            Dependencies: {proposal.dependencies.map((dependency) => `${dependency.dependencyType} ${dependency.satisfied ? 'satisfied' : 'open'}`).join(', ')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="workflow-review-actions">
                    <button type="button" className="text-button" disabled={Boolean(working)} onClick={() => onReview([proposal], 'rejected')}>Reject</button>
                    <button type="button" className="secondary-button" disabled={Boolean(working)} onClick={() => onReview([proposal], 'accepted')}>Accept</button>
                    <button type="button" className="primary-button" disabled={Boolean(working) || !canApply} onClick={() => onApply([proposal])}>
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
