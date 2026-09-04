import type { AcceleratorProposalInput } from './accelerators'

export interface PortfolioCompilerOpportunity {
  id: string
  title: string
  status: string
  valueConfidence: 'unvalidated' | 'low' | 'medium' | 'high'
  solutionConfidence: 'unvalidated' | 'low' | 'medium' | 'high'
  valueAssumptions: string[]
  valueSource: string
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

function paybackMonths(annualValueBase: number | null, investmentRequiredBase: number | null) {
  if (annualValueBase === null || investmentRequiredBase === null || annualValueBase <= 0) {
    return null
  }
  return Math.round((investmentRequiredBase / annualValueBase) * 12 * 100) / 100
}

function claimForField(
  claims: PortfolioCompilerNumericClaim[],
  matcher: RegExp,
) {
  return claims.find((claim) =>
    claim.validationStatus !== 'rejected'
    && matcher.test(claim.fieldPath),
  ) ?? null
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
    const linkedValidations = args.validations.filter((validation) => validation.opportunityId === opportunity.id)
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
    const annualLow = claimForField(claimSet, /annual.*low/i)
    const annualBase = claimForField(claimSet, /annual.*(base|value)$/i) ?? claimForField(claimSet, /annual.*value/i)
    const annualHigh = claimForField(claimSet, /annual.*high/i)
    const investLow = claimForField(claimSet, /investment.*low/i)
    const investBase = claimForField(claimSet, /investment.*(base|required)$/i) ?? claimForField(claimSet, /investment/i)
    const investHigh = claimForField(claimSet, /investment.*high/i)
    const hours = claimForField(claimSet, /hours/i)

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
    if (annualBase && annualBase.claimedValue !== opportunity.annualValueBase) {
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
    if (hours && hours.claimedValue !== opportunity.annualHoursSaved) {
      addField('annualHoursSaved', hours.claimedValue, hours.validationStatus === 'confirmed' ? 'high' : 'medium', claimQuote(hours), null, null, claimProvenance(hours))
    }

    const proposedPayback = paybackMonths(
      (proposedChanges.annualValueBase as number | undefined) ?? opportunity.annualValueBase,
      (proposedChanges.investmentRequiredBase as number | undefined) ?? opportunity.investmentRequiredBase,
    )
    if (proposedPayback !== null && proposedPayback !== opportunity.paybackMonths) {
      addField(
        'paybackMonths',
        proposedPayback,
        annualBase?.validationStatus === 'confirmed' && investBase?.validationStatus === 'confirmed' ? 'high' : 'medium',
        'Derived from compiled annual value base and investment base signals.',
        null,
        null,
        {
          derivedFromNumericClaimIds: [annualBase?.id, investBase?.id].filter(Boolean),
          provisional: annualBase?.validationStatus !== 'confirmed' || investBase?.validationStatus !== 'confirmed',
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
