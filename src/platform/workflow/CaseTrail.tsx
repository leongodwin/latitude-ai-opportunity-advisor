import { Fragment, useState, type ReactNode } from 'react'
import { caseReferences, evidenceReference, locateEvidenceQuote } from '../../../server/lib/evidence-trail'
import { calculateOpportunityValue } from '../../../server/lib/opportunity-value'
import type {
  ProductionOpportunity,
  ReportContext,
  ReportEvidenceEntry,
  ReportValueRange,
  RoadmapInitiativeRecord,
  ValidationRecord,
} from '../types'
import './case-trail.css'

type Decisions = NonNullable<ReportContext['governanceDecisions']>
type Source = {
  id: string
  title: string
  contributor?: string
  version: number | null
  status?: string
  capturedAt?: string | null
}
type Evidence = ReportEvidenceEntry
type Delivery = Pick<
  ReportContext['roadmapSummary'][number],
  'title' | 'targetDate' | 'successMeasures' | 'status'
>
type Case = Pick<
  ReportValueRange,
  | 'id'
  | 'title'
  | 'description'
  | 'desiredOutcome'
  | 'currency'
  | 'valueFormula'
  | 'valueSource'
  | 'valueValidated'
  | 'nextStep'
> &
  Partial<ReportValueRange>
type Solution = {
  microsoftProducts: string[]
  microsoftCapability: string
  solutionRationale: string
  solutionConfidence: string
  pilotPlan?: string
}
type Trail = {
  item: Case
  references: { item: Evidence; reference: string }[]
  solution?: Solution
  delivery: Delivery[]
  decisions: Decisions
  sources: Source[]
  report?: boolean
  review?: (id:string)=>ReactNode
}

const date = (value?: string | null) => (value ? String(value).slice(0, 10) : 'Date unknown')
const numeric = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })
const amount = (n: number | null, currency: string) =>
  n == null ? 'Unknown' : currency + ' ' + numeric.format(n)
const percent = (value: number | null) => (value == null ? 'unknown' : numeric.format(value * 100) + '%')

export function GovernanceHistory({ decisions }: { decisions: Decisions }) {
  if (!decisions.length) return <p>No governance decision recorded.</p>
  return (
    <ol className="lat-history">
      {decisions.map((record) => (
        <li key={record.id}>
          <strong>{record.decision.toUpperCase()}</strong> ·{' '}
          {record.decidedByName || 'Decision maker unavailable'} · {date(record.createdAt)}
          <p>{record.rationale || 'No rationale recorded.'}</p>
        </li>
      ))}
    </ol>
  )
}

function EvidenceRecord({
  item,
  sources,
  reference,
  appendix,
}: {
  item: Evidence
  sources: Source[]
  reference: string
  appendix?: boolean
}) {
  const source = sources.find((row) => row.id === item.sourceArtifactId && row.status !== 'archived')
  const active = source && item.sourceArtifactActive !== false
  return (
    <div
      className="lat-record"
      id={appendix ? 'evidence-' + reference : undefined}
      tabIndex={appendix ? -1 : undefined}
    >
      <div className="lat-trace-meta">
        <strong>{reference}</strong> <span>{item.subjectType}</span>
        <span>
          {item.status} · {item.outcome.replaceAll('_', ' ')}
        </span>
        <span>{item.confidence} confidence</span>
        <span>{item.provenance.replaceAll('_', ' ')}</span>
      </div>
      {item.question && (
        <p>
          <strong>{item.question}</strong>
        </p>
      )}
      {item.quote && active && <blockquote>{item.quote.text}</blockquote>}
      {(!active || item.response !== item.quote?.text) && (
        <p>Recorded response · {item.response || 'No response'}</p>
      )}
      <p>
        {active ? (
          <>
            {source.title} · v{source.version ?? 'unknown'} · {source.contributor || 'Contributor unknown'} ·{' '}
            {date(item.observedOn || source.capturedAt)}
            {item.quote
              ? ' · exact passage at character ' + (item.quote.offset + 1)
              : ' · no exact passage verified'}
          </>
        ) : (
          <>
            {item.sourceReference || 'No source reference'} ·{' '}
            {item.sourceArtifactId ? 'Source missing or archived' : 'No registered source'}
          </>
        )}
      </p>
      {appendix && item.opportunityId && <a href={'#trail-' + item.opportunityId}>Return to case</a>}
    </div>
  )
}

function stepsFor({ item, references, solution, delivery, decisions, sources, report, review }: Trail) {
  const calc = calculateOpportunityValue({ ...item, valueConfidence: undefined })
  const model = calc.financialModel
  const results = references.filter((ref) => ref.item.subjectType !== 'decision')
  const notes = references.filter((ref) => ref.item.subjectType === 'decision')
  const confirmed = results.filter(
    (ref) =>
      ref.item.status === 'validated' &&
      ref.item.outcome === 'confirmed' &&
      ref.item.confidence !== 'unverified' &&
      ref.item.sourceArtifactActive !== false &&
      sources.some((source) => source.id === ref.item.sourceArtifactId && source.status !== 'archived'),
  )
  const referencesList = results.map((ref) => (
    <a key={ref.reference} href={'#evidence-' + ref.reference}>
      {ref.reference}
    </a>
  ))
  const steps: { title: string; summary: string; body: ReactNode }[] = [
    {
      title: 'Problem',
      summary: item.description ? 'Recorded' : 'To capture',
      body: (
        <>
          <p>{item.description || 'Capture the business problem.'}</p>
          <p>
            <strong>Outcome</strong> {item.desiredOutcome || 'To confirm'}
          </p>
        </>
      ),
    },
    {
      title: 'Evidence',
      summary: confirmed.length + ' of ' + results.length + ' confirmed',
      body: results.length ? (
        <>
          {report && <div className="lat-references">Appendix {referencesList}</div>}
          <div className={report ? 'lat-interactive' : ''}>
            {results.map((ref) => (
              <Fragment key={ref.reference}><EvidenceRecord {...ref} sources={sources} />{ref.item.id && review?.(ref.item.id)}</Fragment>
            ))}
          </div>
        </>
      ) : (
        <p>No linked evidence records.</p>
      ),
    },
    {
      title: 'Value',
      summary: item.valueValidated ? 'Validated' : 'Provisional',
      body: (
        <>
          <p>
            <strong>Gross annual benefit</strong> {amount(calc.benefit, item.currency)} ·{' '}
            <strong>Initial investment</strong> {amount(calc.investmentRange.base, item.currency)}
          </p>
          <p>
            {item.valueFormula || 'Formula to confirm'} · {item.valueSource || 'Source to confirm'}
          </p>
          {model ? (
            <>
              <p>
                Adoption {percent(model.adoptionRate)} · Allocation {percent(model.benefitAllocation)} · Delay{' '}
                {model.monthsBeforeBenefits ?? 'unknown'} months · Annual operating cost{' '}
                {amount(model.annualRecurringCost, item.currency)}
              </p>
              <p>
                First year net = gross × adoption × allocation × months of benefit in year one ÷ 12 − annual
                operating cost − initial investment.
              </p>
              <strong>{amount(calc.netValue, item.currency)} first year net</strong>
            </>
          ) : (
            <p>Operating cost, adoption, allocation and timing need review.</p>
          )}
          {item.assumptions?.map((assumption, index) => (
            <p key={index}>Assumption · {assumption}</p>
          ))}
        </>
      ),
    },
    {
      title: 'Solution',
      summary: solution?.solutionConfidence || 'Unvalidated',
      body: (
        <>
          <p>
            {solution?.microsoftProducts.join(', ') ||
              solution?.microsoftCapability ||
              'Solution to establish'}
          </p>
          <p>{solution?.solutionRationale || 'Record the choice and alternatives considered.'}</p>
        </>
      ),
    },
    {
      title: 'Delivery',
      summary: delivery.length ? delivery.length + ' linked' : 'No initiative',
      body: (
        <>
          <p>{solution?.pilotPlan || 'Pilot plan to confirm'}</p>
          {delivery.map((initiative, index) => (
            <p key={index}>
              <strong>{initiative.title}</strong> · {initiative.status.replaceAll('_', ' ')} ·{' '}
              {date(initiative.targetDate)} ·{' '}
              {initiative.successMeasures.join(' / ') || 'Measures to confirm'}
            </p>
          ))}
          {item.nextStep && <p>Next action · {item.nextStep}</p>}
        </>
      ),
    },
    {
      title: 'Decision',
      summary: decisions[0]?.decision ?? 'No decision',
      body: (
        <>
          <GovernanceHistory decisions={decisions} />
          {notes.map((ref) => (
            <p key={ref.reference}>
              Decision note · {ref.item.response}{' '}
              {report && <a href={'#evidence-' + ref.reference}>{ref.reference}</a>}
            </p>
          ))}
        </>
      ),
    },
  ]
  return steps
}

function CaseTrail({ trail }: { trail: Trail }) {
  const [index, setIndex] = useState(trail.report ? 0 : 1)
  const steps = stepsFor(trail)
  return (
    <section
      className="lat-trail"
      id={trail.report && trail.item.id ? 'trail-' + trail.item.id : undefined}
      aria-label={'Decision trail for ' + trail.item.title}
    >
      <h3>{trail.item.title}</h3>
      <div className="lat-trace-steps">
        {steps.map(({ title, summary }, i) => (
          <button key={title} type="button" aria-pressed={i === index} onClick={() => setIndex(i)}>
            <span>
              {String(i + 1).padStart(2, '0')} · {title}
            </span>
            <small>{summary}</small>
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {steps.map(({ title, body }, i) => (
          <div key={title} className={'lat-trace-body' + (i === index ? ' is-open' : '')}>
            <h4>{title}</h4>
            {body}
          </div>
        ))}
      </div>
    </section>
  )
}

export function ReportTrails({ context }: { context: ReportContext }) {
  return context.valueRanges.map((item, index) => (
    <CaseTrail
      key={item.id ?? index}
      trail={{
        item,
        report: true,
        sources: context.sourceArtifacts ?? [],
        solution: context.solutionDetail.find((detail) => item.id && detail.id === item.id),
        references: caseReferences(context.evidenceAppendix, item.id),
        delivery: context.roadmapSummary.filter((row) => item.id && row.opportunityId === item.id),
        decisions: (context.governanceDecisions ?? []).filter(
          (row) => item.id && row.opportunityId === item.id,
        ),
      }}
    />
  ))
}

export function EvidenceAppendix({ context }: { context: ReportContext }) {
  return (
    <div className="lat-appendix">
      {context.evidenceAppendix.map((item, index) => (
        <EvidenceRecord
          appendix
          item={item}
          key={item.id ?? index}
          reference={evidenceReference(item.id, index + 1)}
          sources={context.sourceArtifacts ?? []}
        />
      ))}
    </div>
  )
}

export function LiveCaseTrail({
  opportunity,
  validations,
  initiatives,
  artifacts,
  decisions,
  review,
}: {
  review?: Trail['review']
  opportunity: ProductionOpportunity
  validations: ValidationRecord[]
  initiatives: RoadmapInitiativeRecord[]
  artifacts: (Source & { excerpt?: string; metadata?: { capturedText?: string } })[]
  decisions: Decisions
}) {
  const references = caseReferences(validations, opportunity.id).map(({ item, reference }) => {
    const source = artifacts.find((row) => row.id === item.sourceArtifactId && row.status === 'active')
    return {
      reference,
      item: {
        ...item,
        quote: locateEvidenceQuote(source?.metadata?.capturedText || source?.excerpt, item.response),
      },
    }
  })
  return (
    <CaseTrail
      key={opportunity.id}
      trail={{
        item: { ...opportunity, assumptions: opportunity.valueAssumptions },
        solution: opportunity,
        references,
        sources: artifacts, review,
        delivery: initiatives.filter((row) => row.opportunityId === opportunity.id),
        decisions: decisions.filter((row) => row.opportunityId === opportunity.id),
      }}
    />
  )
}
