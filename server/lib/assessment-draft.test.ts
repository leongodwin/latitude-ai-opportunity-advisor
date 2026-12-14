import assert from 'node:assert/strict'
import test from 'node:test'
import { collectCommonFacts, draftFromSources, draftModel, refineDraftClassification } from './assessment-draft'

test('a single engagement proposes six processes, retains evidence and respects exclusions', () => {
  const source = {
    id: 'one',
    version: 2,
    title: 'Workshop',
    text: [
      'We process 3000 invoices per month. Each takes eight minutes.',
      'Review customer tickets',
      'We use Excel for monthly reports',
      'Work orders need attention',
      'New hires require paperwork',
      'Contract reviews take days',
    ].join('\n\n'),
  }
  const drafts = draftFromSources([source], 'Review effort', [])
  assert.equal(drafts.length, 6)
  assert.equal(draftModel(drafts[0]).calculated.annualHours, 4800)
  assert.equal(draftModel(drafts[0]).calculated.grossCashableBenefit, null)
  assert.ok(drafts.every((d) => d.quotes.every((q) => source.text.includes(q.quote))))
  assert.equal(draftFromSources([source], '', ['Finance']).length, 4)
  assert.equal(collectCommonFacts([source])[0][0].quote, 'Excel')
  assert.deepEqual(
    draftFromSources([{ ...source, text: 'What is the number of invoices per month?' }], '', []),
    [],
  )
})

const source = (id: string, text: string, title = id) => ({ id, title, text, version: 3 })

test('supplier tenders and warranty checks are distinct from proposal writing and legal review', () => {
  const sources = [
    source('operations', 'Operations supplier tenders. Comparing supplier quotations takes 15 minutes per item.'),
    source('follow-up', 'We compare bids from three vendors for 120 items per year.'),
    source('service', 'Service warranty contract review. Staff reopen warranty terms to check eligibility while routing US enquiries.'),
    source('sales', 'Sales prepares quotations for customers after checking supplier costs.'),
    source('legal', 'Legal counsel negotiates warranty coverage clauses in customer contracts.'),
    source('review', 'Legal reviews warranty eligibility clauses in supplier contracts.'),
  ]
  const drafts = draftFromSources(sources, 'Approve an invoice pilot', [])
  assert.equal(drafts.length, 4)
  const [buy, sell, check, legal] = drafts
  assert.deepEqual([buy.area, buy.role, buy.process, buy.title], [
    'Operations', 'Purchasing lead', 'Supplier comparison', 'Review supplier quotations',
  ])
  assert.deepEqual([check.area, check.role, check.process, check.title], [
    'Customer service', 'Service manager', 'Warranty eligibility', 'Check US warranty eligibility',
  ])
  assert.equal(sell.area, 'Sales')
  assert.equal(legal.area, 'Legal')
  assert.deepEqual(drafts.map(item => item.quotes.map(q => q.id)), [
    ['operations', 'follow-up'], ['sales'], ['service'], ['legal', 'review'],
  ])
  assert.equal(draftModel(buy).calculated.annualHours, 30)
  for (const item of [buy, check]) {
    assert.equal(item.classification?.area, item.area)
    assert.ok(item.classification?.basis)
    assert.doesNotMatch(item.outcome, /invoice/i)
  }
  assert.deepEqual(draftFromSources(sources, '', ['Operations', 'Warranty eligibility']).map(item => item.area),
    ['Sales', 'Legal'])
})

test('service routing and warranty eligibility retain separate allocations and verbatim evidence', () => {
  const routing = '00:00:01.000 --> 00:00:17.000\n<v Sam>We route 5,000 tickets per year. Benefit allocation 60%. This shares the warranty queue with the eligibility check.</v>'
  const eligibility = 'Customers ask us to check warranty coverage. Benefit allocation 40%.'
  const drafts = draftFromSources([source('workshop', routing + '\n\n' + eligibility)], '', [])
  assert.deepEqual(drafts.map(item => item.process), ['Request handling', 'Warranty eligibility'])
  assert.deepEqual(drafts.map(item => draftModel(item).inputs.financialModel.benefitAllocation), [0.6, 0.4])
  assert.deepEqual(drafts.map(item => item.quotes), [
    [{ id: 'workshop', version: 3, quote: routing }],
    [{ id: 'workshop', version: 3, quote: eligibility }],
  ])
  assert.match(drafts[0].problem, /^We route/)
  assert.doesNotMatch(drafts[0].problem, /<\/v>/)
  assert.equal(drafts[1].title, 'Check warranty eligibility')
})

test('procurement context supports incoming offers without reclassifying invoices or outbound bids', () => {
  const sources = [
    source('ap', 'Finance reviews supplier invoices. Keep the audit record.'),
    source('rfq', 'Procurement reviews vendor quotes before placing an order.'),
    source('title', 'The team reviews tenders weekly.', 'Supplier selection'),
    source('bid', 'Our bid manager responds to tenders from procurement teams.'),
    source('question', 'Q: How many supplier quotes do we compare?'),
  ]
  const drafts = draftFromSources(sources, 'Approve an invoice pilot · Save time', [])
  assert.deepEqual(drafts.map(item => [item.area, item.outcome]), [
    ['Finance', 'Approve an invoice pilot · Save time'], ['Procurement', 'Save time'], ['Sales', 'Save time'],
  ])
  assert.deepEqual(drafts[1].quotes.map(q => q.id), ['rfq', 'title'])
  assert.equal(drafts[0].currency, 'GBP')
})

test('ISO currency codes must not match fragments in words', () => {
  for (const [text, currency] of [
    ['Keep the invoice count in the audit record.', 'GBP'],
    ['An audit of Canadian payroll shows USD 40 per hour.', 'USD'],
    ['Invoices cost AUD30 per hour.', 'AUD'],
    ['Compare supplier quotes at CAD 20 per hour.', 'CAD'],
  ]) {
    assert.equal(draftFromSources([source('correction', text)], '', [])[0].currency, currency)
  }
})

test('preview refines clear AI misclassifications but leaves mixed evidence and other areas alone', () => {
  const [buy, sell, check, legal] = draftFromSources([
    source('buy', 'Operations compares supplier quotations.'),
    source('sell', 'Sales prepares bids.'),
    source('check', 'Service checks customer warranty eligibility.'),
    source('legal', 'Legal reviews contracts.'),
  ], '', [])
  for (const [correct, incorrect] of [[buy, sell], [check, legal]]) {
    const ai = { ...incorrect, quotes: correct.quotes, problem: correct.problem }
    assert.deepEqual(refineDraftClassification(ai), correct)
    const mixed = { ...ai, quotes: [...ai.quotes, ...incorrect.quotes] }
    assert.equal(refineDraftClassification(mixed), mixed)
    const custom = { ...ai, area: 'Account management' }
    assert.equal(refineDraftClassification(custom), custom)
  }
})
