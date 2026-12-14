import assert from 'node:assert/strict'
import test from 'node:test'
import { financialRevisionPatch, findFinancialDisputes, formatDisputeValue } from './financial-disputes'

const item = {
  id: 'case', title: 'Accounts payable', currency: 'GBP',
  annualValueBase: 60_000, investmentRequiredBase: 12_000,
  valueDriverInputs: {
    useOperationalValue: true,
    operationalDrivers: {
      annualVolume: 12_000, minutesPerItem: 10, hourlyRate: 50, automationRate: 1,
      exceptionRate: 0, cashableShare: 0.6,
    },
    financialModel: {
      adoptionRate: 0.8, benefitAllocation: 0.5, annualRecurringCost: 4_000, monthsBeforeBenefits: 3,
    },
  },
}

const response = 'Finance review for the synthetic pilot. The earlier cashable share of 60% is incorrect. Cashable share is 20%. Implementation cost is £18,000, replacing the £12,000 estimate. Please defer funding until the quotes are checked.'
const record = {
  id: 'v1', opportunityId: item.id, status: 'open', outcome: 'review', response,
  sourceReference: 'Finance interview', sourceArtifactId: 'source',
}

test('an interview correction compares the two complete scenarios without changing stored inputs', () => {
  const saved = structuredClone(item)
  const disputes = findFinancialDisputes([item], [record])
  assert.deepEqual(item, saved)
  assert.equal(disputes.length, 1)
  const [dispute] = disputes
  assert.equal(dispute.validationId, record.id)
  assert.equal(dispute.sourceArtifactId, record.sourceArtifactId)
  assert.equal(dispute.sourceReference, record.sourceReference)
  assert.equal(dispute.quote, response)
  assert.equal(dispute.status, 'conflicting')
  const share = dispute.changes.find(change => change.field === 'cashableShare')!
  assert.equal(share.saved, 0.6)
  assert.equal(share.proposed, 0.2)
  assert.deepEqual(share.superseded, [0.6])
  const cost = dispute.changes.find(change => change.field === 'investmentRequiredBase')!
  assert.equal(cost.saved, 12_000)
  assert.equal(cost.proposed, 18_000)
  assert.deepEqual(cost.superseded, [12_000])
  assert.deepEqual(dispute.before, { firstYearNet: 2_000, netAnnualBenefit: 20_000, paybackMonths: 10.8 })
  assert.deepEqual(dispute.after, { firstYearNet: -16_000, netAnnualBenefit: 4_000, paybackMonths: 60 })
})

test('new volume, rates and costs reprice a single scenario with units converted only once', () => {
  const response = '1,200 invoices per month. 12 minutes each. Loaded hourly rate £40. Automation 75%. Exceptions 10%. Annual recurring cost is now £2,400. Adoption 100%. Benefit allocation 75%. Benefits start after 2 months.'
  const [dispute] = findFinancialDisputes([item], [{ ...record, response }])
  assert.deepEqual(Object.fromEntries(dispute.changes.map(change => [change.field, change.proposed])), {
    annualVolume: 14_400, minutesPerItem: 12, hourlyRate: 40, automationRate: 0.75, exceptionRate: 0.1,
    annualRecurringCost: 2400, adoptionRate: 1, benefitAllocation: 0.75, monthsBeforeBenefits: 2,
  })
  assert.equal(dispute.after.netAnnualBenefit, 32_592)
  assert.equal(dispute.after.firstYearNet, 14_760)
  assert.equal(dispute.after.paybackMonths, 6.57)
})

test('unsupported denominations, missing periods, questions and repeated saved values cannot create a change', () => {
  const response = '12,000 invoices. Each takes 10 minutes. Cashable share 60%. Implementation cost USD 24,000.'
  const evidence = { ...record, response, question: 'Would implementation cost £24,000?' }
  assert.deepEqual(findFinancialDisputes([item], [evidence]), [])
  assert.deepEqual(findFinancialDisputes([{ ...item, investmentRequiredBase: null }], [
    { ...record, response: 'Implementation cost £15,000.' },
  ]), [])
})

test('no false positives from inactive records, decisions or unrelated sources', () => {
  assert.deepEqual(findFinancialDisputes([item], [
    { ...record, sourceArtifactActive: false },
    { ...record, subjectType: 'decision' },
    { ...record, opportunityId: 'another' },
    { ...record, opportunityId: null },
    { ...record, status: 'superseded' },
    { ...record, outcome: 'not_applicable' },
    { ...record, outcome: 'rejected' },
  ]), [])
  assert.deepEqual(findFinancialDisputes([item], [record], [{ id: 'source', status: 'archived' }]), [])
  for (const status of ['archived', 'rejected']) assert.deepEqual(findFinancialDisputes([{ ...item, status }], [record]), [])
  assert.equal(findFinancialDisputes([{ ...item, status: 'deferred' }], [
    { ...record, status: 'validated', outcome: 'confirmed' },
  ]).length, 1)
})

test('contradictory, withdrawn or uncertain claims never choose a number based on ordering', () => {
  for (const response of [
    'Cashable share 60%. Cashable share 20%.',
    'Cashable share 20%. Cashable share 60%.',
    'Cashable share is 20% or 30%.',
    'The earlier cashable share of 60% is incorrect.',
    'The cashable share of 60% is wrong. Implementation cost is £25,000.',
  ]) {
    const [dispute] = findFinancialDisputes([item], [{ ...record, response }])
    assert.equal(dispute.status, 'ambiguous', response)
    assert.deepEqual(dispute.after, { firstYearNet: null, netAnnualBenefit: null, paybackMonths: null })
  }
  const withdrawn = { ...record, response: 'The earlier cashable share of 10% was incorrect. Cashable share 60%.' }
  assert.deepEqual(findFinancialDisputes([item], [withdrawn]), [])
})

test('explicit changes and unambiguous short replies retain original text and confirmed zeroes', () => {
  for (const response of [
    'The earlier cashable share of 60% is incorrect. It should be 0%.',
    'Cashable share revised from 60% to 0%.',
    'Cashable share is now 0%, not 60%.',
    '0%',
  ]) {
    const question = 'What percentage of released capacity could reduce actual spending?'
    const [dispute] = findFinancialDisputes([item], [{ ...record, question, response }])
    assert.equal(dispute.quote, response)
    assert.equal(dispute.changes[0].proposed, 0)
    assert.equal(dispute.after.netAnnualBenefit, -4_000)
    assert.equal(dispute.after.paybackMonths, null)
  }
  const [cost] = findFinancialDisputes([item], [{ ...record, question: 'What is the initial investment?', response: '£14,000' }])
  assert.equal(cost.changes[0].proposed, 14_000)
  const unclear = { ...record, question: 'What is the adoption rate and cashable share?', response: '25%' }
  assert.deepEqual(findFinancialDisputes([item], [unclear]), [])
})

test('independent replies do not overwrite each other, infer missing drivers or relink manual benefits', () => {
  const unlinked = { ...item, valueDriverInputs: { ...item.valueDriverInputs, useOperationalValue: false } }
  const [manual] = findFinancialDisputes([unlinked], [record])
  assert.equal(manual.manualBenefit, true)
  assert.equal(manual.after.netAnnualBenefit, manual.before.netAnnualBenefit)
  assert.equal(manual.after.firstYearNet, -4_000)
  const incomplete = { ...item, valueDriverInputs: { ...item.valueDriverInputs, financialModel: { adoptionRate: 1 } } }
  assert.equal(findFinancialDisputes([incomplete], [record])[0].after.firstYearNet, null)
  const disputes = findFinancialDisputes([item], [
    { ...record, response: 'Cashable share 20%.' },
    { ...record, id: 'v2', response: 'Implementation cost revised to £18,000.' },
  ])
  assert.deepEqual(disputes.map(dispute => dispute.after.firstYearNet), [-10_000, -4_000])
})

test('the report and Decision Room share display units', () => {
  assert.equal(formatDisputeValue(0.2, 'fraction'), '20%')
  assert.equal(formatDisputeValue(12_000, 'GBP'), 'GBP 12,000')
  assert.equal(formatDisputeValue(25.5, 'GBP/hour'), 'GBP 25.5/hour')
  assert.equal(formatDisputeValue(null, 'months'), 'Unknown')
})

test('review applies only explicit changes, preserving manual values and valid range ends', () => {
  const [dispute] = findFinancialDisputes([item],[record])
  const patch = financialRevisionPatch({...item, annualValueLow: 30_000, investmentRequiredHigh: 15_000},dispute)!
  assert.equal(patch.annualValue, 20_000)
  assert.equal(patch.annualHoursSaved, 2000)
  assert.equal(patch.investmentRequiredBase, 18_000)
  assert.equal(patch.annualValueLow,null)
  assert.equal(patch.investmentRequiredHigh,null)
  assert.equal(patch.annualValueHigh,undefined)
  assert.equal(findFinancialDisputes([{...item,...patch}],[record]).length,0)
  assert.equal(financialRevisionPatch(item,{...dispute,status:'ambiguous'}),null)
  const manual = financialRevisionPatch({...item,valueDriverInputs:{...item.valueDriverInputs,useOperationalValue:false}},dispute)!
  assert.equal(manual.annualValue,undefined)
  assert.equal(item.valueDriverInputs.operationalDrivers.cashableShare,0.6)
})

test('a confirmed baseline plus a target saving does not reopen a dispute', () => {
  const note = { ...record, status: 'confirmed', response: 'Each ticket takes 10 minutes today. Save 5 minutes per ticket.' }
  assert.deepEqual(findFinancialDisputes([item], [note]), [])
  assert.equal(findFinancialDisputes([item], [{ ...note, response: 'Each ticket takes 12 minutes.' }]).length, 1)
})
