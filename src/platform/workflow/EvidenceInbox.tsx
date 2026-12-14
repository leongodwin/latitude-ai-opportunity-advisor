import { useMemo, useState } from 'react'
import { FileInput } from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { INTAKE_ACCEPT, parseEvidenceFiles, splitEvidenceText, type IntakeSection } from '../../lib/intake'
import {
  collectCommonFacts,
  draftModel,
  type AssessmentDraft,
  type DraftQuote,
  type IntakeSource,
} from '../../../server/lib/assessment-draft'
import type { ProductionOpportunity, SharedAssessment } from '../types'
import type { InboxMatch } from '../../../server/lib/inbox-matches'
import { formatDisputeValue } from '../../../server/lib/financial-disputes'
import { useRecoverableDraft } from '../../hooks/useRecoverableDraft'
import { useAuth } from '../../auth/authContext'
import { DraftStatus } from './DraftStatus'
import './inbox.css'

type Source = {
  id: string
  title: string
  status: string
  version: number
  excerpt?: string
  metadata?: { capturedText?: string }
}
type Fact = {
  key: string
  value: string
  reference: string
  currency: string
  version: number
  source?: DraftQuote
}
type Register = Record<string, Fact>
type Proposal = AssessmentDraft & { match?: InboxMatch }
const labels: Record<string, string> = {
  technology: 'Technology in use',
  constraint: 'Operating constraint',
  headcount: 'Staffing',
  hourlyRate: 'Loaded hourly cost',
  adoptionRate: 'Adoption fraction (0 to 1)',
  monthsBeforeBenefits: 'Benefit delay in months',
}
const post = <T,>(path: string, body: unknown) =>
  apiRequest<T>(path, { method: 'POST', body: JSON.stringify(body) })
const show = (value: number | null) => (value == null ? 'Unknown' : value.toLocaleString('en-GB'))
const pretty = (key: string) => key.replace(/([A-Z])/g, ' $1').toLowerCase()

export function EvidenceInbox({
  path,
  assessment,
  sources,
  opportunities,
  onChanged,
}: {
  path: string
  assessment: SharedAssessment
  sources: Source[]
  opportunities: ProductionOpportunity[]
  onChanged: () => void
}) {
  const { session } = useAuth()
  const base = path + '/inbox'
  const saved = useRecoverableDraft('latitude-inbox:' + session.user.id + path, {
    notes: '',
    drafts: [] as Proposal[],
  })
  const { notes, drafts } = saved.value
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [issues, setIssues] = useState<string[]>([])
  const [ai, setAI] = useState(false)
  const [omit, setOmit] = useState<string[]>([])
  const [checked, setChecked] = useState<number[]>([])
  const [facts, setFacts] = useState<Register>({})
  const [fact, setFact] = useState<Fact>({
    key: 'technology',
    value: '',
    reference: '',
    currency: 'GBP',
    version: 0,
  })
  const [targets, setTargets] = useState<string[]>([])
  const [loaded, setLoaded] = useState(false)
  const available = useMemo(
    () =>
      sources
        .filter((s) => s.status === 'active')
        .map((s) => ({
          id: s.id,
          title: s.title,
          version: s.version,
          text: s.metadata?.capturedText ?? s.excerpt ?? '',
        }))
        .filter((s) => s.text.length > 1),
    [sources],
  )
  const common = useMemo(() => collectCommonFacts(available), [available])
  const included = available.filter((s) => !omit.includes(s.id))
  const update = (patch: Partial<typeof saved.value>) =>
    saved.setValue((current) => ({ ...current, ...patch }))
  const work = async (label: string, operation: () => Promise<void>) => {
    if (busy) return
    setError('')
    setNotice('')
    setBusy(label)
    try {
      await operation()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Try again.')
    } finally {
      setBusy('')
    }
  }
  const preview = async (ids: string[]) => {
    const result = await post<{ drafts: Proposal[]; method: string }>(base + '/preview', {
      ids: [...new Set(ids)],
      ai,
    })
    update({ drafts: result.drafts })
    setChecked([])
    setNotice(
      result.method +
        ' · ' +
        result.drafts.length +
        ' proposed cases. ' +
        (result.drafts.length
          ? 'Review the inferred details, currency and quotations before selecting cases.'
          : 'No new cases detected. Review readiness ratings under Roadmap for active functions, or choose a passage below to define a case.'),
    )
  }
  const capture = () =>
    work('Reading sources', async () => {
      const decoded = await parseEvidenceFiles(files, {
        transcribe: async (file) => {
          if (file.size > 50 * 1024 * 1024)
            throw new Error('Provide a matching transcript for recordings over 50 MB.')
          return (
            await apiRequest<{ text: string }>(base + '/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/octet-stream' },
              body: file,
            })
          ).text
        },
      })
      setIssues([...decoded.errors, ...decoded.duplicates.map((s) => 'Duplicate skipped · ' + s)])
      const parts = splitEvidenceText(notes)
      const sections: Partial<IntakeSection>[] = [
        ...decoded.sections,
        ...parts.map((text, i) => ({
          notes: text,
          sourceType: 'workshop' as const,
          sourceTitle: assessment.name.slice(0, 180) + ' · Workshop ' + (i + 1),
        })),
      ]
      if (!sections.length) return
      const ids: string[] = []
      let added = 0
      for (let index = 0; index < sections.length; index += 10) {
        const result = await post<{ ids: string[]; added: number }>(base + '/sources', {
          sections: sections.slice(index, index + 10),
        })
        ids.push(...result.ids)
        added += result.added
        setBusy('Registered ' + ids.length + ' of ' + sections.length)
      }
      onChanged()
      setIssues((old) => [
        ...old,
        added + ' new sections registered · ' + (ids.length - added) + ' previously captured',
      ])
      if (!decoded.errors.length) {
        setFiles([])
        update({ notes: '' })
      }
      if (ids.length <= 300) await preview(ids)
      else setNotice('Choose up to 300 registered sections for each review.')
    })
  const apply = () =>
    work('Applying reviewed proposals', async () => {
      const indexes = drafts.map((_, index) => index).filter(index => checked.includes(index))
      const result = await post<{
        ids: string[]; skipped: number; linkedIds: string[]; appliedIndexes: number[]
        addedQuotes: number; matches: Record<number, InboxMatch>
      }>(base + '/apply', {
        drafts: indexes.map(index => {
          const { match, ...proposal } = drafts[index]
          return match ? { ...proposal, linkTo: { id: match.id, version: match.version } } : proposal
        }),
      })
      const remaining = drafts.flatMap((item, index) => {
        const submitted = indexes.indexOf(index)
        if (result.appliedIndexes.includes(submitted)) return []
        return [{ ...item, match: result.matches[submitted] ?? item.match }]
      })
      update({ drafts: remaining })
      if (!remaining.length && !notes) saved.discard()
      setChecked([])
      setNotice(
        result.ids.length + ' cases created · ' + result.linkedIds.length + ' proposals linked · ' +
        result.addedQuotes + ' new evidence records.' +
        (result.skipped ? ' ' + result.skipped + ' proposals kept for review. Check the matches below or edit the title to create a separate case.' : ''),
      )
      onChanged()
    })
  function edit(index: number, patch: Partial<AssessmentDraft>) {
    update({ drafts: drafts.map((d, i) => (index === i ? { ...d, ...patch, match: undefined } : d)) })
    setChecked(checked.filter((i) => i !== index))
  }
  function custom(source: IntakeSource) {
    const quote = source.text.slice(0, 1200)
    update({
      drafts: [
        ...drafts,
        {
          title: '',
          area: '',
          role: '',
          problem: quote,
          outcome: assessment.launchConfig?.intendedDecision || '',
          process: '',
          activities: [],
          currency: 'GBP',
          question: 'Which outcomes should the pilot measure?',
          quotes: [{ id: source.id, version: source.version, quote }],
        },
      ],
    })
  }
  const loadFacts = () =>
    work('Loading shared inputs', async () => {
      const data = await apiRequest<{ facts: Register }>(base + '/baseline')
      setFacts(data.facts)
      setLoaded(true)
    })
  const chooseFact = (key: string) => {
    setFact(facts[key] ?? { key, value: '', reference: '', version: 0, currency: 'GBP' })
    setTargets([])
  }
  const affected = opportunities.filter((o) => !['archived', 'rejected'].includes(o.status))
  const saveFact = () =>
    work('Applying shared input', async () => {
      const result = await post<{ facts: Register }>(base + '/baseline', {
        ...fact,
        version: facts[fact.key]?.version ?? 0,
        cases: affected.filter((o) => targets.includes(o.id)).map((o) => ({ id: o.id, version: o.version })),
      })
      setFacts(result.facts)
      setFact(result.facts[fact.key])
      setTargets([])
      onChanged()
      setNotice(
        'Shared input recorded. Review changed cases before attestation and refresh the decision pack.',
      )
    })
  return (
    <details className="evidence-inbox" open={opportunities.length === 0 || undefined}>
      <summary>
        <FileInput size={18} /> Start from evidence{' '}
        <small>
          {available.length} sources · {drafts.length} proposed cases
        </small>
      </summary>
      <fieldset disabled={!!busy}>
        <p>
          {assessment.launchConfig?.intendedDecision ||
            assessment.launchConfig?.brief ||
            'Turn client material into draft cases with traceable quotes.'}
        </p>
        <DraftStatus {...saved} />
        <div className="inbox-columns">
          <label>
            Workshop notes or engagement brief
            <textarea
              value={notes}
              rows={4}
              onChange={(e) => update({ notes: e.target.value })}
              placeholder="Paste the original wording, including speaker names and dates."
            />
          </label>
          <label>
            Choose evidence files
            <input
              type="file"
              multiple
              accept={INTAKE_ACCEPT}
              onChange={(e) => {
                setFiles(Array.from(e.target.files ?? []))
                e.target.value = ''
              }}
            />
            <small>
              Word, Excel, CSV, text PDF, email or transcripts. Recordings need a matching transcript or
              configured local speech recognition. {files.map((f) => f.name).join(' · ')}
            </small>
          </label>
        </div>
        <label>
          <input type="checkbox" checked={ai} onChange={(e) => setAI(e.target.checked)} /> Use the configured
          AI provider for these sources and the assessment brief
        </label>
        <div className="inbox-buttons">
          <button
            className="primary-button"
            onClick={capture}
            disabled={!!drafts.length || (!files.length && notes.trim().length < 2)}
          >
            Register and draft assessment
          </button>
          <button
            className="secondary-button"
            onClick={() => work('Preparing assessment', () => preview(included.map((s) => s.id)))}
            disabled={!included.length || !!drafts.length}
          >
            Analyse {included.length} existing sections
          </button>
          {drafts.length > 0 && (
            <button
              className="text-button"
              onClick={() => {
                update({ drafts: [] })
                setChecked([])
              }}
            >
              Clear proposals only
            </button>
          )}
        </div>
        {issues.map((issue, i) => (
          <p key={i}>{issue}</p>
        ))}
        {available.length > 0 && (
          <details>
            <summary>Select existing sources or define a case manually</summary>
            {available.map((s) => (
              <div key={s.id} className="inbox-buttons">
                <label>
                  <input
                    type="checkbox"
                    checked={!omit.includes(s.id)}
                    onChange={(e) =>
                      setOmit(e.target.checked ? omit.filter((id) => id !== s.id) : [...omit, s.id])
                    }
                  />
                  {s.title}
                </label>
                <button className="text-button" onClick={() => custom(s)}>
                  New case from passage
                </button>
              </div>
            ))}
          </details>
        )}
        {drafts.map((item, i) => {
          const model = draftModel(item)
          return (
            <article key={i}>
              <strong>{item.title || 'Custom case'}</strong>
              <small>
                Proposed · {item.area} · {item.process} · {item.role}
              </small>
              {item.classification?.area === item.area && <small>{item.classification.basis}</small>}
              <p>{item.problem}</p>
              {item.match && (
                <div className="inbox-existing-case">
                  <strong>Existing case · {item.match.title}</strong>
                  <p>{item.match.newQuotes
                    ? item.match.newQuotes + ' new passages. Linking adds evidence for review and keeps all saved assumptions and process steps.'
                    : 'These passages are already on the case. No duplicate evidence will be added.'}</p>
                  {item.match.currency !== item.currency &&
                    <p role="alert">The saved currency is {item.match.currency}. Check the incoming {item.currency} figures separately.</p>}
                  {item.match.changes.map((change, j) => (
                    <p key={j}><strong>{change.label}</strong> · Saved {formatDisputeValue(change.saved, change.unit)}
                      {' → '}{change.proposed === null ? 'Needs clarification' : formatDisputeValue(change.proposed, change.unit)}</p>
                  ))}
                </div>
              )}
              <details>
                <summary>Edit proposal and inspect sources</summary>
                <div className="inbox-columns">
                  {(
                    [
                      'title',
                      'area',
                      'role',
                      'process',
                      'problem',
                      'outcome',
                      'question',
                      'currency',
                    ] as const
                  ).map((k) => (
                    <label key={k}>
                      {pretty(k)}
                      <textarea
                        rows={['problem', 'outcome'].includes(k) ? 3 : 1}
                        value={item[k]}
                        onChange={(e) => edit(i, { [k]: e.target.value })}
                      />
                    </label>
                  ))}
                  <label>
                    Activities, one per line
                    <textarea
                      value={item.activities.join('\n')}
                      onChange={(e) => edit(i, { activities: e.target.value.split('\n') })}
                    />
                  </label>
                </div>
                {item.quotes.map((q, j) => (
                  <blockquote key={j}>
                    {q.quote}
                    <footer>
                      {available.find((s) => s.id === q.id)?.title ?? q.id} · v{q.version}{' '}
                      {item.quotes.length > 1 && (
                        <button
                          className="text-button"
                          onClick={() => edit(i, { quotes: item.quotes.filter((_, x) => x !== j) })}
                        >
                          Exclude quote
                        </button>
                      )}
                    </footer>
                  </blockquote>
                ))}
              </details>
              <p>{item.activities.join(' → ')}</p>
              <p>
                {item.currency} · {show(model.calculated.annualHours)} baseline hours ·{' '}
                {show(model.calculated.releasedHours)} released ·{' '}
                {show(model.calculated.grossCashableBenefit)} gross cashable benefit
              </p>
              {model.candidates.map((c, j) => (
                <small key={j}>
                  {pretty(c.key)} · {c.value} {c.unit} from “{c.quote}”
                </small>
              ))}
              {!!model.conflicts.length && (
                <p role="alert">Unresolved inputs left blank · {model.conflicts.map(pretty).join(', ')}</p>
              )}
              <label>
                <input
                  type="checkbox"
                  disabled={item.match?.newQuotes === 0}
                  checked={checked.includes(i)}
                  onChange={(e) =>
                    setChecked(e.target.checked ? [...checked, i] : checked.filter((x) => x !== i))
                  }
                />{' '}
                {item.match ? 'Link new evidence to this existing case' : 'Include this draft and its proposed process steps'}
              </label>
              <button type="button" className="text-button" onClick={() => {
                update({ drafts: drafts.filter((_, index) => index !== i) })
                setChecked(checked.filter(index => index !== i).map(index => index > i ? index - 1 : index))
              }}>Dismiss this proposal and keep its sources</button>
            </article>
          )
        })}
        {!!drafts.length && (
          <button className="primary-button" disabled={!checked.length} onClick={apply}>
            Apply {checked.length} selected proposals with open evidence
          </button>
        )}
        <details
          onToggle={(e) => {
            if (e.currentTarget.open && !loaded) void loadFacts()
          }}
        >
          <summary>Reuse assessment inputs across cases</summary>
          {loaded && (
            <>
              <p>
                Apply reviewed assumptions to selected cases. A financial change reopens value review.
                Technology and staffing changes reopen solution confidence.
              </p>
              <div className="inbox-buttons">
                {common.map(([q]) => (
                  <button
                    className="secondary-button"
                    key={q.quote}
                    onClick={() => {
                      const key = /staff|employees|people/i.test(q.quote) ? 'headcount' : 'technology'
                      setFact({
                        key,
                        value: q.quote,
                        version: facts[key]?.version ?? 0,
                        reference: available.find((s) => s.id === q.id)?.title ?? q.id,
                        source: q,
                        currency: 'GBP',
                      })
                      setTargets([])
                    }}
                  >
                    {q.quote}
                  </button>
                ))}
              </div>
              <div className="inbox-columns">
                <label>
                  Shared input
                  <select value={fact.key} onChange={(e) => chooseFact(e.target.value)}>
                    {Object.entries(labels).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                        {facts[k] ? ' · recorded' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Value
                  <input value={fact.value} onChange={(e) => setFact({ ...fact, value: e.target.value })} />
                </label>
                <label>
                  Source or assumption
                  <input
                    value={fact.reference}
                    onChange={(e) => setFact({ ...fact, reference: e.target.value })}
                  />
                </label>
                {fact.key === 'hourlyRate' && (
                  <label>
                    Currency
                    <input
                      value={fact.currency}
                      onChange={(e) => setFact({ ...fact, currency: e.target.value.toUpperCase() })}
                    />
                  </label>
                )}
              </div>
              {facts[fact.key] && (
                <p>
                  Current shared value · {facts[fact.key].value} from {facts[fact.key].reference}
                </p>
              )}
              {affected.map((o) => {
                const old = (o.provenance?.sharedFacts as Register)?.[fact.key]
                const driver = (
                  o.valueDriverInputs?.[
                    fact.key === 'hourlyRate' ? 'operationalDrivers' : 'financialModel'
                  ] as Record<string, number>
                )?.[fact.key]
                return (
                  <label key={o.id}>
                    <input
                      type="checkbox"
                      checked={targets.includes(o.id)}
                      onChange={(e) =>
                        setTargets(
                          e.target.checked ? [...targets, o.id] : targets.filter((id) => id !== o.id),
                        )
                      }
                    />
                    {o.title} · {o.currency} · {driver ?? old?.value ?? 'Not set'}{' '}
                    {old && old.version !== facts[fact.key]?.version
                      ? '· Earlier baseline, review impact'
                      : ''}{' '}
                    {o.valueValidated ? '· Value attested' : ''}
                  </label>
                )
              })}
              <button
                className="secondary-button"
                disabled={!fact.value.trim() || fact.reference.trim().length < 2}
                onClick={saveFact}
              >
                Save and apply to {targets.length} cases
              </button>
            </>
          )}
        </details>
      </fieldset>
      {(busy || notice) && <p role="status">{busy || notice}</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  )
}
