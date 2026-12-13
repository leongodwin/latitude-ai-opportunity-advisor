import {
  ArrowDown,
  Bot,
  CheckCheck,
  Database,
  FileQuestion,
  GitBranch,
  LockKeyhole,
  UserRoundCheck,
} from 'lucide-react'
import {
  lanes,
  processDiagrams,
  type DiagramCase,
  type DiagramProfile,
  type ProcessStep,
} from '../../../server/lib/process-diagrams'
import './process-diagrams.css'

type Plan = ReturnType<typeof processDiagrams>
const symbols = {
  People: UserRoundCheck,
  Systems: Database,
  Automation: GitBranch,
  AI: Bot,
  Unassigned: FileQuestion,
}

function WorkflowLanes({ steps, title }: { steps: ProcessStep[]; title: string }) {
  const shown = lanes.filter((lane) => steps.some((step) => step.lane === lane))
  const grid = { gridTemplateColumns: 'repeat(' + shown.length + ', minmax(0, 1fr))' }
  const centre = (step: ProcessStep) => ((shown.indexOf(step.lane) + 0.5) * 100) / shown.length
  return (
    <figure className="pd-swim">
      <figcaption>{title}</figcaption>
      <div className="pd-columns" style={grid} aria-hidden="true">
        {shown.map((lane) => {
          const Symbol = symbols[lane]
          return (
            <span key={lane}>
              <Symbol size={15} />
              {lane}
            </span>
          )
        })}
      </div>
      <ol aria-label={title}>
        {steps.map((step, index) => {
          const previous = steps[index - 1]
          const Symbol = symbols[step.lane]
          const start = previous ? centre(previous) : 0
          const end = centre(step)
          return (
            <li key={index}>
              {previous && (
                <div className="pd-handoff" aria-hidden="true">
                  <svg viewBox="0 0 100 22" preserveAspectRatio="none">
                    <path
                      d={`M${start} 0 V10 H${end} V22`}
                      fill="none"
                      stroke="#47717a"
                      strokeWidth="1.5"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                  <i style={{ left: end + '%' }} />
                  <ArrowDown className="pd-mobile-arrow" size={16} />
                </div>
              )}
              <div className="pd-row" style={grid}>
                <div className="pd-bands" style={grid} aria-hidden="true">
                  {shown.map((lane) => (
                    <i key={lane} />
                  ))}
                </div>
                <div
                  className={'pd-step pd-' + step.lane}
                  style={{ gridColumn: shown.indexOf(step.lane) + 1 }}
                >
                  <div className="pd-step-meta">
                    <Symbol size={14} aria-hidden="true" />
                    {String(index + 1).padStart(2, '0')} · {step.lane}
                  </div>
                  <span>{step.title}</span>
                  {step.friction && <small>Check for delay or rework</small>}
                  {step.review && (
                    <small>{step.basis === 'proposed' ? 'Human decision' : 'Review point to confirm'}</small>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    </figure>
  )
}

function OptionComparison({ plan }: { plan: Plan }) {
  const { comparison } = plan
  return (
    <section className="pd-options">
      <h4>Options considered</h4>
      <p>
        Indicative comparison using the assessment baseline. Product access, pricing and implementation effort
        need verification.
      </p>
      <div className="pd-comparison">
        {comparison.options.map((option) => (
          <div key={option.id} className={option.id === plan.choice.id ? 'pd-pick' : undefined}>
            <div>
              <strong>{option.label}</strong>
              <small>
                {option.id === comparison.selectedId
                  ? 'Recorded choice'
                  : option.id === comparison.recommendedId
                    ? 'Suggested for review'
                    : 'Alternative'}
              </small>
              <p>{option.approach}</p>
            </div>
            <div>
              <strong>{option.complexity} complexity</strong>
              <p>
                {option.cost}. {option.licensing}
              </p>
              <p>{option.benefit}</p>
            </div>
            <div>
              <strong>Fit and risk</strong>
              <p>
                {option.fit} {option.risk}
              </p>
              <p>{option.prerequisite}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function Architecture({ plan }: { plan: Plan }) {
  const { choice, systems, products, usesAI, usesAutomation } = plan
  const manual = choice.id === 'process'
  const candidateProducts = choice.products.length ? choice.products.join(' + ') : 'Component to confirm'
  return (
    <figure className="pd-architecture">
      <figcaption>Proposed architecture and information flow</figcaption>
      <p>
        {choice.label} · {plan.comparison.selectedId ? 'Recorded option' : 'Option for review'} · Validate
        every access boundary with the technical owner.
      </p>
      <div className="pd-map">
        <div className="pd-area">
          <span>
            <Database size={15} />
            Client inputs
          </span>
          <div>
            <strong>{choice.flow[0]}</strong>
            <small>
              {systems.length ? 'Recorded systems · ' + systems.join(', ') : 'Source system to identify'}
            </small>
          </div>
        </div>
        <div className="pd-link">
          <ArrowDown size={18} />
          Permitted data only
        </div>
        <div className="pd-area pd-processing">
          <span>
            <LockKeyhole size={15} />
            {manual ? 'Process ownership' : 'Authorised processing boundary'}
          </span>
          <div className="pd-services">
            {usesAutomation && (
              <div>
                <GitBranch size={17} />
                <strong>Automation</strong>
                <small>Validate inputs and route exceptions</small>
              </div>
            )}
            {usesAI && (
              <div>
                <Bot size={17} />
                <strong>{choice.flow[1]}</strong>
                <small>Propose a result with references for review</small>
              </div>
            )}
            {!usesAI && !usesAutomation && (
              <div>
                <CheckCheck size={17} />
                <strong>{choice.flow[1]}</strong>
                <small>{choice.prerequisite}</small>
              </div>
            )}
          </div>
          {!manual && <p>Candidate components · {candidateProducts}</p>}
        </div>
        <div className="pd-link">
          <ArrowDown size={18} />
          Proposed output and exceptions
        </div>
        <div className="pd-area pd-review">
          <span>
            <UserRoundCheck size={15} />
            Accountable review
          </span>
          <div>
            <strong>Check the proposed result</strong>
            <small>Return incomplete or rejected work for correction</small>
          </div>
        </div>
        <div className="pd-link">
          <ArrowDown size={18} />
          Approved changes only
        </div>
        <div className="pd-area">
          <span>
            <Database size={15} />
            Destination to verify
          </span>
          <div>
            <strong>{choice.flow.at(-1)}</strong>
            <small>Preserve the decision, source and audit record</small>
          </div>
        </div>
      </div>
      {products.length > 0 && (
        <p>
          Products recorded on the case · {products.join(', ')}. Reconcile these with the proposed components
          before delivery.
        </p>
      )}
      <div className="pd-checks">
        <div>
          <strong>Recorded controls</strong>
          <p>{plan.controls.join(' · ') || 'No controls recorded.'}</p>
        </div>
        <div>
          <strong>Checks proposed for review</strong>
          <p>{plan.controlPrompts.join(' · ') || 'Confirm which controls apply.'}</p>
        </div>
        <div>
          <strong>Prerequisites</strong>
          <p>{plan.prerequisites.join(' · ') || 'Source access, identity and permissions to confirm.'}</p>
        </div>
      </div>
    </figure>
  )
}

export function ProcessDiagrams({
  item,
  activities,
  profile,
  report = false,
}: {
  item: DiagramCase
  activities?: string[]
  profile?: DiagramProfile
  report?: boolean
}) {
  const plan = processDiagrams(item, activities, profile)
  const deferred = item.status === 'deferred' || item.latestDecision === 'defer'
  return (
    <section className="pd-root" aria-label={'Process and solution diagrams for ' + item.title}>
      {report && !deferred && <OptionComparison plan={plan} />}
      {deferred ? <p className="pd-gap">Decision deferred. The current process is shown for reference.</p> : <div className="pd-explain">
        <strong>
          {plan.comparison.selectedId && plan.choice.id === plan.comparison.selectedId
            ? 'Recorded choice'
            : 'Proposed option'}{' '}
          · {plan.choice.label}
        </strong>
        <p>
          {plan.comparison.selectedId && plan.comparison.selectedId !== plan.comparison.recommendedId
            ? 'The recorded option differs from the automated suggestion. '
            : ''}
          {plan.comparison.reason}
        </p>
        <p>{plan.choice.fit}</p>
      </div>}
      {item.description && (
        <p>
          <strong>Problem</strong> · {item.description}
        </p>
      )}
      <section>
        {plan.current.length ? (
          <>
            <WorkflowLanes title="Current process · linked activities" steps={plan.current} />
            <p>
              Steps follow the saved sequence. Confirm the order, lane assignments and possible sources of delay with the process owner.
            </p>
          </>
        ) : (
          <p className="pd-gap">
            Current process unavailable. Link the process and its activities to establish the baseline.
          </p>
        )}
        {deferred ? null : plan.unchanged ? (
          <p className="pd-gap">Retain the current process. No new deployment or architecture is proposed.</p>
        ) : (
          <WorkflowLanes title="Proposed process · for review" steps={plan.proposed} />
        )}
      </section>
      {item.desiredOutcome && (
        <p>
          <strong>Target outcome</strong> · {item.desiredOutcome}
        </p>
      )}
      {!plan.unchanged && <Architecture plan={plan} />}
    </section>
  )
}
