import { reviewFindings, formatDisputeValue } from '../../../server/lib/financial-disputes'
import { useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import {
  calculateOpportunityValue,
  calculateOperationalValue,
  operationalFormula,
  readFinancialModel,
  readOperationalDrivers,
  requiresStrategicJustification,
} from '../../../server/lib/opportunity-value'
import type { ProductionOpportunity, ValidationRecord } from '../types'
import {
  applyRangeProposal,
  changeInput,
  financialFields,
  operationalDraft,
  operationalFields,
  priorityScores,
  rangeProposal,
  rangeRows,
  unorderedRanges,
} from './reviewInputs'
import { timeSavingSuggestion, valueGaps } from './editorFields'
import './assumptionReview.css'

type DraftProps = {
  draft: ProductionOpportunity
  setDraft: Dispatch<SetStateAction<ProductionOpportunity>>
  canEdit: boolean
}
type ReviewProps = DraftProps & {
  members: { id: string; displayName: string; email: string }[]
  validations: ValidationRecord[]
  presets: Record<string, { id: string; name: string; valueFormula: string }>
  openSolution: () => void
  openEvidence: () => void
}

export function PriorityInputs({ draft, setDraft, canEdit }: DraftProps) {
  return (
    <div className="production-form-grid production-score-grid">
      {draft.weightedScore != null && (
        <span className="review-weight">
          Editing an individual score clears the old weighted total of {draft.weightedScore}.
        </span>
      )}
      {priorityScores.map(([key, label]) => (
        <label key={key}>
          {label} score
          <input
            type="number"
            min="1"
            max="5"
            placeholder="1–5"
            disabled={!canEdit}
            value={draft[key] ?? ''}
            onChange={(e) => {
              const value = e.target.value
              setDraft((current) => {
                const score = value === '' ? null : Number(value)
                return score === current[key] ? current : { ...current, [key]: score, weightedScore: null }
              })
            }}
          />
        </label>
      ))}
    </div>
  )
}

const amount = (value: number | null, unit = '') =>
  value == null
    ? 'Unknown'
    : (value.toLocaleString('en-GB', { maximumFractionDigits: 2 }) + ' ' + unit).trim()

export function AssumptionReview({
  draft,
  setDraft,
  members,
  canEdit,
  validations,
  presets,
  openSolution,
  openEvidence,
}: ReviewProps) {
  const set = <K extends keyof ProductionOpportunity>(key: K, value: ProductionOpportunity[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))
  // Keep a mistyped number visible and let native validity block submission.
  // Calculations continue to use the last valid draft until corrected.
  const [invalidEntries, setInvalidEntries] = useState<Partial<Record<string, string>>>({})
  const [spread, setSpread] = useState<number | null>(null)
  const proposal = rangeProposal(draft, spread)
  const invalid = unorderedRanges(draft)
  const linked = useMemo(
    () => validations.filter((item) => item.opportunityId === draft.id && item.subjectType !== 'decision'),
    [draft.id, validations],
  )
  const findings = useMemo(() => reviewFindings(draft, linked), [draft, linked])
  const inputs = draft.valueDriverInputs
  const labour = readOperationalDrivers(inputs)
  const model = readFinancialModel(inputs)
  const usingDrivers = inputs?.useOperationalValue === true
  const capacity = calculateOperationalValue(labour)
  const calculation = calculateOpportunityValue(draft)
  const suggestion =
    labour.automationRate == null && !findings.candidates.some((item) => item.key === 'automationRate')
      ? timeSavingSuggestion(linked)
      : null
  const gaps = valueGaps(draft)
  const missingEnds = rangeRows.some(
    ([, lo, base, hi]) => draft[base] != null && (draft[lo] == null || draft[hi] == null),
  )
  const showLabour = usingDrivers || Object.values(labour).some((n) => n != null) || !!suggestion
  const changeDrivers = (updates: Record<string, unknown>) =>
    setDraft((current) => operationalDraft(current, { ...current.valueDriverInputs, ...updates }))
  const field = ([key, label]: (typeof operationalFields)[number] | (typeof financialFields)[number]) => {
    const percent = label.endsWith('%')
    const value =
      key in labour ? labour[key as keyof typeof labour] : model?.[key as keyof NonNullable<typeof model>]
    const conflict = findings.conflicts.includes(key)
    return (
      <label key={key} className={conflict ? 'review-conflict' : ''}>
        <span>
          {label}
          {conflict && <small> · Disputed</small>}
        </span>
        <input
          type="number"
          aria-label={label}
          min="0"
          max={percent ? 100 : key === 'monthsBeforeBenefits' ? 120 : undefined}
          step="any"
          placeholder="Unknown"
          disabled={!canEdit}
          value={
            invalidEntries[key] ?? (value == null ? '' : percent ? Number((value * 100).toFixed(8)) : value)
          }
          onChange={(e) => {
            const entered = e.target.value
            const next = entered === '' ? null : Number(entered) / (percent ? 100 : 1)
            if (!e.target.validity.valid) {
              setInvalidEntries((current) => ({ ...current, [key]: entered }))
              return
            }
            if (key in invalidEntries)
              setInvalidEntries((current) => {
                const next = { ...current }
                delete next[key]
                return next
              })
            setDraft((current) => changeInput(current, key, next))
          }}
        />
      </label>
    )
  }
  const applyPreset = (id: string) => {
    const preset = presets[id]
    if (!preset) return
    setDraft((current) => ({
      ...current,
      valueFormula: current.valueFormula || preset.valueFormula,
      valueAssumptions: [
        ...current.valueAssumptions,
        `Methodology template ${preset.id}. Confirm volume, time, labour rate, adoption and benefit allocation with the process owner.`,
      ],
      nextStep:
        current.nextStep ||
        'Validate the evidence, ranges and source before marking this opportunity as value validated.',
    }))
  }
  const labourInputs = (
    <>
      <div className="review-grid review-labour">{operationalFields.map(field)}</div>
      <p>
        Baseline <strong>{amount(capacity.annualHours, 'hours')}</strong> · Released{' '}
        <strong>{amount(capacity.releasedHours, 'hours')}</strong> · Capacity value{' '}
        <strong>{amount(capacity.capacityValue, draft.currency)}</strong> · Cashable{' '}
        <strong>{amount(capacity.grossCashableBenefit, draft.currency)}</strong>
      </p>
      <label className="review-switch">
        <input
          type="checkbox"
          checked={usingDrivers}
          disabled={!canEdit || (!usingDrivers && capacity.grossCashableBenefit === null)}
          onChange={(e) => changeDrivers({ useOperationalValue: e.target.checked })}
        />
        Use these inputs to calculate and replace the annual estimate, base benefit, hours and formula.
      </label>
    </>
  )
  return (
    <section
      className="assumption-review"
      aria-label="Financial assumption review"
      data-editor-field="review"
      tabIndex={-1}
    >
      <div className="review-heading">
        <h2>Financial assumption review</h2>
        <button className="text-button" type="button" onClick={openSolution}>
          Review solution
        </button>
      </div>
      {Object.keys(invalidEntries).length > 0 && (
        <p role="alert" className="editor-missing">
          Correct the highlighted figures before saving. The preview uses the last valid values.
        </p>
      )}
      {gaps.length > 0 && (
        <p className="editor-missing">
          <strong>Still needed</strong> · {gaps.join(', ')}
        </p>
      )}
      {findings.conflicts.length > 0 && (
        <div className="editor-missing">
          <strong>
            Check {findings.conflicts.length} {findings.conflicts.length === 1 ? 'figure' : 'figures'} against
            the evidence.
          </strong>{' '}
          {findings.disputes.map((dispute) => (
            <details key={dispute.validationId}>
              <summary>{dispute.sourceReference} · Compare with this draft</summary>
              <p>“{dispute.quote}”</p>
              <ul>
                {dispute.changes.map((change) => (
                  <li key={change.field}>
                    {change.label} · {formatDisputeValue(change.saved, change.unit)} →{' '}
                    {change.proposed === null
                      ? 'Needs clarification'
                      : formatDisputeValue(change.proposed, change.unit)}
                  </li>
                ))}
              </ul>
              {dispute.status === 'conflicting' && (
                <p>
                  Year one net · {amount(dispute.before.firstYearNet, dispute.currency)} →{' '}
                  {amount(dispute.after.firstYearNet, dispute.currency)}
                </p>
              )}
            </details>
          ))}
          <button type="button" className="text-button" onClick={openEvidence}>
            Review disputed figures
          </button>
        </div>
      )}
      {findings.applied.length > 0 && (
        <button
          type="button"
          className="secondary-button"
          disabled={!canEdit}
          onClick={() =>
            setDraft((current) =>
              operationalDraft(
                {
                  ...current,
                  investmentRequiredBase: findings.investment ?? current.investmentRequiredBase,
                  valueSource:
                    current.valueSource ||
                    [...new Set(findings.applied.map((item) => item.reference).filter(Boolean))]
                      .join(', ')
                      .slice(0, 1000),
                },
                findings.inputs,
              ),
            )
          }
        >
          Use {findings.applied.length} unambiguous inputs in this draft
        </button>
      )}
      {!!findings.candidates.length && (
        <details>
          <summary>Inspect {findings.candidates.length} figures in linked evidence</summary>
          <ul>
            {findings.candidates.map((item, i) => (
              <li key={i}>
                {item.reference || 'Linked response'} · “{item.quote}” →{' '}
                {item.unit === 'fraction' ? amount(item.value * 100) + '%' : amount(item.value, item.unit)}
                {findings.conflicts.includes(item.key) && <strong> · Check against the draft</strong>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {suggestion && (
        <div className="editor-missing">
          <strong>
            “{suggestion.quote}” · {suggestion.reference || 'Linked response'}
          </strong>
          <p>
            Use this percentage only if it applies to eligible work. Enter zero exceptions only if no items
            are excluded.
          </p>
          <button
            type="button"
            className="secondary-button"
            disabled={!canEdit}
            onClick={() =>
              setDraft((current) =>
                operationalDraft(
                  {
                    ...current,
                    valueAssumptions: [
                      ...current.valueAssumptions,
                      'Applied “' +
                        suggestion.quote +
                        '” to eligible work as a consultant assumption. Confirm with the process owner.',
                    ],
                  },
                  {
                    ...inputs,
                    operationalDrivers: { ...labour, automationRate: suggestion.value },
                    driverSources: {
                      ...((inputs?.driverSources as Record<string, unknown>) ?? {}),
                      automationRate: { ...suggestion, assumption: true },
                    },
                  },
                ),
              )
            }
          >
            Use {Number((suggestion.value * 100).toFixed(4))}% for eligible work
          </button>
        </div>
      )}
      <div className="review-block" data-editor-field="drivers">
        {showLabour ? (
          <>
            <h3>Labour and cash savings</h3>
            {labourInputs}
          </>
        ) : (
          <details>
            <summary>Model labour capacity and cash savings</summary>
            {labourInputs}
          </details>
        )}
      </div>
      <div className="review-block" data-editor-field="financialModel">
        <h3>Operating costs and benefit timing</h3>
        <div className="review-grid review-costs">{financialFields.map(field)}</div>
        <p>
          Running costs start immediately. Apply adoption and allocation once, after calculating the full
          annual benefit.
        </p>
      </div>
      <div className="review-block" data-editor-field="value">
        <h3>Benefit and investment ranges · {draft.currency}</h3>
        {rangeRows.map(([name, ...keys]) => (
          <div key={name} className="review-grid review-range">
            {keys.map((key, i) => {
              const label = name + ' · ' + ['low', 'base', 'high'][i]
              const calculated = key === 'annualValueBase' && usingDrivers
              const disputed = key === 'investmentRequiredBase' && findings.conflicts.includes(key)
              return (
                <label key={key} className={disputed ? 'review-conflict' : ''}>
                  <span>
                    {label}
                    {calculated && <small> · Calculated</small>}
                    {disputed && <small> · Disputed</small>}
                  </span>
                  <input
                    type="number"
                    aria-label={label}
                    min="0"
                    step="any"
                    disabled={!canEdit}
                    readOnly={calculated}
                    placeholder="Unknown"
                    value={draft[key] ?? ''}
                    onChange={(e) => set(key, e.target.value === '' ? null : Number(e.target.value))}
                  />
                </label>
              )
            })}
          </div>
        ))}
        {invalid.length > 0 && (
          <p role="alert" className="editor-missing">
            {invalid.join(' and ')} must run from low to base to high. Fix the order or clear a limit before
            saving.
          </p>
        )}
        {canEdit && missingEnds && !invalid.length && (
          <div className="review-range-tool">
            <label>
              Illustrative range ± %
              <input
                type="number"
                min="0"
                max="100"
                step="any"
                placeholder="Enter a spread"
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    if (proposal) {
                      setDraft((current) => applyRangeProposal(current, spread))
                      setSpread(null)
                    }
                  }
                }}
                value={spread ?? ''}
                onChange={(e) => setSpread(e.target.value === '' ? null : Number(e.target.value))}
              />
            </label>
            <p>
              {proposal
                ? proposal.notes.join(' · ')
                : 'Choose a sensitivity to estimate missing limits only. Saved as a consultant assumption.'}
            </p>
            <button
              type="button"
              className="secondary-button"
              disabled={!proposal}
              onClick={() => {
                setDraft((current) => applyRangeProposal(current, spread))
                setSpread(null)
              }}
            >
              Fill missing limits
            </button>
          </div>
        )}
        <div className="review-grid review-range review-outcomes" aria-label="First year net return">
          {(['low', 'base', 'high'] as const).map((key, index) => (
            <div key={key}>
              Year one · {['downside', 'base', 'upside'][index]}
              <strong>
                {invalid.length && key !== 'base'
                  ? 'Check range'
                  : amount(calculation.netValueRange[key], draft.currency)}
              </strong>
            </div>
          ))}
        </div>
        <details
          open={
            !!(
              inputs?.benefitPool ||
              (draft.annualValueBase == null && draft.annualValue != null) ||
              (draft.investmentRequiredBase == null && draft.investmentRequired != null)
            )
          }
        >
          <summary>Shared benefit pool, point estimates and hours saved</summary>
          <label>
            Shared benefit pool (optional)
            <input
              maxLength={120}
              value={typeof inputs?.benefitPool === 'string' ? inputs.benefitPool : ''}
              disabled={!canEdit}
              placeholder="Use the same pool name for cases sharing benefits"
              onChange={(e) => set('valueDriverInputs', { ...inputs, benefitPool: e.target.value })}
            />
          </label>
          <p>
            Attested shares in a pool cannot exceed 100%. A point estimate is used only when all three range
            fields are blank.
          </p>
          <div className="review-grid review-range">
            {(
              [
                ['annualValue', 'Annual value'],
                ['investmentRequired', 'Investment required'],
                ['annualHoursSaved', 'Hours saved / year'],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={draft[key] ?? ''}
                  disabled={!canEdit || (key !== 'investmentRequired' && usingDrivers)}
                  onChange={(e) => set(key, e.target.value === '' ? null : Number(e.target.value))}
                />
              </label>
            ))}
          </div>
        </details>
      </div>
      <div className="review-block" data-editor-field="sources">
        <h3>Evidence and assumptions</h3>
        <div className="review-grid review-sources">
          <label>
            Value source
            <input
              value={draft.valueSource ?? ''}
              maxLength={1000}
              disabled={!canEdit}
              onChange={(e) => set('valueSource', e.target.value)}
              placeholder="Record the source of the figures"
            />
          </label>
          <label>
            Value confidence
            <select
              value={draft.valueConfidence}
              onChange={(e) =>
                set('valueConfidence', e.target.value as ProductionOpportunity['valueConfidence'])
              }
              disabled={!canEdit}
            >
              <option value="unvalidated">Unvalidated</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </label>
        </div>
        {usingDrivers ? (
          <p>
            <strong>Value formula</strong> · {operationalFormula}
          </p>
        ) : (
          <>
            <label>
              Value formula
              <input
                maxLength={2000}
                value={draft.valueFormula ?? ''}
                disabled={!canEdit}
                onChange={(e) => set('valueFormula', e.target.value)}
              />
            </label>
            {!draft.valueFormula && (
              <label>
                Financial calculation preset
                <select defaultValue="" disabled={!canEdit} onChange={(e) => applyPreset(e.target.value)}>
                  <option value="">Choose a calculation method…</option>
                  {Object.values(presets).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        <label>
          Value assumptions
          <textarea
            value={draft.valueAssumptions.join('\n')}
            onChange={(e) => set('valueAssumptions', e.target.value.split('\n'))}
            rows={3}
            disabled={!canEdit}
            placeholder="One assumption per line. Explain ranges, estimates and exclusions."
          />
        </label>
        {requiresStrategicJustification(draft) && (
          <label data-editor-field="strategicJustification">
            Strategic justification for a loss or no payback
            <small>
              Explain the nonfinancial case and the conditions for stopping the pilot before approval.
            </small>
            <textarea
              maxLength={2000}
              rows={3}
              disabled={!canEdit}
              value={typeof inputs?.strategicJustification === 'string' ? inputs.strategicJustification : ''}
              onChange={(e) =>
                set('valueDriverInputs', { ...inputs, strategicJustification: e.target.value })
              }
            />
          </label>
        )}
      </div>
      <div className="review-block" data-editor-field="owner">
        <h3>Ownership and priority</h3>
        <div className="review-grid review-sources">
          <label>
            Accountable owner
            <select
              value={draft.ownerUserId ?? ''}
              disabled={!canEdit}
              onChange={(e) => set('ownerUserId', e.target.value || null)}
            >
              <option value="">Owner to assign</option>
              {draft.ownerUserId && !members.some((m) => m.id === draft.ownerUserId) && (
                <option value={draft.ownerUserId}>Current owner</option>
              )}
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} · {m.email}
                </option>
              ))}
            </select>
          </label>
          <label>
            Priority band
            <select
              value={draft.priorityBand}
              disabled={!canEdit}
              onChange={(e) => set('priorityBand', e.target.value as ProductionOpportunity['priorityBand'])}
            >
              <option value="unscored">Unscored</option>
              <option value="now">Now</option>
              <option value="next">Next</option>
              <option value="later">Later</option>
              <option value="do_not_pursue">Do not pursue</option>
            </select>
          </label>
        </div>
        <PriorityInputs draft={draft} setDraft={setDraft} canEdit={canEdit} />
        <label>
          Reason for priority scores
          <textarea
            rows={2}
            disabled={!canEdit}
            maxLength={3000}
            value={draft.scoreRationale ?? ''}
            onChange={(e) => set('scoreRationale', e.target.value)}
            placeholder="Explain your scores for the reviewer."
          />
        </label>
      </div>
    </section>
  )
}
