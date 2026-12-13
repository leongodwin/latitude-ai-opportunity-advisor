import { useRemoteRefresh } from '../../hooks/useWorkspaceReads'
import { useEffect, useRef, useState } from 'react'
import { apiRequest } from '../../lib/api'
import type { ProductionOpportunity, RoadmapInitiativeRecord } from '../types'
import { Programme } from './Programme'
import { selectedSolutionId } from '../../../server/lib/solution-options'
import type { ProgrammePilot, Measure } from '../../../server/lib/programme'
import type { PlannedWork } from '../../../server/lib/delivery-plan'
import './inbox.css'

type Preview = { plan: PlannedWork[]; hash: string; skipped: number }
export function ProgrammeBuilder({
  path,
  targetId,
  sources,
  opportunities,
  initiatives,
  ownerNames,
  editable,
  onChanged,
}: {
  targetId?: string
  path: string
  sources: {id:string;title:string}[]
  opportunities: ProductionOpportunity[]
  initiatives: RoadmapInitiativeRecord[]
  ownerNames: Record<string, string>
  editable: boolean
  onChanged: () => void
}) {
  const [pilots, setPilots] = useState<ProgrammePilot[]>([])
  const [retry, setRetry] = useState(0)
  const remoteChanges = useRemoteRefresh(path, 'pilots')
  const [issue, setIssue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const startField=useRef<HTMLInputElement>(null)
  const [skip, setSkip] = useState<string[]>(()=>targetId && !initiatives.some(i=>i.opportunityId===targetId&&i.status!=='cancelled')
    ? opportunities.filter(item=>item.id!==targetId).map(item=>item.id):[])
  const [start, setStart] = useState('')
  const [days, setDays] = useState(30)
  const [parallel, setParallel] = useState(2)
  const choices = opportunities.filter(
    (o) =>
      !['rejected', 'archived'].includes(o.status) && !['defer','reject'].includes(o.latestDecision ?? '') &&
      o.priorityBand !== 'do_not_pursue' &&
      selectedSolutionId(o) !== 'none' &&
      !initiatives.some((r) => r.opportunityId === o.id && r.status !== 'cancelled'),
  )
  const targeted=!!targetId && choices.some(item=>item.id===targetId)
  useEffect(()=>{
    if(!targeted || !editable) return
    startField.current?.focus({preventScroll:true})
    startField.current?.scrollIntoView({block:'center'})
  },[targeted,editable])
  const ids = choices.map((o) => o.id).filter((id) => !skip.includes(id))
  useEffect(() => {
    let current = true
    void apiRequest<{ pilots: ProgrammePilot[] }>(path + '/delivery/pilots')
      .then((result) => {
        if (current) {
          setPilots(result.pilots)
          setIssue('')
        }
      })
      .catch((e) => {
        if (current) setIssue(e.message)
      })
    return () => {
      current = false
    }
  }, [path, retry, remoteChanges])
  async function compose(save: boolean) {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const result = await apiRequest<Preview & { created?: number }>(path + '/delivery/programme', {
        method: 'POST',
        body: JSON.stringify({ start, days, parallel, ids, reviewedHash: save ? preview?.hash : undefined }),
      })
      if (!save) {
        setPreview(result)
        return
      }
      setMessage(result.created + ' draft workstreams saved with linked pilots and governance controls.')
      setPreview(null)
      setRetry((v) => v + 1)
      onChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please review again.')
      setPreview(null)
    } finally {
      setBusy(false)
    }
  }
  async function update(pilotId: string, expectedVersion: number, measuredOutcomes: Measure[]) {
    const result = await apiRequest<{ pilot: ProgrammePilot }>(path + '/delivery/pilots/' + pilotId, {
      method: 'PATCH',
      body: JSON.stringify({ expectedVersion, measuredOutcomes }),
    })
    setPilots((current) => current.map((pilot) => (pilot.id === pilotId ? result.pilot : pilot)))
    onChanged()
  }
  return (
    <>
      {editable && (
        <details className="evidence-inbox" open={targeted}>
          <summary>
            Plan delivery across cases <small>{choices.length} cases without initiatives</small>
          </summary>
          <fieldset disabled={busy} onChange={() => setPreview(null)}>
            <p>
              Start with an indicative 30 calendar days per pilot and two concurrent workstreams. Adjust these
              planning assumptions before preview. Cases sharing an owner or process are scheduled in
              sequence.
            </p>
            <div className="inbox-columns">
              <label>
                Programme start
                <input ref={startField} type="date" value={start} onChange={(e) => setStart(e.target.value)} />
              </label>
              <label>
                Days per pilot
                <input
                  type="number"
                  min={7}
                  max={365}
                  value={days || ''}
                  onChange={(e) => setDays(+e.target.value)}
                />
              </label>
              <label>
                Concurrent workstreams
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={parallel || ''}
                  onChange={(e) => setParallel(+e.target.value)}
                />
              </label>
            </div>
            {choices.map((o) => (
              <label key={o.id}>
                <input
                  type="checkbox"
                  checked={!skip.includes(o.id)}
                  onChange={(e) =>
                    setSkip(e.target.checked ? skip.filter((id) => id !== o.id) : [...skip, o.id])
                  }
                />
                {o.title} · {o.status} · {ownerNames[o.ownerUserId ?? ''] || 'Owner needed'}
              </label>
            ))}
            <button
              className="secondary-button"
              disabled={!ids.length || !start || days < 7 || days > 365 || parallel < 1 || parallel > 20}
              onClick={() => void compose(false)}
            >
              Preview schedule
            </button>
            {preview && (
              <>
                {!!preview.skipped && (
                  <p>
                    {preview.skipped} cases already have delivery records or are ineligible. Their records
                    will stay unchanged.
                  </p>
                )}
                {preview.plan.map((row) => (
                  <article key={row.opportunityId}>
                    <strong>
                      {row.sequence}. {row.title} · {row.startDate} to {row.targetDate}
                    </strong>
                    <p>{row.scope}</p>
                    <p>
                      Owner · {ownerNames[row.ownerUserId ?? ''] || 'Unassigned'} · {row.roles.join(', ')}
                    </p>
                    {row.dependencies.length > 0 && (
                      <p>
                        Follows{' '}
                        {row.dependencies
                          .map((id) => preview.plan.find((p) => p.opportunityId === id)?.title)
                          .join(', ')}{' '}
                        · {row.reason.join(', ')}
                      </p>
                    )}
                    <ol>
                      {row.milestones.map((m) => (
                        <li key={m.label}>
                          {m.date} · {m.label}
                        </li>
                      ))}
                    </ol>
                    <p>
                      {row.training} Proposed benefits review on {row.review}.
                    </p>
                    <details>
                      <summary>Review prerequisites, controls and measures</summary>
                      <p>{row.description}</p>
                      <p>Prerequisites · {row.prerequisites.join(' · ') || 'Confirm with the owner'}</p>
                      <p>Controls · {row.controls.join(' · ')}</p>
                      <p>Measures · {row.measures.join(' · ')}</p>
                    </details>
                  </article>
                ))}
                <button
                  className="primary-button"
                  disabled={!preview.plan.length}
                  onClick={() => void compose(true)}
                >
                  Save {preview.plan.length} workstreams as drafts
                </button>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            {message && <p role="status">{message}</p>}
          </fieldset>
        </details>
      )}
      {issue ? (
        <p role="alert">
          Pilot results unavailable. {issue}{' '}
          <button type="button" onClick={() => setRetry((v) => v + 1)}>
            Retry
          </button>
        </p>
      ) : (
        <Programme sources={sources}
          initiatives={initiatives}
          pilots={pilots}
          ownerNames={ownerNames}
          onSave={editable ? update : undefined}
        />
      )}
    </>
  )
}
