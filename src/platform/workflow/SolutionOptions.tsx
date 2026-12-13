import { useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import {
  compareSolutionOptions,
  draftSolutionChoice,
  proposedSolutionFields,
  unmarkedRationale,
  type SolutionCase,
  type SolutionField,
  type SolutionFields,
  type SolutionId,
  type SolutionProfile,
} from '../../../server/lib/solution-options'
import './solutionOptions.css'

const fieldLabels: Record<SolutionField, string> = {
  microsoftSolutionArea: 'Solution area',
  microsoftCapability: 'Capability',
  microsoftProducts: 'Products',
  solutionArchitecture: 'Architecture',
  solutionPrerequisites: 'Prerequisites',
  solutionControls: 'Controls',
  licensingConsiderations: 'Licensing',
  implementationConsiderations: 'Implementation',
  pilotPlan: 'Pilot plan',
}

export function SolutionOptions({
  opportunity,
  profile,
  profileStatus,
  onChoose,
}: {
  opportunity: SolutionCase & Partial<SolutionFields>
  profile?: SolutionProfile | null
  profileStatus?: string
  onChoose?: (change: ReturnType<typeof draftSolutionChoice>) => void
}) {
  const { options, recommendedId, reason, selectedId, metric, context } = compareSolutionOptions(
    opportunity,
    profile,
  )
  const [preview, setPreview] = useState<SolutionId | null>(null)
  const [rationale, setRationale] = useState<string | null>(null)
  const [replace, setReplace] = useState<SolutionField[]>([])
  const active = options.find((item) => item.id === (preview ?? selectedId ?? recommendedId))!
  const proposed = proposedSolutionFields(active, metric)
  const existingFields = (Object.keys(proposed) as SolutionField[]).filter((key) => {
    const current = opportunity[key]
    return current?.length && JSON.stringify(current) !== JSON.stringify(proposed[key])
  })
  const suggestedRationale =
    active.id === recommendedId ? reason + ' ' + active.benefit : active.benefit + ' ' + active.prerequisite
  const original = unmarkedRationale(opportunity)
  const explanation = rationale ?? (original || suggestedRationale)
  const recommended = options.find((item) => item.id === recommendedId)!
  const chosen = options.find((item) => item.id === selectedId)
  const format = (value: string | string[] | undefined) =>
    Array.isArray(value) ? value.join(' · ') || 'No product proposed' : value

  return (
    <section className="solution-options" aria-label={`Solution options for ${opportunity.title}`}>
      <header>
        <strong>Compare six approaches</strong>
        <span>{chosen ? 'Selected · ' + chosen.label : 'Awaiting human choice'}</span>
      </header>
      <p>
        <strong>Explore {recommended.label.toLowerCase()} first.</strong> {reason}
      </p>
      <p>
        {opportunity.desiredOutcome || opportunity.title} · Suggested measure of change — {metric}.
      </p>
      {profileStatus && <small role="status">{profileStatus}</small>}
      <details>
        <summary>Technology and constraints used</summary>
        <p>
          {context.technology || 'No client technology recorded.'}{' '}
          {context.reference && ' · Shared source ' + context.reference}
        </p>
        <p>
          {context.constraints.join(' · ') || 'Check the client’s constraints before deciding.'}
          {context.constraintReference && ' · Shared source ' + context.constraintReference}
        </p>
        <small>
          These suggestions use recorded keywords and indicative complexity. Check permissions, licensing,
          actual delivery costs and suitability with the client.
        </small>
      </details>
      <div className="solution-comparison">
        {options.map((item) => (
          <div key={item.id} className={item.id === active.id ? 'is-preview' : ''}>
            <button
              type="button"
              aria-expanded={item.id === active.id}
              onClick={() => {
                setPreview(item.id)
                setRationale(null)
                setReplace([])
              }}
            >
              <span>
                <strong>{item.label}</strong>{' '}
                {item.id === selectedId && <Check size={15} aria-label="Selected" />}
                {item.id === recommendedId && <small>Suggested for review</small>}
              </span>
              <span>
                {item.complexity} complexity<small>{item.cost}</small>
              </span>
              <ChevronDown aria-hidden="true" size={15} />
            </button>
            <div className="solution-option-facts" hidden={item.id !== active.id}>
              <p>{item.approach}</p>
              <dl>
                {[
                  ['Potential benefit', item.benefit],
                  ['Feasibility', item.fit],
                  ['Prerequisite', item.prerequisite],
                  ['Main risk', item.risk],
                  ['Control', item.controls.join(' ')],
                  ['Cost checks', item.licensing],
                  ['Proposed flow', item.flow.join(' → ')],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        ))}
      </div>
      {onChoose && (
        <div className="solution-choice">
          <strong>Propose {active.label.toLowerCase()}</strong>
          <label>
            Decision rationale
            <textarea
              rows={3}
              maxLength={2950}
              value={explanation}
              onChange={(event) => setRationale(event.target.value)}
            />
          </label>
          {original && (
            <button type="button" className="text-button" onClick={() => setRationale(suggestedRationale)}>
              Use suggested wording instead
            </button>
          )}
          {!!existingFields.length && (
            <details open={active.id === 'none' || active.id === 'process'}>
              <summary>
                {existingFields.length - replace.length} existing fields will be kept. Check for incompatible
                details.
              </summary>
              <p>Choose which existing details to replace. Blank fields are filled automatically.</p>
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  setReplace(existingFields.every((key) => replace.includes(key)) ? [] : existingFields)
                }
              >
                {existingFields.every((key) => replace.includes(key))
                  ? 'Keep existing fields'
                  : 'Select all replacements'}
              </button>
              {existingFields.map((key) => (
                <label key={key} className="option-replace">
                  <input
                    type="checkbox"
                    checked={replace.includes(key)}
                    onChange={(event) =>
                      setReplace(
                        event.target.checked ? [...replace, key] : replace.filter((item) => item !== key),
                      )
                    }
                  />
                  <span>
                    Replace {fieldLabels[key].toLowerCase()}
                    <small>
                      {format(opportunity[key])} → {format(proposed[key])}
                    </small>
                  </span>
                </label>
              ))}
            </details>
          )}
          {active.id === 'none' && (
            <p>
              Choosing no intervention leaves the investment decision open. Update priority separately to
              exclude this case from portfolio totals.
            </p>
          )}
          <button
            type="button"
            className="secondary-button"
            disabled={explanation.trim().length < 8 || explanation.length > 2950}
            onClick={() => {
              onChoose(draftSolutionChoice(opportunity, active, metric, explanation, replace))
              setRationale(null)
              setReplace([])
            }}
          >
            Use {active.label.toLowerCase()} in draft
          </button>
          <small>
            Review the solution fields below, then save the opportunity. Changing approach reopens solution
            confidence. Approval, priority and financial validation are separate decisions.
          </small>
        </div>
      )}
    </section>
  )
}
