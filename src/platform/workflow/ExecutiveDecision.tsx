import { organisationId as demoId } from '../../demo/ids.json'
import { apiTransport } from '../../lib/apiTransport'
import { useState } from 'react'
import { Download, FileArchive, FileCheck2 } from 'lucide-react'
import { exportFileName, exportFormats, exportLabels, type ExportFormat } from '../../../server/lib/export-pack'
import { linkedEvidenceReference } from '../../../server/lib/evidence-trail'
import { formatDisputeValue, type FinancialDispute } from '../../../server/lib/financial-disputes'
import { latestDecisionFor } from '../../../server/lib/governance'
import {
  excludedFromInvestment,
  financialWarnings,
  investmentSeries,
} from '../../../server/lib/investment-charts'
import type { SharedReport } from '../types'
import './executive-decision.css'

type Props = { report: SharedReport; organisationName: string; organisationId: string; blocked: boolean }

export function ExportTools({ report, organisationName, organisationId, blocked }: Props) {
  const [format, setFormat] = useState<ExportFormat>('pdf')
  const [selected, setSelected] = useState<readonly ExportFormat[]>(exportFormats)
  const [client, setClient] = useState(organisationName)
  const [accent, setAccent] = useState('#086b65')
  const [preparing, setPreparing] = useState<ExportFormat | 'zip' | null>(null)
  const [message, setMessage] = useState('')
  const busy = preparing !== null
  const all = selected.length === exportFormats.length
  const count = selected.length
  const files = count === 1 ? '1 file' : count + ' files'
  function selectFiles(next: readonly ExportFormat[]) {
    setSelected(next)
    setMessage('')
  }
  async function download(target: ExportFormat | 'zip') {
    if (blocked || busy || (target === 'zip' && !count)) return
    setMessage('')
    setPreparing(target)
    try {
      const response = await apiTransport(`/api/organisations/${organisationId}/reports/${report.id}/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format: target,
          formats: target === 'zip' ? selected : undefined,
          client: client.trim() || undefined,
          accent,
          expectedVersion: report.version,
        }),
      })
      if (!response.ok)
        throw new Error(
          (await response.json().catch(() => null))?.error?.message ?? 'Could not prepare the export.',
        )
      const url = URL.createObjectURL(await response.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = exportFileName(target, report)
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      setMessage(target === 'zip'
        ? `Prepared ${files} in one ZIP from v${report.version}.`
        : `Prepared ${exportLabels[target]} from v${report.version}.`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Download failed. Try again.')
    } finally {
      setPreparing(null)
    }
  }
  return (
    <div className="pack-download" id="pack-download">
      <label>
        Client name
        <input disabled={busy || organisationId === demoId} maxLength={160} value={client} onChange={(event) => setClient(event.target.value)} />
      </label>
      <label>
        Accent
        <input disabled={busy || organisationId === demoId} type="color" value={accent} onChange={(event) => setAccent(event.target.value)} />
      </label>
      <label>
        Deliverable
        <select
          disabled={busy}
          value={format}
          onChange={(event) => {
            setFormat(event.target.value as ExportFormat)
            setMessage('')
          }}
        >
          {Object.entries(exportLabels).map(([key, name]) => (
            <option value={key} key={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="secondary-button"
        disabled={busy || blocked}
        onClick={() => void download(format)}
      >
        <Download size={16} />
        {busy && preparing !== 'zip' ? 'Preparing…' : 'Download v' + report.version}
      </button>
      <button
        type="button"
        className="primary-button"
        disabled={busy || blocked || !count}
        onClick={() => void download('zip')}
      >
        <FileArchive size={16} aria-hidden="true" />
        {preparing === 'zip' ? 'Preparing ZIP…' : all ? `Download all ${count} · ZIP` : `Download ${files} · ZIP`}
      </button>
      <details className="pack-file-options">
        <summary>Choose ZIP files · {count} of {exportFormats.length} selected</summary>
        <fieldset disabled={busy}>
          <legend>Files to include in the ZIP</legend>
          <div>
            <button type="button" disabled={all} onClick={() => selectFiles(exportFormats)}>Select all</button>
            <button type="button" disabled={!count} onClick={() => selectFiles([])}>Clear</button>
          </div>
          {exportFormats.map(key => (
            <label key={key}>
              <input
                type="checkbox"
                checked={selected.includes(key)}
                onChange={event => selectFiles(exportFormats.filter(item =>
                  item === key ? event.target.checked : selected.includes(item)
                ))}
              />
              {exportLabels[key]}
            </label>
          ))}
        </fieldset>
      </details>
      {(blocked || busy || message || !count) && (
        <span role="status">{blocked ? 'Save or discard local edits before downloading.'
          : preparing === 'zip' ? `Preparing ${files} from v${report.version}…`
          : preparing ? `Preparing ${exportLabels[preparing]}…`
          : message || 'Select at least one file to download a ZIP.'}</span>
      )}
    </div>
  )
}

function FundingImpact({ dispute, reference }: { dispute: FinancialDispute; reference: string | null }) {
  const { before, after, currency } = dispute
  const known = dispute.status !== 'ambiguous' && !dispute.manualBenefit
  const months = (value: number | null, net: number | null) => value == null
    ? net == null ? 'Pending' : 'No recovery'
    : value.toLocaleString('en-GB', { maximumFractionDigits: 2 }) + ' months'
  const rows = dispute.changes.map(change => [
    change.label, formatDisputeValue(change.saved, change.unit),
    change.proposed == null ? 'Needs review' : formatDisputeValue(change.proposed, change.unit),
  ])
  rows.push(
    ['Year one net', formatDisputeValue(before.firstYearNet, currency), known ? formatDisputeValue(after.firstYearNet, currency) : 'Pending'],
    ['Payback', months(before.paybackMonths, before.firstYearNet), known ? months(after.paybackMonths, after.firstYearNet) : 'Pending'],
  )
  return (
    <div className="pack-dispute">
      <table>
        <caption>{dispute.title} · Funding impact under review</caption>
        <thead><tr><th scope="col">Measure</th><th scope="col">Recorded</th><th scope="col">Proposed</th></tr></thead>
        <tbody>{rows.map(([name, previous, revised]) => (
          <tr key={name}><th scope="row">{name}</th><td>{previous}</td><td>{revised}</td></tr>
        ))}</tbody>
      </table>
      <p>{known ? 'The proposed figures are a scenario for review.' : 'Confirm the proposed inputs before recalculating.'}{' '}
        {reference && <a href={'#evidence-' + reference}>Review evidence {reference}</a>}
      </p>
    </div>
  )
}

export function ExecutiveDecision({ report, organisationName }: Pick<Props, 'report' | 'organisationName'>) {
  const context = report.sections.reportContext
  const decision = report.sections.decisionPack
  const cases = (context?.valueRanges ?? []).filter((item) => !excludedFromInvestment(item))
  const currencies = [...new Set(cases.map((item) => item.currency))]
  const gates = context?.decisionReadiness?.gates ?? []
  const metrics = context?.decisionRoomMetrics
  const disputes = (context?.financialDisputes ?? []).filter(d => !cases.length || cases.some(c => c.id === d.opportunityId))
  const decisions = context?.governanceDecisions ?? []
  const portfolio = latestDecisionFor(null, decisions)
  const single = context?.valueRanges?.length === 1 ? context.valueRanges[0] : undefined
  const recorded = (single?.id ? latestDecisionFor(single.id, decisions) : null) ?? portfolio
  const deferred = portfolio?.decision === 'defer' || (!cases.length && recorded?.decision === 'defer')
  const open = (context?.recordedActions ?? []).filter(action => ['open', 'in_progress', 'blocked'].includes(action.status))
  const next = open.find(action => action.kind === 'task' && action.owner) ?? open.find(action => action.kind === 'task')
    ?? (!deferred && !disputes.length ? open[0] : undefined)
  const action = next?.text || decision?.nextActions?.[0] || decision?.decisionAsks?.[0]
  const recommendation = decision?.recommendation
  const headline = deferred ? 'Funding deferred'
    : recorded?.decision === 'reject' && !cases.length ? 'Funding declined'
    : disputes.length && recommendation !== 'approve' ? 'Resolve the funding assumptions'
    : recommendation === 'approve'
      ? 'Consider approval'
      : recommendation === 'validate'
        ? 'Validate before committing'
        : recommendation === 'defer'
          ? 'Defer investment'
          : 'Decision pending'
  const stamp = [
    report.status.toUpperCase(),
    report.isFresh === false ? 'STALE' : '',
    report.sections.reviewNarrative ? 'REVIEW TEXT' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <header className="pack-brief">
      <div className="pack-mast">
        <strong>
          <FileCheck2 size={16} /> Latitude · {organisationName}
        </strong>
        <span>
          {stamp} · v{report.version}
        </span>
      </div>
      <h1>{report.title}</h1>
      <p className="pack-provenance">
        Assessment v{report.sourceVersion} · Profile v{report.profileVersion ?? '—'}{' '}
        · {report.model === 'working-draft' ? 'Automatic refresh' : (report.model ?? 'Recorded evidence')} ·{' '}
        {new Date(report.updatedAt).toLocaleDateString('en-GB')}
      </p>
      <div className="pack-call">
        {context?.intendedDecision && <p className="pack-question">{context.intendedDecision}</p>}
        <small>{deferred || (recorded?.decision === 'reject' && !cases.length) ? 'Recorded decision' : 'Recommendation'}</small>
        <h2>{headline}</h2>
        {deferred && recorded
          ? <p>{(portfolio?.decision === 'defer' ? portfolio : recorded).rationale}</p>
          : disputes.length ? <p>Verify the conflicting figures before committing funds.</p>
          : <p>{decision?.rationale?.split('The original decision was “')[0]?.split('The scope excludes ')[0] || 'Review the recorded evidence before deciding.'}</p>}
        {context?.originalProblem && <p className="pack-provenance"><strong>Original problem</strong> · {context.originalProblem}</p>}
        {!!context?.scopeExclusions?.length && <p className="pack-provenance"><strong>Outside scope</strong> · {context.scopeExclusions.join(' · ')}</p>}
      </div>
      {disputes.map((dispute, index) => <FundingImpact key={dispute.validationId ?? index} dispute={dispute}
        reference={linkedEvidenceReference(context?.evidenceAppendix ?? [], dispute.validationId)} />)}
      {currencies.filter(() => !single || !disputes.length).map((currency) => {
        const rows = cases.filter((item) => item.currency === currency)
        const warnings = financialWarnings(cases, currency)
        const projection = warnings.length ? null : investmentSeries(rows, 'Base', 3)
        const summary = context?.currencySummaries?.find((row) => row.currency === currency)
        const money = (value?: number | null) =>
          value == null
            ? 'Pending'
            : currency + ' ' + value.toLocaleString('en-GB', { maximumFractionDigits: 0 })
        return (
          <div className="pack-finance" key={currency}>
            <dl>
              <div>
                <dt>Upfront investment</dt>
                <dd>{money(summary?.totalInvestmentRequiredBase)}</dd>
              </div>
              <div>
                <dt>Year one net</dt>
                <dd>{money(projection?.annual[0].net)}</dd>
              </div>
              <div>
                <dt>Three year net</dt>
                <dd>{money(projection?.annual[2].cumulative)}</dd>
              </div>
              <div>
                <dt>Base payback</dt>
                <dd>
                  {projection
                    ? projection.payback === null
                      ? 'No recovery'
                      : projection.payback + ' months'
                    : 'Pending'}
                </dd>
              </div>
            </dl>
            <p>
              {currency || 'Unspecified currency'} · {rows.filter((row) => row.valueValidated).length} of{' '}
              {rows.length} active cases financially validated.{' '}
              {warnings.join(' ') ||
                (!projection
                  ? 'Complete the value assumptions to calculate net returns.'
                  : 'Includes adoption, allocation, delay and recurring costs.')}
            </p>
          </div>
        )
      })}
      {!cases.length && <p>{deferred ? 'Deferred cases are excluded from active funding.' : 'No active investment cases in this snapshot.'}</p>}
      <div className="pack-actions">
        <div>
          <small>Next action</small>
          <p>{action || 'Confirm the business problem and who owns it.'}</p>
        </div>
        <div>
          <small>Accountability</small>
          <p>{next?.owner || 'Owner to assign'} · {next?.dueDate || 'Date to agree'}</p>
          {decision && <a href="#pack-actions">View decisions and actions</a>}
        </div>
      </div>
      {metrics && (
        <p className="pack-evidence">
          {metrics.evidenceConfirmed} of {metrics.evidenceTotal} evidence records confirmed ·{' '}
          {metrics.roadmapReady} of {metrics.roadmapTotal} initiatives ready
        </p>
      )}
      {context && <nav className="pack-shortcuts" aria-label="Decision details">
        {!!context.valueRanges?.length && <a href="#pack-trails">Trace cases</a>}
        <a href="#pack-finance">Financial model</a>
        <a href="#pack-history">Governance · {gates.filter(gate => !gate.passed).length} checks open</a>
        <a href="#pack-evidence">Evidence register</a>
      </nav>}
      {!!report.sections.changes?.length && (
        <p className="pack-delta">
          <strong>Last refresh</strong> {report.sections.changes.join(' · ')}
        </p>
      )}
    </header>
  )
}
