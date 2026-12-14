// Run with node --import tsx execution/build-demo.mjs against an isolated local test database.
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { discoveryFunctions } from '../src/data/discovery.ts'
import request from 'supertest'
import {
  calculateOperationalValue,
  operationalFormula,
} from '../server/lib/opportunity-value.ts'
import { exportFormats } from '../server/lib/export-pack.ts'
const url = new URL(process.env.DATABASE_URL || '')
if (url.hostname !== '127.0.0.1' || url.pathname !== '/latitude_demo_test')
  throw Error('Use a dedicated local latitude_demo_test database')
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_SCHEMA: 'public',
  APP_ORIGIN: 'http://localhost:5173',
  OPENROUTER_API_KEY: '',
  LOG_LEVEL: 'error',
})
const { startApplication } = await import('../server/index.ts')
const api = request.agent(await startApplication({ listen: false }))
const { pool } = await import('../server/db.ts')
const origin = 'http://localhost:5173'
const register = await api
  .post('/api/auth/register')
  .set('Origin', origin)
  .send({
    email: randomUUID() + '@example.invalid',
    password: randomUUID() + 'Aa1!',
    displayName: 'Alexandra Chen',
    organisationName: 'Northstar Services',
  })
if (register.status !== 201) throw Error(JSON.stringify(register.body.error))
const { session } = (await api.get('/api/auth/me').expect(200)).body
const u = session.user.id,
  o = session.organisations[0].id
const a = randomUUID()
const root = '/api/organisations/' + o,
  base = '/assessments/' + a
async function insert(table, row) {
  const cols = Object.keys(row)
  return (
    await pool.query(
      'INSERT INTO ' +
        table +
        ' (' +
        cols.join(',') +
        ') VALUES (' +
        cols.map((_, i) => '$' + (i + 1)).join(',') +
        ') RETURNING id',
      Object.values(row),
    )
  ).rows[0].id
}
const common = { organisation_id: o, created_by: u, updated_by: u }
const scoped = { ...common, assessment_id: a }
await pool.query(
  `UPDATE organisations SET industry='Business services',employee_count=480,primary_location='Manchester, UK',profile_summary='Northstar provides managed finance and customer support to UK businesses. Demand is growing faster than headcount.',strategic_priorities='["Reduce service backlog","Protect margin","Keep customer decisions under human review"]',ai_maturity=2,data_maturity=3.5,automation_maturity=3,governance_maturity=2.5,maturity_notes='Synthetic operating model workshop and controls review' WHERE id=$1`,
  [o],
)
await insert('assessments', {
  id: a,
  organisation_id: o,
  name: 'Northstar Services · Synthetic demonstration',
  depth: 'standard',
  status: 'active',
  created_by: u,
  assigned_to: u,
})
const plan = {
  effort: {},
  capacity: {
    assignments: {},
    availability: {
      'role:engineer': {
        '2027-01': 16,
        '2027-02': 16,
        '2027-03': 16,
        '2027-04': 16,
        '2027-05': 16,
        '2027-06': 16,
      },
    },
  },
  maturity: {
    source: 'Operating model workshop',
    target: {
      aiMaturity: 4,
      dataMaturity: 4,
      automationMaturity: 4.5,
      governanceMaturity: 4,
    },
    readiness: {},
  },
}
const initiatives = []
for (const [
  i,
  [fn, title, problem, action, volume, minutes, cost, days, score, product],
] of [
  [
    'Service desk',
    'Triage support requests',
    'Agents read and route tickets by hand, delaying urgent cases.',
    'Suggest a queue and priority for agent approval',
    54000,
    6,
    12000,
    14,
    5,
    'Copilot Studio',
  ],
  [
    'Finance',
    'Match supplier invoices',
    'Manual matching leaves invoices waiting for approval.',
    'Match purchase orders and escalate discrepancies',
    36000,
    8,
    18000,
    24,
    4,
    'AI Builder',
  ],
  [
    'Operations',
    'Schedule field visits',
    'Dispatchers reconcile calendars across three teams.',
    'Offer available appointments for dispatcher review',
    18000,
    10,
    16000,
    32,
    3,
    'Power Automate',
  ],
  [
    'Sales',
    'Draft bid responses',
    'Bid managers search old answers for standard clauses.',
    'Draft answers from approved policies with citations',
    2400,
    45,
    22000,
    46,
    2,
    'Microsoft 365 Copilot',
  ],
  [
    'People',
    'Prepare onboarding packs',
    'New starter checklists are rebuilt for each hire.',
    'Prepare role specific checklists for HR approval',
    600,
    40,
    11000,
    18,
    3,
    'Power Automate',
  ],
].entries()) {
  const func = await insert('knowledge_items', {
    ...common,
    kind: 'function',
    name: fn,
    description: problem,
  })
  const proc = await insert('knowledge_items', {
    ...common,
    parent_id: func,
    kind: 'process',
    name: title,
    description: problem,
  })
  for (const name of [
    'Check incoming details',
    action,
    'Review exceptions and record outcome',
  ])
    await insert('knowledge_items', {
      ...common,
      parent_id: proc,
      kind: 'activity',
      name,
      description: action,
    })
  const template = [
    'customer-service-triage',
    'finance-invoice-handling',
    'operations-schedule-draft',
    'sales-proposal-copilot',
    'people-joiner-leaver',
  ][i]
  const hasCase = (role) => role.useCases.some((item) => item.id === template)
  const area = discoveryFunctions.find((item) => item.roles.some(hasCase))
  const role = area.roles.find(hasCase)
  for (const [kind, item] of [
    ['function', area],
    ['role', role],
  ]) {
    await insert('assessment_discovery_items', {
      ...scoped,
      template_id: item.id,
      kind,
      function_id: area.id,
      role_id: role.id,
      name: kind === 'function' ? fn : role.name,
      description: item.description,
      status: 'selected',
    })
  }
  const discovery = await insert('assessment_discovery_items', {
    ...scoped,
    template_id: template,
    kind: 'use_case',
    function_id: area.id,
    role_id: role.id,
    name: title,
    description: problem,
    pattern: action,
    opportunity_type: 'AI + Automation',
    status: 'selected',
  })
  const operationalDrivers = {
    annualVolume: volume,
    minutesPerItem: minutes,
    hourlyRate: 30,
    automationRate: 0.5,
    exceptionRate: 0,
    cashableShare: 0.6,
  }
  const { releasedHours: hours, grossCashableBenefit: value } =
    calculateOperationalValue(operationalDrivers)
  if (!hours || !value) throw Error('Incomplete workload')
  const source = fn + ' · workload review'
  const excerpt =
    volume +
    ' cases per year at ' +
    minutes +
    ' minutes each. Loaded hourly cost £30. Model 50% automation, 80% adoption and 60% cashable benefit. Allow £1,800 a year for licences.'
  const artifact = await insert('source_artifacts', {
    ...scoped,
    kind: 'interview',
    title: source,
    content_hash: randomUUID(),
    excerpt,
    status: 'active',
    contributor: fn + ' lead',
  })
  const id = await insert('assessment_opportunities', {
    ...scoped,
    discovery_item_id: discovery,
    process_knowledge_id: proc,
    owner_user_id: u,
    title,
    description: problem,
    desired_outcome: action,
    opportunity_type: 'AI + Automation',
    status: 'validated',
    currency: 'GBP',
    annual_value: value,
    annual_value_low: value * 0.7,
    annual_value_base: value,
    annual_value_high: value * 1.2,
    investment_required: cost,
    investment_required_low: cost * 0.9,
    investment_required_base: cost,
    investment_required_high: cost * 1.2,
    annual_hours_saved: hours,
    value_confidence: i < 2 ? 'high' : 'medium',
    value_validated: i < 2,
    value_score: 5 - i,
    feasibility_score: score,
    readiness_score: score,
    strategic_alignment_score: 4,
    risk_score: 3,
    weighted_score: 90 - i * 12,
    priority_band: ['now', 'now', 'next', 'later', 'later'][i],
    next_step:
      i < 2
        ? 'Approve a controlled pilot with weekly quality review.'
        : 'Validate costs and ownership before committing funds.',
    value_source: source,
    value_formula: operationalFormula,
    value_driver_inputs: JSON.stringify({
      useOperationalValue: true,
      operationalDrivers,
      financialModel: {
        adoptionRate: 0.8,
        benefitAllocation: 1,
        annualRecurringCost: 1800,
        monthsBeforeBenefits: 3,
      },
    }),
    microsoft_products: [product],
    microsoft_solution_area: 'Business Applications',
    microsoft_capability: action,
    solution_rationale: problem,
    solution_architecture:
      product + ' reads authorised records and presents suggestions in Teams.',
    solution_controls: ['Require manager review', 'Retain an audit trail'],
    solution_prerequisites: ['Confirm source permissions'],
    licensing_considerations:
      'Confirm tenant entitlements and incremental usage with procurement.',
    implementation_considerations:
      'Start with a read-only connector and measure error rates weekly.',
    leadership_rationale:
      'Reduce queue time while retaining manager accountability.',
    solution_confidence: 'medium',
    pilot_plan:
      'Review 100 cases against the current process. Require 95% accuracy before expansion.',
  })
  await insert('assessment_validation_records', {
    ...scoped,
    discovery_item_id: discovery,
    opportunity_id: id,
    subject_type: 'process',
    question: 'What workload and cost assumptions support this case?',
    response: excerpt,
    outcome: 'confirmed',
    evidence_type: 'workshop',
    source_reference: source,
    confidence: 'medium',
    provenance: 'consultant',
    status: i < 2 ? 'validated' : 'open',
    source_artifact_id: artifact,
  })
  plan.effort[id] = days
  plan.maturity.readiness['fn:' + fn.toLowerCase()] = {
    data: score,
    skills: 3,
    technology: 4,
    governance: 2 + (i % 3),
    sponsorship: 5 - i,
    change: score,
    source,
  }
  if (i < 4) {
    const init = await insert('roadmap_initiatives', {
      ...scoped,
      opportunity_id: id,
      owner_user_id: u,
      title,
      description: action,
      stage: ['quick_win', 'near_term', 'near_term', 'strategic'][i],
      status: i < 2 ? 'ready' : 'validate',
      sequence: i + 1,
      start_date: '2027-0' + [1, 2, 3, 4][i] + '-04',
      target_date: '2027-0' + [1, 3, 4, 6][i] + '-28',
      expected_value: value * 0.8 - 1800,
      success_measures: '["95% accuracy on reviewed cases"]',
      risks: '["Unapproved exceptions"]',
    })
    if (i === 3)
      await pool.query(
        'INSERT INTO roadmap_initiative_dependencies (initiative_id,depends_on_id) VALUES ($1,$2)',
        [init, initiatives[1]],
      )
    initiatives.push(init)
    plan.capacity.assignments[init] = { role: 'Engineer' }
  }
}
const check = (r) => {
  if (!r.ok)
    throw Error(r.req.path + ' ' + JSON.stringify(r.body?.error || r.status))
  return r.body
}
check(
  await api
    .put(root + base + '/chart-plan')
    .set('Origin', origin)
    .send({ expectedVersion: 0, plan }),
)
check(await api.post(root + base + '/reports/refresh').set('Origin', origin))
const data = {}
for (const path of [
  '/assessments',
  '/profile',
  '/members',
  '/knowledge?assessmentId=' + a,
  '/reports?assessmentId=' + a,
  '/telemetry/settings',
  ...[
    'discovery',
    'opportunities',
    'validations',
    'chart-plan',
    'roadmap',
    'source-artifacts',
    'numeric-claims',
    'governance-decisions',
    'cockpit',
    'preparation',
    'report-jobs',
    'decision-state',
    'collaboration',
    'accelerators',
    'delivery/pilots',
  ].map((k) => base + '/' + k),
]) {
  data[path.split('?')[0]] = check(await api.get(root + path))
}
data[base + '/delivery/validate-roadmap'] = check(
  await api
    .post(root + base + '/delivery/validate-roadmap')
    .set('Origin', origin)
    .send({ initiativeIds: initiatives }),
)
const report = data['/reports'].reports[0]
const out = 'public/demo'
mkdirSync(out, { recursive: true })
const zip = await api
  .post(root + '/reports/' + report.id + '/export')
  .set('Origin', origin)
  .send({
    format: 'zip',
    formats: exportFormats,
    expectedVersion: report.version,
  })
  .buffer(true)
  .parse((res, done) => {
    const chunks = []
    res.on('data', (chunk) => chunks.push(chunk))
    res.on('end', () => done(null, Buffer.concat(chunks)))
  })
check(zip)
writeFileSync(out + '/pack.zip', zip.body)
mkdirSync('src/demo', { recursive: true })
writeFileSync(
  'src/demo/ids.json',
  JSON.stringify({ organisationId: o, assessmentId: a }) + '\n',
)
writeFileSync(
  'src/demo/snapshot.json',
  JSON.stringify(data).replaceAll(
    session.user.email,
    'alexandra@example.invalid',
  ) + '\n',
)
console.log(report.title, zip.body.length)
await pool.end()
process.exit()
