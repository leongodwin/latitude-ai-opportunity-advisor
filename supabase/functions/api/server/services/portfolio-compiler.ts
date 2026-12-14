import type { AcceleratorProposalInput } from './accelerators.ts'
import { calculateOpportunityValue, calculateOperationalValue, operationalFormula, proposeOperationalDrivers } from '../lib/opportunity-value.ts'

export interface PortfolioCompilerOpportunity {
  id: string
  title: string
  status: string
  valueConfidence: 'unvalidated' | 'low' | 'medium' | 'high'
  solutionConfidence: 'unvalidated' | 'low' | 'medium' | 'high'
  valueAssumptions: string[]
  valueSource: string
  valueFormula?: string
  currency?: string
  valueDriverInputs?: Record<string, unknown>
  annualValue?: number | null
  investmentRequired?: number | null
  annualValueLow: number | null
  annualValueBase: number | null
  annualValueHigh: number | null
  investmentRequiredLow: number | null
  investmentRequiredBase: number | null
  investmentRequiredHigh: number | null
  annualHoursSaved: number | null
  paybackMonths: number | null
  nextStep: string
  version: number
}

export interface PortfolioCompilerValidation {
  id: string
  opportunityId: string | null
  response: string
  question: string
  sourceReference: string
  sourceArtifactId: string | null
  confidence: 'unverified' | 'low' | 'medium' | 'high'
  outcome: string
  status: string
}

export interface PortfolioCompilerNumericClaim {
  id: string
  opportunityId: string | null
  fieldPath: string
  claimedValue: number
  lowerBound: number | null
  upperBound: number | null
  unit: string
  validationStatus: 'pending' | 'confirmed' | 'rejected'
  version?: number
}

const confirmedValidation = (item: Pick<PortfolioCompilerValidation, 'status' | 'outcome'>) =>
  item.status === 'validated' || item.outcome === 'confirmed'

function distinct(values: string[]) {
  return [...new Set(values.filter(Boolean))]
}

function averageConfidence(values: PortfolioCompilerValidation[]) {
  const score = values.reduce((total, item) => total + (
    item.confidence === 'high' ? 3 : item.confidence === 'medium' ? 2 : item.confidence === 'low' ? 1 : 0
  ), 0)
  const average = values.length ? score / values.length : 0
  if (average >= 2.4) return 'high'
  if (average >= 1.2) return 'medium'
  return 'low'
}

function claimForField(
  claims: PortfolioCompilerNumericClaim[],
  matcher: RegExp,
) {
  const matched = claims.filter((claim) =>
    claim.validationStatus !== 'rejected'
    && claim.claimedValue >= 0
    && matcher.test(claim.fieldPath),
  )
  if (new Set(matched.map(item => item.claimedValue)).size > 1) return null
  return matched.find(item => item.validationStatus === 'confirmed') ?? matched[0] ?? null
}

function claimQuote(claim: PortfolioCompilerNumericClaim) {
  return `${claim.fieldPath}: ${claim.claimedValue}${claim.unit ? ` ${claim.unit}` : ''}`
}

function claimProvenance(claim: PortfolioCompilerNumericClaim) {
  return {
    numericClaimId: claim.id,
    numericClaimVersion: claim.version ?? null,
    numericClaimStatus: claim.validationStatus,
    provisional: claim.validationStatus !== 'confirmed',
    unit: claim.unit || null,
    lowerBound: claim.lowerBound,
    upperBound: claim.upperBound,
  }
}

export function compilePortfolioFieldProposals(args: {
  opportunities: PortfolioCompilerOpportunity[]
  validations: PortfolioCompilerValidation[]
  numericClaims: PortfolioCompilerNumericClaim[]
}) {
  const proposals: AcceleratorProposalInput[] = []
  for (const opportunity of args.opportunities) {
    const linkedValidations = args.validations.filter((validation) => validation.opportunityId === opportunity.id
      && validation.status !== 'superseded' && !['rejected', 'not_applicable'].includes(validation.outcome))
    if (!linkedValidations.length) continue
    const confirmed = linkedValidations.filter(confirmedValidation)
    const referenceLabels = distinct(linkedValidations.flatMap((validation) => [
      validation.sourceReference,
      validation.sourceArtifactId ?? '',
    ]))
    const assumptions = distinct(confirmed.map((validation) =>
      validation.question
        ? `${validation.question}: ${validation.response}`
        : validation.response,
    )).slice(0, 4)
    const nextStep = !confirmed.length
      ? `Review and confirm source-backed evidence for ${opportunity.title}.`
      : `Review compiled evidence-backed field updates for ${opportunity.title}.`

    const claimSet = args.numericClaims.filter((claim) => claim.opportunityId === opportunity.id)
    const confirmedClaims = claimSet.filter((claim) => claim.validationStatus === 'confirmed')
    const pendingClaims = claimSet.filter((claim) => claim.validationStatus === 'pending')
    const monetaryClaims = claimSet.filter(claim => !opportunity.currency
      || claim.unit.match(/^[A-Za-z]{3}(?=$|\/|\s)/)?.[0]?.toUpperCase() === opportunity.currency)
    const annualLow = claimForField(monetaryClaims, /(?:^|\.)annualValueLow$/i)
    const annualBase = claimForField(monetaryClaims, /(?:^|\.)annualValue(?:Base)?$/i)
    const annualHigh = claimForField(monetaryClaims, /(?:^|\.)annualValueHigh$/i)
    const investLow = claimForField(monetaryClaims, /(?:^|\.)investmentRequiredLow$/i)
    const investBase = claimForField(monetaryClaims, /(?:^|\.)investmentRequired(?:Base)?$/i)
    const investHigh = claimForField(monetaryClaims, /(?:^|\.)investmentRequiredHigh$/i)
    const hours = claimForField(claimSet, /(?:^|\.)annualHoursSaved$/i)

    const proposedChanges: Record<string, unknown> = {}
    const fields: NonNullable<AcceleratorProposalInput['fields']> = []
    const addField = (
      fieldPath: string,
      proposedValue: unknown,
      confidence: 'low' | 'medium' | 'high',
      sourceQuote: string,
      sourceArtifactId: string | null,
      sourceValidationId: string | null,
      provenance: Record<string, unknown> = {},
    ) => {
      proposedChanges[fieldPath] = proposedValue
      fields.push({
        fieldPath,
        proposedValue,
        confidence,
        sourceArtifactId,
        sourceValidationId,
        sourceQuote,
        provenance: {
          opportunityId: opportunity.id,
          compiled: true,
          ...provenance,
        },
      })
    }

    if (referenceLabels.length) {
      const valueSource = referenceLabels.join('; ')
      if (valueSource !== opportunity.valueSource) {
        addField(
          'valueSource',
          valueSource,
          averageConfidence(linkedValidations),
          confirmed[0]?.response ?? linkedValidations[0]?.response ?? 'Compiled from linked evidence references.',
          confirmed[0]?.sourceArtifactId ?? linkedValidations[0]?.sourceArtifactId ?? null,
          confirmed[0]?.id ?? linkedValidations[0]?.id ?? null,
        )
      }
    }

    if (assumptions.length && JSON.stringify(assumptions) !== JSON.stringify(opportunity.valueAssumptions)) {
      addField(
        'valueAssumptions',
        assumptions,
        averageConfidence(confirmed.length ? confirmed : linkedValidations),
        assumptions[0] ?? 'Compiled from linked evidence.',
        confirmed[0]?.sourceArtifactId ?? linkedValidations[0]?.sourceArtifactId ?? null,
        confirmed[0]?.id ?? linkedValidations[0]?.id ?? null,
      )
    }

    const compiledValueConfidence = confirmed.length >= 2
      ? 'high'
      : confirmed.length >= 1 || linkedValidations.length >= 2
        ? 'medium'
        : 'low'
    if (compiledValueConfidence !== opportunity.valueConfidence) {
      addField(
        'valueConfidence',
        compiledValueConfidence,
        compiledValueConfidence,
        confirmed[0]?.response ?? linkedValidations[0]?.response ?? 'Derived from linked evidence coverage.',
        confirmed[0]?.sourceArtifactId ?? linkedValidations[0]?.sourceArtifactId ?? null,
        confirmed[0]?.id ?? linkedValidations[0]?.id ?? null,
      )
    }

    const compiledSolutionConfidence = confirmed.length >= 2 ? 'medium' : linkedValidations.length ? 'low' : 'unvalidated'
    if (compiledSolutionConfidence !== opportunity.solutionConfidence) {
      addField(
        'solutionConfidence',
        compiledSolutionConfidence,
        compiledSolutionConfidence === 'medium' ? 'medium' : 'low',
        confirmed[0]?.response ?? linkedValidations[0]?.response ?? 'Derived from linked evidence coverage.',
        confirmed[0]?.sourceArtifactId ?? linkedValidations[0]?.sourceArtifactId ?? null,
        confirmed[0]?.id ?? linkedValidations[0]?.id ?? null,
      )
    }

    if (annualLow && annualLow.claimedValue !== opportunity.annualValueLow) {
      addField('annualValueLow', annualLow.claimedValue, annualLow.validationStatus === 'confirmed' ? 'high' : 'medium', claimQuote(annualLow), null, null, claimProvenance(annualLow))
    }
    if (!opportunity.valueDriverInputs?.useOperationalValue && annualBase && annualBase.claimedValue !== opportunity.annualValueBase) {
      addField('annualValueBase', annualBase.claimedValue, annualBase.validationStatus === 'confirmed' ? 'high' : 'medium', claimQuote(annualBase), null, null, claimProvenance(annualBase))
    }
    if (annualHigh && annualHigh.claimedValue !== opportunity.annualValueHigh) {
      addField('annualValueHigh', annualHigh.claimedValue, annualHigh.validationStatus === 'confirmed' ? 'high' : 'medium', claimQuote(annualHigh), null, null, claimProvenance(annualHigh))
    }
    if (investLow && investLow.claimedValue !== opportunity.investmentRequiredLow) {
      addField('investmentRequiredLow', investLow.claimedValue, investLow.validationStatus === 'confirmed' ? 'high' : 'medium', claimQuote(investLow), null, null, claimProvenance(investLow))
    }
    if (investBase && investBase.claimedValue !== opportunity.investmentRequiredBase) {
      addField('investmentRequiredBase', investBase.claimedValue, investBase.validationStatus === 'confirmed' ? 'high' : 'medium', claimQuote(investBase), null, null, claimProvenance(investBase))
    }
    if (investHigh && investHigh.claimedValue !== opportunity.investmentRequiredHigh) {
      addField('investmentRequiredHigh', investHigh.claimedValue, investHigh.validationStatus === 'confirmed' ? 'high' : 'medium', claimQuote(investHigh), null, null, claimProvenance(investHigh))
    }
    if (!opportunity.valueDriverInputs?.useOperationalValue && hours && hours.claimedValue !== opportunity.annualHoursSaved) {
      addField('annualHoursSaved', hours.claimedValue, hours.validationStatus === 'confirmed' ? 'high' : 'medium', claimQuote(hours), null, null, claimProvenance(hours))
    }

    const extraction = proposeOperationalDrivers(opportunity, linkedValidations)
    const drivers = extraction.applied.filter(item => item.key !== 'investmentRequiredBase')
    const investment = extraction.applied.find(item => item.key === 'investmentRequiredBase')
    if (investment && !investBase) {
      addField('investmentRequiredBase', investment.value, 'low', investment.quote,
        investment.sourceArtifactId, investment.validationId, { provisional: true, unit: investment.unit })
    }
    if (drivers.length) {
      const first = drivers[0]
      const result = calculateOperationalValue(extraction.inputs.operationalDrivers)
      const shouldLink = opportunity.valueDriverInputs?.useOperationalValue === true ||
        (result.grossCashableBenefit !== null && !annualBase && !hours && !extraction.conflicts.length &&
          opportunity.annualValueBase == null && opportunity.annualValue == null && opportunity.annualHoursSaved === null &&
          !opportunity.valueFormula)
      const driverInputs = shouldLink ? { ...extraction.inputs, useOperationalValue: true } : extraction.inputs
      addField('valueDriverInputs', driverInputs, 'low', first.quote, first.sourceArtifactId, first.validationId,
        { provisional: true, sources: drivers })
      if (shouldLink) {
        const derivations = {
          annualHoursSaved: result.releasedHours,
          annualValueBase: result.grossCashableBenefit,
          annualValue: result.grossCashableBenefit,
          valueFormula: operationalFormula,
        }
        for (const key of Object.keys(derivations) as Array<keyof typeof derivations>) {
          if (derivations[key] === opportunity[key]) continue
          addField(key, derivations[key], 'low', first.quote, first.sourceArtifactId, first.validationId,
            { provisional: true, formula: operationalFormula, sources: drivers })
        }
      }
    }
    const calculation = calculateOpportunityValue({ ...opportunity, ...proposedChanges })
    const proposedPayback = calculation.paybackMonths
    if (proposedPayback !== opportunity.paybackMonths) {
      addField(
        'paybackMonths',
        proposedPayback,
        'low',
        calculation.financialModel
          ? 'Uses annual benefit, adoption, allocation, start delay, operating cost and investment. Missing inputs or non-positive net benefit leave payback unknown.'
          : 'Legacy gross payback using investment and annual benefit. Confirm costs and benefit realisation before relying on it.',
        null,
        null,
        {
          derivedFromNumericClaimIds: [annualBase?.id, investBase?.id].filter(Boolean),
          provisional: true,
          missingInputs: calculation.missingInputs,
        },
      )
    }

    if (nextStep !== opportunity.nextStep) {
      addField(
        'nextStep',
        nextStep,
        confirmed.length ? 'medium' : 'low',
        confirmed[0]?.response ?? linkedValidations[0]?.response ?? nextStep,
        confirmed[0]?.sourceArtifactId ?? linkedValidations[0]?.sourceArtifactId ?? null,
        confirmed[0]?.id ?? linkedValidations[0]?.id ?? null,
      )
    }

    if (!Object.keys(proposedChanges).length) continue
    proposals.push({
      kind: 'portfolio_field',
      itemKey: `portfolio:${opportunity.id}`,
      title: `Compile evidence-backed fields for ${opportunity.title}`,
      summary: 'Review field-level updates compiled from linked evidence and numeric claims before applying them.',
      targetType: 'opportunity',
      targetId: opportunity.id,
      targetVersion: opportunity.version,
      operation: 'update',
      proposedChanges,
      metadata: {
        driverConflicts: extraction.conflicts,
        linkedEvidenceCount: linkedValidations.length,
        confirmedEvidenceCount: confirmed.length,
        confirmedNumericClaimCount: confirmedClaims.length,
        provisionalNumericClaimCount: pendingClaims.length,
        inputSeparation: {
          confirmedBacked: confirmed.map((validation) => validation.id),
          provisionalClaims: pendingClaims.map((claim) => claim.id),
        },
        hypotheses: confirmed.length || confirmedClaims.length
          ? []
          : ['No confirmed source-backed inputs are available yet; proposed changes are limited to review questions and provisional scenario fields.'],
      },
      group: {
        key: `case:${opportunity.id}`,
        role: 'portfolio',
        strategy: 'single',
        companionKey: `portfolio:${opportunity.id}`,
      },
      fields,
    })
  }
  return proposals
}
