import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import request from 'supertest'

const databaseUrl = process.env.DATABASE_URL ?? ''
const shouldRun = /(^|[/?])latitude_.*test\b/.test(databaseUrl)
let closePool: (() => Promise<void>) | undefined

after(async () => {
  await closePool?.()
})

test('validation creation infers process-linked opportunity without legacy organisation_knowledge_items table', {
  skip: shouldRun ? false : 'requires isolated test database',
}, async () => {
  const [{ createApp }, { pool }] = await Promise.all([
    import('../app'),
    import('../db'),
  ])
  closePool = () => pool.end()
  const app = createApp()
  const agent = request.agent(app)
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`
  const password = 'correct-horse-battery-staple'

  await agent
    .post('/api/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({
      email: `domain-${suffix}@example.com`,
      password,
      displayName: 'Domain Tester',
      organisationName: `Domain Test ${suffix}`,
    })
    .expect(201)

  const orgs = await agent.get('/api/organisations').expect(200)
  const organisationId = orgs.body.organisations[0].id as string

  const assessment = await agent
    .post(`/api/organisations/${organisationId}/assessments`)
    .set('Origin', 'http://localhost:5173')
    .send({
      name: 'Inference regression',
      depth: 'rapid',
      brief: 'Confirm process linking',
      processGranularity: 'rapid',
    })
    .expect(201)
  const assessmentId = assessment.body.assessment.id as string

  const functionItem = await agent
    .post(`/api/organisations/${organisationId}/knowledge`)
    .set('Origin', 'http://localhost:5173')
    .send({
      assessmentId,
      kind: 'function',
      name: `Finance ${suffix}`,
      description: 'Function under test',
    })
    .expect(201)
  const functionId = functionItem.body.item.id as string

  const process = await agent
    .post(`/api/organisations/${organisationId}/knowledge`)
    .set('Origin', 'http://localhost:5173')
    .send({
      assessmentId,
      parentId: functionId,
      kind: 'process',
      name: `Invoice review ${suffix}`,
      description: 'Process under test',
    })
    .expect(201)
  const processId = process.body.item.id as string

  const discovery = await agent
    .put(`/api/organisations/${organisationId}/assessments/${assessmentId}/discovery/use-case-${suffix}`)
    .set('Origin', 'http://localhost:5173')
    .send({
      kind: 'use_case',
      functionId: 'finance',
      roleId: 'controller',
      name: `Automate review ${suffix}`,
      description: 'Selected use case',
      opportunityType: 'Automation',
      status: 'selected',
    })
    .expect(200)
  const discoveryItemId = discovery.body.item.id as string

  const opportunity = await agent
    .post(`/api/organisations/${organisationId}/assessments/${assessmentId}/opportunities`)
    .set('Origin', 'http://localhost:5173')
    .send({
      discoveryItemId,
      processKnowledgeId: processId,
      title: `Automate review ${suffix}`,
      description: 'Opportunity under test',
    })
    .expect(201)

  const validation = await agent
    .post(`/api/organisations/${organisationId}/assessments/${assessmentId}/validations`)
    .set('Origin', 'http://localhost:5173')
    .send({
      knowledgeItemId: processId,
      subjectType: 'process',
      response: 'Process evidence staged for review',
    })
    .expect(201)

  assert.equal(validation.body.validation.opportunityId, opportunity.body.opportunity.id)
})
