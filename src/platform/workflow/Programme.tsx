import { useState } from 'react'
import { linkedEvidenceReference } from '../../../server/lib/evidence-trail'
import { useAuth } from '../../auth/authContext'
import { useRecoverableDraft } from '../../hooks/useRecoverableDraft'
import {
  day, validObservationDate,
  measureComparison,
  pilotMilestones,
  programmeTimeline,
  type Measure,
  type ProgrammeInitiative,
  type ProgrammePilot,
} from '../../../server/lib/programme'
import { DraftStatus } from './DraftStatus'
import './programme.css'

export type { Measure, ProgrammeInitiative, ProgrammePilot } from '../../../server/lib/programme'
type Save = (pilotId: string, expectedVersion: number, measuredOutcomes: Measure[]) => Promise<void>
type Props = {
  initiatives: ProgrammeInitiative[]
  pilots?: ProgrammePilot[]
  sources?: {id:string;title:string}[]
  evidence?: {id?:string|null}[]
  ownerNames?: Record<string, string>
  onSave?: Save
}
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const dateLabel = (days: number | null) => (days == null ? 'Unknown' : dateFormat.format(days * 86_400_000))
const date = (value?: string | null) => dateLabel(day(value))
const duration = (item: ProgrammeInitiative | ProgrammePilot) => {
  const start = day(item.startDate)
  const end = day(item.targetDate)
  return start != null && end != null && start <= end ? ' · ' + (end - start + 1) + ' calendar days' : ''
}
const owner = (item: ProgrammeInitiative | ProgrammePilot, names: Record<string, string>) =>
  item.ownerName ||
  (item.ownerUserId && names[item.ownerUserId]) ||
  (item.ownerUserId || ('ownerAssigned' in item && item.ownerAssigned) ? 'Owner assigned' : 'Unassigned')

function Timeline({ initiatives, ownerNames = {} }: Pick<Props, 'initiatives' | 'ownerNames'>) {
  const [selected, select] = useState('')
  const { rows, first, last } = programmeTimeline(initiatives)
  const focus = rows.find((row) => row.item.id === selected)
  const related = new Set([...(focus?.item.dependencyIds ?? []), ...(focus?.dependents ?? [])])
  const hasDate = first !== null && last !== null
  return (
    <div className="programme-timeline">
      <div className="programme-heading">
        <h3>Delivery timeline</h3>
        {hasDate && (
          <span>
            {dateLabel(first)} – {dateLabel(last)}
          </span>
        )}
      </div>
      {!rows.length ? (
        <p>No initiatives recorded.</p>
      ) : (
        <>
          <p>
            Select an initiative to highlight its dependencies. The diamond marks its target date. Overlapping
            assignments need a capacity check.
          </p>
          {hasDate && (
            <div className="programme-row programme-axis" aria-hidden="true">
              <span>Initiative and accountable owner</span>
              <div>
                {(first === last ? [0.5] : [0, 0.5, 1]).map((position) => (
                  <span key={position}>{dateLabel(Math.round(first + (last - first) * position))}</span>
                ))}
              </div>
            </div>
          )}
          {rows.map((row) => {
            const { item, start, end, gaps, overlaps, dependencies } = row
            const focused = focus?.item.id === item.id
            const linked = related.has(item.id)
            return (
              <section
                key={item.id}
                className={'programme-item' + (focused ? ' is-focused' : linked ? ' is-linked' : '')}
              >
                <button
                  type="button"
                  className="programme-row"
                  aria-pressed={focused}
                  onClick={() => select(focused ? '' : item.id)}
                >
                  <span>
                    <strong>
                      {item.sequence ? item.sequence + '. ' : ''}
                      {item.title}
                    </strong>
                    <small>
                      {owner(item, ownerNames)} · {item.status.replaceAll('_', ' ')}
                      {item.status === 'draft' ? ' · proposed' : ''}
                    </small>
                    {linked && (
                      <small className="programme-interactive">
                        {focus?.dependents.includes(item.id)
                          ? 'Depends on selection'
                          : 'Required by selection'}
                      </small>
                    )}
                  </span>
                  <span>
                    {hasDate && (start != null || end != null) && (
                      <span className="programme-track" aria-hidden="true">
                        {start != null && end != null && (
                          <i
                            className={'programme-band state-' + item.status}
                            style={{ left: start + '%', width: end - start + '%' }}
                          />
                        )}
                        {start != null && <i className="programme-start" style={{ left: start + '%' }} />}
                        {end != null && <i className="programme-diamond" style={{ left: end + '%' }} />}
                      </span>
                    )}
                    <small>
                      {date(item.startDate)} – {date(item.targetDate)}
                      {duration(item)}
                      {item.period ? ' · ' + item.period : ''}
                    </small>
                  </span>
                </button>
                {dependencies.length > 0 && <p>Depends on {dependencies.join(' · ')}</p>}
                {gaps.length > 0 && <p className="programme-warning">{gaps.join(' · ')}</p>}
                {overlaps.length > 0 && (
                  <p className="programme-warning">Owner also scheduled on {overlaps.join(' · ')}</p>
                )}
                {focused && (
                  <div className="programme-interactive" aria-live="polite">
                    <p>Success measures · {item.successMeasures?.join(' · ') || 'Not recorded'}</p>
                    <p>Risks · {item.risks?.join(' · ') || 'Not recorded'}</p>
                  </div>
                )}
              </section>
            )
          })}
        </>
      )}
    </div>
  )
}

function Metric({ measure, evidence, sources }: { measure: Measure } & Pick<Props, 'evidence' | 'sources'>) {
  const reference = linkedEvidenceReference(evidence ?? [], measure.evidenceValidationId)
  const source = sources?.find(item => item.id === measure.sourceArtifactId)
  const { fields, achieved, zero } = measureComparison(measure)
  const direction = { lower: 'Lower is better', higher: 'Higher is better', exact: 'Exact target' }
  return (
    <div className="programme-metric">
      <div className="programme-heading">
        <strong>
          {measure.measure} · {measure.unit || 'Unit unknown'}
        </strong>
        <small>
          {measure.direction && direction[measure.direction] + ' · '}
          {achieved === null
            ? 'Comparison pending'
            : achieved
              ? 'Recorded result meets target'
              : 'Recorded result misses target'}
        </small>
      </div>
      {fields.map(({ label, date: when, raw, position }) => (
        <div key={label} className="programme-measure">
          <strong>{label}</strong>
          <span className="programme-scale" aria-hidden="true">
            {position != null && (
              <>
                <i style={{ left: Math.min(zero, position) + '%', width: Math.abs(position - zero) + '%' }} />
                <b style={{ left: zero + '%' }} />
              </>
            )}
          </span>
          <span>
            {raw?.trim() || 'Unknown'}
            <small>{date(when)}</small>
          </span>
        </div>
      ))}
      {measure.observed && !measure.observedOn && <small>Measurement date missing</small>}
      {(measure.sourceArtifactId || measure.evidenceValidationId) && (
        <small>
          Evidence references ·{' '}
          {reference ? <a href={'#evidence-' + reference}>{reference}</a> : source?.title || 'Review linked source'}
        </small>
      )}
    </div>
  )
}

const fresh = (): Measure => ({ measure: '', unit: '', baseline: '', target: '', observed: '' })

function MetricEditor({ pilot, save, sources }: { pilot: ProgrammePilot; save: Save; sources: Props["sources"] }) {
  const { session } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const draft = useRecoverableDraft(
    'latitude-metrics:' + session.user.id + ':' + pilot.id,
    { outcomes: pilot.measuredOutcomes ?? [] },
    pilot.version,
  )
  const measures = draft.value.outcomes
  const change = (outcomes: Measure[]) => {
    draft.setValue({ outcomes })
    setSaved(false)
    setError('')
  }
  const submit = async () => {
    if (busy || draft.conflict) return
    if (
      measures.some(
        (m) =>
          !m.measure.trim() ||
          !m.unit?.trim() ||
          !(m.observed?.trim() || m.target?.trim() || m.baseline?.trim()),
      )
    ) {
      setError('Include a name, unit and at least one result, baseline or target for every measure.')
      return
    }
    if (measures.some((m) => m.observed?.trim() && !validObservationDate(m))) {
      setError('Use an actual measurement date from the baseline through today.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await save(pilot.id, pilot.version, measures)
      draft.markSaved({ outcomes: measures })
      setSaved(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save these measures.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="programme-interactive programme-editor">
      <summary>Record or edit measurements{draft.dirty ? ' · Unsaved changes' : ''}</summary>
      <fieldset disabled={busy}>
        {draft.conflict ? (
          <div role="alert">
            <p>
              The pilot changed elsewhere. Your unsaved measurements are still below. Compare them with the
              current results before discarding this draft.
            </p>
            <button type="button" className="secondary-button" onClick={draft.discard}>
              Use latest saved measures
            </button>
          </div>
        ) : (
          <DraftStatus {...draft} />
        )}
        {measures.map((m, index) => {
          const update = (patch: Partial<Measure>) =>
            change(measures.map((old, i) => (index === i ? { ...old, ...patch } : old)))
          return (
            <fieldset key={index}>
              <legend>Measure {index + 1}</legend>
              <div className="programme-inputs">
                <label>
                  Measure name
                  <input
                    maxLength={240}
                    value={m.measure}
                    onChange={(e) => update({ measure: e.target.value })}
                  />
                </label>
                <label>
                  Unit
                  <input
                    maxLength={40}
                    value={m.unit ?? ''}
                    placeholder="minutes, GBP or %"
                    onChange={(e) => update({ unit: e.target.value })}
                  />
                </label>
                <label>
                  Desired result
                  <select
                    value={m.direction ?? ''}
                    onChange={(e) =>
                      update({ direction: (e.target.value || undefined) as Measure['direction'] })
                    }
                  >
                    <option value="">To agree</option>
                    <option value="higher">At least target</option>
                    <option value="lower">At most target</option>
                    <option value="exact">Exact target</option>
                  </select>
                </label>
              </div>
              <div className="programme-inputs">
                {(
                  [
                    ['Baseline', 'baseline', 'baselineOn'],
                    ['Target', 'target', 'targetOn'],
                    ['Actual', 'observed', 'observedOn'],
                  ] as const
                ).map(([label, field, when]) => (
                  <div key={field}>
                    <label>
                      {label}
                      <input
                        maxLength={500}
                        value={m[field] ?? ''}
                        placeholder="Unknown"
                        onChange={(e) => update({ [field]: e.target.value })}
                      />
                    </label>
                    <label>
                      {label} date
                      <input
                        type="date"
                        max={when === 'observedOn' ? new Date().toISOString().slice(0,10) : undefined}
                        min={when === 'observedOn' ? m.baselineOn ?? undefined : undefined}
                        value={m[when]?.slice(0, 10) ?? ''}
                        onChange={(e) => update({ [when]: e.target.value || null })}
                      />
                    </label>
                  </div>
                ))}
              </div>
              <label>Result evidence
                <select value={m.sourceArtifactId ?? ''} onChange={event=>update({sourceArtifactId:event.target.value || null})}>
                  <option value="">Unlinked · result stays unconfirmed</option>
                  {sources?.map(source=><option key={source.id} value={source.id}>{source.title}</option>)}
                </select>
              </label>
              {index >= (pilot.measuredOutcomes?.length ?? 0) && (
                <button
                  className="text-button"
                  type="button"
                  onClick={() => change(measures.filter((_, i) => i !== index))}
                >
                  Remove new measure
                </button>
              )}
            </fieldset>
          )
        })}
        <div className="programme-actions">
          <button
            className="secondary-button"
            type="button"
            disabled={measures.length >= 100}
            onClick={() => change([...measures, fresh()])}
          >
            Add measure
          </button>
          <button
            className="primary-button"
            type="button"
            disabled={draft.conflict || !draft.dirty}
            onClick={submit}
          >
            {busy ? 'Saving…' : 'Save measurements'}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status">Measurements saved for review.</p>}
      </fieldset>
    </details>
  )
}

export function Programme({ initiatives, pilots, ownerNames = {}, onSave, sources, evidence }: Props) {
  return (
    <section className="latitude-programme">
      <Timeline initiatives={initiatives} ownerNames={ownerNames} />
      <div className="programme-heading">
        <h3>Pilot outcomes</h3>
        <small>Recorded observations require review</small>
      </div>
      {pilots === undefined ? (
        <p>Pilot data unavailable.</p>
      ) : !pilots.length ? (
        <p>No pilots recorded.</p>
      ) : (
        pilots.map((pilot) => {
          const initiative = initiatives.find((row) => row.id === pilot.roadmapInitiativeId)
          const planned = [
            ...new Set([...(pilot.successMeasures ?? []), ...(pilot.measurementTargets ?? [])]),
          ]
          const proposal = pilotMilestones(pilot)
          return (
            <article key={pilot.id} className="programme-pilot">
              <h4>{pilot.title}</h4>
              <p>
                {owner(pilot, ownerNames)} · {pilot.status.replaceAll('_', ' ')}
                {pilot.status === 'draft' ? ' · proposed' : ''}
              </p>
              <p>
                {date(pilot.startDate)} – {date(pilot.targetDate)}
                {duration(pilot)}
              </p>
              {initiative && <p>Initiative · {initiative.title}</p>}
              {proposal && (
                <div>
                  <strong>
                    Proposed milestones{proposal.changed ? ' · Original dates need review' : ''}
                  </strong>
                  <ol className="programme-milestones">
                    {proposal.milestones.map((entry, i) => (
                      <li key={i}>
                        <small>{date(entry.date)}</small>
                        {entry.label}
                      </li>
                    ))}
                  </ol>
                  {proposal.training && <p>{proposal.training}</p>}
                </div>
              )}
              {!!planned.length && <p>Planned measures · {planned.join(' · ')}</p>}
              {pilot.measuredOutcomes?.length ? (
                pilot.measuredOutcomes.map((measure, i) => <Metric key={i} measure={measure} sources={sources} evidence={evidence} />)
              ) : (
                <p>No comparable results recorded.</p>
              )}
              {onSave && pilot.status !== 'cancelled' && <MetricEditor sources={sources} pilot={pilot} save={onSave} />}
            </article>
          )
        })
      )}
    </section>
  )
}
