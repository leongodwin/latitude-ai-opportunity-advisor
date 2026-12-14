import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calculateOpportunityValue, projectCashFlow, calculatePortfolioPayback, calculateOperationalValue,
  extractOperationalDrivers, proposeOperationalDrivers, summariseBenefitPools, operationalValueMatches, operationalFormula,
  hasCompleteFinancialModel, hasAttestedFinancialModel, requiresStrategicJustification, hasStrategicJustification,
} from './opportunity-value'

const immediate = { financialModel: { annualRecurringCost: 0, adoptionRate: 1, benefitAllocation: 1, monthsBeforeBenefits: 0 } }

test('invoice interview yields exact original quotes, annualised labour and separate cash realisation', () => {
  const text = 'We process around 3,000 invoices a month. Each takes approximately eight minutes. Loaded hourly rate £25. Automation potential 75%, exceptions 10%, cashable share 20%.'
  const found = extractOperationalDrivers(text)
  assert.ok(found.every(item => text.includes(item.quote)))
  const drivers = Object.fromEntries(found.map(item => [item.key, item.value]))
  assert.deepEqual(calculateOperationalValue(drivers), {
    annualHours: 4800, releasedHours: 3240, capacityValue: 81000, grossCashableBenefit: 16200,
  })
  assert.equal(calculateOperationalValue({ ...drivers, cashableShare: null }).grossCashableBenefit, null)
  assert.equal(calculateOperationalValue({ ...drivers, cashableShare: 0 }).grossCashableBenefit, 0)
  assert.equal(calculateOperationalValue({ ...drivers, automationRate: 1.2 }).releasedHours, null)
})

test('extractor skips unsupported currencies, missing periods and invalid percentages', () => {
  const text = '10,000 invoices. Adoption rate 110%. £30/hour. Annual licensing cost £1,200. Implementation cost USD 42,000. Benefits start after 3 months.'
  assert.deepEqual(extractOperationalDrivers(text, 'USD').map(item => [item.key, item.value]), [
    ['investmentRequiredBase', 42000], ['monthsBeforeBenefits', 3],
  ])
  assert.deepEqual(extractOperationalDrivers(text, 'GBP').map(item => [item.key, item.value]), [
    ['hourlyRate', 30], ['annualRecurringCost', 1200], ['monthsBeforeBenefits', 3],
  ])
})

test('the proposed model leaves contradictory and rejected observations out and preserves manual rates', () => {
  const source = { id: 'id', response: '2,000 invoices per month. 8 minutes each. Adoption 60%.', status: 'open', outcome: 'review', sourceReference: 'Ops' }
  const { inputs, conflicts, applied } = proposeOperationalDrivers({ valueDriverInputs: {
    financialModel: { adoptionRate: 0.5 }, other: 'preserved',
  } }, [source, { ...source, response: '1,500 invoices per month' }, { ...source, response: '£30/hour', outcome: 'rejected' }])
  assert.deepEqual(conflicts.sort(), ['adoptionRate', 'annualVolume'])
  assert.equal(applied.length, 1)
  assert.equal(inputs.operationalDrivers.annualVolume, null)
  assert.equal(inputs.operationalDrivers.hourlyRate, null)
  assert.equal(inputs.operationalDrivers.minutesPerItem, 8)
  assert.equal(inputs.financialModel.adoptionRate, 0.5)
  assert.equal(inputs.driverSources.minutesPerItem.quote, '8 minutes each')
})

test('annual projection does not fall back to a legacy investment when the current range has no base', () => {
  assert.equal(projectCashFlow({ annualValue: 100, investmentRequired: 80, investmentRequiredLow: 10,
    valueDriverInputs: { financialModel: { annualRecurringCost: 0, adoptionRate: 1, benefitAllocation: 1, monthsBeforeBenefits: 0 } },
  }), null)
})

test('shared benefit pools flag duplicate claims, missing allocations and mixed currency', () => {
  const row = (benefitPool: string, benefitAllocation: number | null, currency = 'GBP') => ({
    currency, valueValidated: true, valueDriverInputs: { benefitPool, financialModel: { benefitAllocation } },
  })
  const [over, valid] = summariseBenefitPools([
    row('Finance AP', 0.7), row(' finance   AP ', 0.5), row('finance AP', null, 'USD'), row('', 0.5),
    row('Other', 0.3), row('other', 0.7),
  ])
  assert.equal(over.overAllocated, true)
  assert.equal(over.currencyMismatch, true)
  assert.equal(over.missing, 1)
  assert.equal(valid.overAllocated, false)
  assert.equal(valid.currencyMismatch, false)
  assert.equal(valid.attested, 1)
})

test('linked cashable savings cannot be edited independently of their labour model', () => {
  const linked = {
    valueDriverInputs: { useOperationalValue: true, operationalDrivers: {
      annualVolume: 60, minutesPerItem: 10, automationRate: 0.5, exceptionRate: 0, hourlyRate: 50, cashableShare: 0.25,
    } },
    annualHoursSaved: 5, annualValueBase: 62.5, annualValue: 62.5, valueFormula: operationalFormula,
  }
  assert.equal(operationalValueMatches(linked), true)
  assert.equal(operationalValueMatches({ ...linked, annualValue: 99 }), false)
})

test('calculates range values and confidence adjustment deterministically', () => {
  const result = calculateOpportunityValue({
    annualValueLow: 80,
    annualValueBase: 100,
    annualValueHigh: 140,
    investmentRequiredLow: 20,
    investmentRequiredBase: 40,
    investmentRequiredHigh: 70,
    valueConfidence: 'medium',
    valueDriverInputs: immediate,
  })
  assert.deepEqual(result.benefitRange, { low: 80, base: 100, high: 140 })
  assert.deepEqual(result.netValueRange, { low: 10, base: 60, high: 120 })
  assert.deepEqual(result.paybackMonthsRange, { low: 1.71, base: 4.8, high: 10.5 })
  assert.equal(result.confidenceAdjustedValue, 75)
})

test('partial ranges preserve unknowns even when legacy point fields exist', () => {
  const result = calculateOpportunityValue({ annualValue: 100, annualValueBase: 120, investmentRequired: 60, valueDriverInputs: immediate })
  assert.deepEqual(result.benefitRange, { low: null, base: 120, high: null })
  assert.deepEqual(result.netValueRange, { low: null, base: 60, high: null })
})

test('models recurring cost, adoption, allocation and delayed benefits consistently', () => {
  const inputs = {
    annualValue: 120_000, investmentRequired: 12_000,
    valueDriverInputs: { financialModel: { annualRecurringCost: 6_000, adoptionRate: 0.5, benefitAllocation: 0.5, monthsBeforeBenefits: 6 } },
  }
  const result = calculateOpportunityValue(inputs)
  assert.equal(result.annualNetBenefitRange.base, 24_000)
  assert.equal(result.netValue, -3_000)
  assert.equal(result.paybackMonths, 13.5)
  assert.deepEqual(projectCashFlow(inputs), [
    { year: 1, benefit: 15_000, cost: 18_000, net: -3_000 },
    { year: 2, benefit: 30_000, cost: 6_000, net: 24_000 },
    { year: 3, benefit: 30_000, cost: 6_000, net: 24_000 },
  ])
})

test('unknown operating costs stay unknown and explicit zero investment has zero payback', () => {
  const unknown = calculateOpportunityValue({ annualValue: 100, investmentRequired: 0,
    valueDriverInputs: { financialModel: { annualRecurringCost: null, adoptionRate: 1, benefitAllocation: 1, monthsBeforeBenefits: 0 } },
  })
  assert.equal(unknown.netValue, null)
  assert.equal(unknown.paybackMonths, null)
  assert.deepEqual(unknown.missingInputs, ['annualRecurringCost'])
  const zero = { annualValue: 100, investmentRequired: 0, valueDriverInputs: immediate }
  assert.equal(calculateOpportunityValue(zero).paybackMonths, 0)
  assert.equal(calculatePortfolioPayback([zero]).base, 0)
  assert.equal(calculateOpportunityValue({ ...zero, annualValue: 0 }).paybackMonths, null)
})

test('zero adoption and a delay beyond the first year retain losses without claiming payback', () => {
  const input = { annualValue: 100, investmentRequired: 50,
    valueDriverInputs: { financialModel: { annualRecurringCost: 20, adoptionRate: 0, benefitAllocation: 1, monthsBeforeBenefits: 18 } },
  }
  assert.equal(calculateOpportunityValue(input).netValue, -70)
  assert.equal(calculateOpportunityValue(input).paybackMonths, null)
  assert.equal(projectCashFlow(input)?.[0].net, -70)
  assert.equal(projectCashFlow({ annualValue: 100, investmentRequired: 50 }), null)
})

test('portfolio payback accounts for separate benefit start dates and unknown cases', () => {
  const inputs = [{ annualValue: 120_000, investmentRequired: 12_000,
    valueDriverInputs: { financialModel: { annualRecurringCost: 6_000, adoptionRate: 0.5, benefitAllocation: 0.5, monthsBeforeBenefits: 6 } },
  }]
  assert.equal(calculatePortfolioPayback(inputs).base, 13.5)
  assert.equal(calculatePortfolioPayback([...inputs, { annualValue: null, investmentRequired: 100 }]).base, null)
  const legacy = { annualValue: 120, investmentRequired: 60 }
  assert.deepEqual(calculatePortfolioPayback([...inputs, legacy]), { low: null, base: null, high: null })
  const explicit = { ...legacy, valueDriverInputs: immediate }
  assert.equal(calculatePortfolioPayback([explicit, explicit]).base, 6)
})

test('legacy point estimates retain gross values without assuming adoption, timing or operating costs', () => {
  const point = { annualValue: 120, investmentRequired: 60 }
  for (const valueDriverInputs of [undefined, {}, { financialModel: null }, { financialModel: [] }, { financialModel: {} }]) {
    const input = { ...point, valueDriverInputs }
    const result = calculateOpportunityValue(input)
    assert.deepEqual(result.benefitRange, { low: 120, base: 120, high: 120 })
    assert.deepEqual(result.investmentRange, { low: 60, base: 60, high: 60 })
    assert.ok(result.missingInputs.length > 0)
    assert.equal(hasCompleteFinancialModel(valueDriverInputs), false)
    assert.equal(result.netValue, null)
    assert.equal(result.paybackMonths, null)
    assert.equal(result.annualNetBenefitRange.base, null)
    assert.equal(projectCashFlow(input), null)
    assert.equal(calculatePortfolioPayback([input]).base, null)
    assert.equal(requiresStrategicJustification(input), false)
  }
})

test('attestation requires complete ordered ranges, linked savings and explicit financial drivers', () => {
  const model = {
    annualValueLow: 100, annualValueBase: 120, annualValueHigh: 150,
    investmentRequiredLow: 40, investmentRequiredBase: 60, investmentRequiredHigh: 70,
    valueDriverInputs: immediate, valueValidated: true,
  }
  assert.equal(hasAttestedFinancialModel(model), true)
  assert.equal(hasAttestedFinancialModel({ ...model, valueValidated: false }), false)
  assert.equal(hasAttestedFinancialModel({ ...model, annualValueLow: 130 }), false)
  assert.equal(hasAttestedFinancialModel({ ...model, annualValueHigh: null }), false)
  assert.equal(hasAttestedFinancialModel({ ...model, investmentRequiredBase: -2 }), false)
  assert.equal(hasAttestedFinancialModel({ ...model, investmentRequiredHigh: Infinity }), false)
  assert.equal(hasAttestedFinancialModel({ ...model, valueDriverInputs: {} }), false)
  const linked = { ...immediate, useOperationalValue: true, operationalDrivers: {
    annualVolume: 120, minutesPerItem: 1, automationRate: 1, exceptionRate: 0, hourlyRate: 60, cashableShare: 1,
  } }
  assert.equal(hasAttestedFinancialModel({ ...model, valueDriverInputs: linked }), true)
  assert.equal(hasAttestedFinancialModel({ ...model, valueDriverInputs: linked, annualValueBase: 121 }), false)
})

test('strategic exceptions distinguish a known first year loss or no payback from missing assumptions', () => {
  const row = { annualValue: 100, investmentRequired: 100, valueDriverInputs: immediate }
  assert.equal(requiresStrategicJustification(row), false)
  assert.equal(requiresStrategicJustification({ ...row, investmentRequired: 101 }), true)
  assert.equal(requiresStrategicJustification({ ...row, annualValue: 0, investmentRequired: 0 }), true)
  assert.equal(requiresStrategicJustification({ ...row, investmentRequired: null }), false)
  assert.equal(hasStrategicJustification({ valueDriverInputs: { strategicJustification: ' ' } }), false)
  assert.equal(hasStrategicJustification({ valueDriverInputs: { strategicJustification: 'Comply with audit requirements' } }), true)
})

test('current time excludes savings and targets but preserves actual contradictions', () => {
  const times = (s: string) => extractOperationalDrivers(s).filter(x => x.key === 'minutesPerItem').map(x => x.value)
  assert.deepEqual(times('Each ticket takes 10 minutes today. Save 5 minutes per ticket.'), [10])
  assert.deepEqual(times('Each invoice takes 8 minutes. Saving 3 minutes per invoice.'), [8])
  assert.deepEqual(times('Target 4 minutes each. 2 minutes per ticket saved.'), [])
  assert.deepEqual(times('10 minutes per ticket. Audit measured 12 minutes per ticket.'), [10, 12])
})
