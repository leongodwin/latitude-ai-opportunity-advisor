import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import request from 'supertest'
import { unzipSync } from 'fflate'

const databaseUrl = process.env.DATABASE_URL ?? ''
const shouldRun = /(^|[/?])latitude_.*test\b/.test(databaseUrl)
let closePool: (() => Promise<void>) | undefined

after(async () => {
  await closePool?.()
})

test('assessment from linked source and interview through governance, pilot, versioned packs and all exports', {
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
    intendedDecision:'Choose whether to pilot invoice review', scopeExclusions:['Payments'],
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

  const opportunityPath = `/api/organisations/${organisationId}/assessments/${assessmentId}/opportunities/${opportunity.body.opportunity.id}`
  await agent.post(`${opportunityPath}/scoring-attestations`).set('Origin', 'http://localhost:5173').send({
    expectedVersion: opportunity.body.opportunity.version, rationale: 'No score entered yet',
    valueScore: null, riskScore: null, weightedScore: null, priorityBand: 'unscored',
  }).expect(400)
  const modelled = await agent.patch(opportunityPath).set('Origin', 'http://localhost:5173').send({
    expectedVersion: opportunity.body.opportunity.version,
    annualValue: 120000, investmentRequired: 12000,
    valueDriverInputs: { financialModel: { annualRecurringCost: 6000, adoptionRate: 0.5, benefitAllocation: 0.5, monthsBeforeBenefits: 6 } },
  }).expect(200)
  assert.equal(modelled.body.opportunity.netValue, -3000)
  assert.equal(modelled.body.opportunity.paybackMonths, 13.5)
  await agent.patch(opportunityPath).set('Origin', 'http://localhost:5173').send({
    expectedVersion: modelled.body.opportunity.version,
    valueDriverInputs: { financialModel: { annualRecurringCost: 0, adoptionRate: 2, benefitAllocation: 1, monthsBeforeBenefits: 0 } },
  }).expect(400)
  await agent.patch(opportunityPath).set('Origin', 'http://localhost:5173').send({
    expectedVersion: opportunity.body.opportunity.version, description: 'Stale draft save',
  }).expect(409)

  const capturePath = `/api/organisations/${organisationId}/assessments/${assessmentId}/accelerators/evidence-links`
  const captureInput = {
    idempotencyKey: `capture-test-${suffix}`, sourceType: 'email', contributor: 'Synthetic process owner',
    sourceReference: 'Synthetic email response', notes: `Invoice review ${suffix} handles 300 invoices weekly and requires manual approval.`,
  }
  const captured = await agent.post(capturePath).set('Origin', 'http://localhost:5173').send(captureInput).expect(201)
  assert.ok(captured.body.proposals.length > 0)
  const sourceId = captured.body.proposals[0].proposedChanges.sourceArtifactId
  assert.ok(sourceId)
  assert.equal(captured.body.proposals[0].proposedChanges.evidenceType, 'document')
  assert.equal(captured.body.proposals[0].proposedChanges.status, 'open')
  const repeated = await agent.post(capturePath).set('Origin', 'http://localhost:5173').send(captureInput).expect(200)
  assert.equal(repeated.body.run.id, captured.body.run.id)
  assert.equal(repeated.body.proposals.length, captured.body.proposals.length)
  const sources = await agent.get(`/api/organisations/${organisationId}/assessments/${assessmentId}/source-artifacts`).expect(200)
  const matching = sources.body.artifacts.filter((source: { id: string }) => source.id === sourceId)
  assert.equal(matching.length, 1)
  assert.equal(matching[0].metadata.capturedText, captureInput.notes)

  const base = `/api/organisations/${organisationId}/assessments/${assessmentId}`
  const write = (route:string) => agent.post(base+route).set('Origin','http://localhost:5173')
  const materials = { sections: [
    { sourceType:'email',sourceTitle:'Finance interview',contributor:'Finance lead',notes:'We process 3,000 invoices per month. Each takes eight minutes. Loaded hourly cost is £30. Exception rate 10%. Automation rate 50%. Cashable share 40%.' },
    { sourceType:'document',sourceTitle:'Customer operations',notes:'We handle 500 tickets per month. Each takes 5 minutes.' },
    { sourceType:'teams_transcript',sourceTitle:'Service owner',notes:'We counted 600 tickets per month last quarter.' },
  ]}
  const batch = await write('/inbox/sources').send(materials).expect(200)
  assert.equal(batch.body.added,3)
  assert.equal((await write('/inbox/sources').send(materials).expect(200)).body.added,0)
  const preview = (await write('/inbox/preview').send({ids:batch.body.ids}).expect(200)).body
  assert.equal(preview.drafts.length,2)
  const spoof = structuredClone(preview)
  spoof.drafts[1].quotes[0].quote='Claim with no real source'
  await write('/inbox/apply').send(spoof).expect(409)
  const applied = (await write('/inbox/apply').send(preview).expect(200)).body
  assert.equal(applied.ids.length,2)
  assert.equal((await write('/inbox/apply').send(preview).expect(200)).body.skipped,2)
  const rows=async()=> (await pool.query('SELECT id,version,annual_value_base::float8 AS amount,value_validated,value_driver_inputs AS inputs FROM assessment_opportunities WHERE id=ANY($1::uuid[]) ORDER BY title',[applied.ids])).rows
  const finance=(await rows()).find(r=>r.id===applied.ids[0])!
  assert.equal(finance.value_validated,false)
  assert.equal(finance.amount,25920)
  const readiness=(await agent.get(base+'/readiness').expect(200)).body
  assert.equal(readiness.ready,false)
  assert.deepEqual((await agent.get(base+'/cockpit').expect(200)).body.readiness.blockers,readiness.blockers)
  const requestDecision={opportunityId:finance.id,rationale:'Check the financial assumptions before proceeding.',expectedVersion:finance.version}
  await write('/governance-decisions').send({...requestDecision,decision:'approve'}).expect(409)
  await write('/governance-decisions').send({...requestDecision,decision:'defer'}).expect(201)
  const deferred = (await agent.get(base+'/opportunities/'+finance.id).expect(200)).body.opportunity
  assert.equal(deferred.latestDecision,'defer')
  assert.equal(deferred.annualValueBase,25920)
  await write('/governance-decisions').send({...requestDecision,decision:'validate'}).expect(409)
  await write('/governance-decisions').send({...requestDecision,expectedVersion:deferred.version,decision:'approve'}).expect(409)
  await write('/governance-decisions').send({...requestDecision,expectedVersion:deferred.version,decision:'validate'}).expect(201)
  const resumed = (await agent.get(base+'/opportunities/'+finance.id).expect(200)).body.opportunity
  assert.equal(resumed.latestDecision,'validate')
  assert.equal((await rows()).find(r=>r.id===applied.ids[1])?.inputs.operationalDrivers.annualVolume,null)
  const baseline={key:'hourlyRate',value:'40',reference:'Finance director confirmation',currency:'GBP',version:0,cases:[{id:finance.id,version:resumed.version}]}
  await write('/inbox/baseline').send(baseline).expect(200)
  await write('/inbox/baseline').send(baseline).expect(409)
  assert.equal((await rows()).find(r=>r.id===finance.id)?.amount,34560)
  assert.equal((await agent.get(base+'/inbox/baseline').expect(200)).body.facts.hourlyRate.version,1)

  const participant=request.agent(app)
  const participantEmail=`participant-${suffix}@example.com`
  await participant.post('/api/auth/register').set('Origin','http://localhost:5173').send({
    email:participantEmail,password,displayName:'Interview respondent',organisationName:'Separate synthetic workspace'
  }).expect(201)
  const profile=await participant.get('/api/auth/me').expect(200)
  const assigneeId=profile.body.session.user.id
  await participant.get(base+'/interviews').expect(404)
  await pool.query(`INSERT INTO memberships(organisation_id,user_id,role) VALUES ($1,$2,'participant')`,[organisationId,assigneeId])
  const interviewInput={opportunityId:finance.id,role:'operations',assigneeId,question:'How many invoices are handled per month?'}
  const responseWrite=(path:string)=>participant.post(base+path).set('Origin','http://localhost:5173')
  await responseWrite('/interviews').send(interviewInput).expect(403)
  await responseWrite('/inbox/apply').send(preview).expect(403)
  const suggested=await write('/interviews/suggest').send(interviewInput).expect(200)
  assert.ok(suggested.body.questions.length)
  const assignment=(await write('/interviews').send(interviewInput).expect(201)).body.interview
  await write('/interviews').send(interviewInput).expect(409)
  const interviewPath='/interviews/'+assignment.id
  const answer={expectedVersion:assignment.version,answer:'We actually process 3,500 invoices per month.'}
  await write(interviewPath+'/answer').send(answer).expect(403)
  await responseWrite(interviewPath+'/answer').send({...answer,channel:'email'}).expect(403)
  const reply=(await responseWrite(interviewPath+'/answer').send(answer).expect(201)).body
  assert.ok(reply.conflicts.length)
  assert.ok(reply.followUp)
  await responseWrite(interviewPath+'/answer').send(answer).expect(409)
  const follow={expectedVersion:reply.interview.version,question:reply.followUp}
  await responseWrite(interviewPath+'/follow-up').send({...follow,question:'Changed question'}).expect(403)
  await responseWrite(interviewPath+'/follow-up').send(follow).expect(200)
  const evidence=(await pool.query('SELECT status, response,source_artifact_id FROM assessment_validation_records WHERE id=$1',[reply.validationId])).rows[0]
  assert.equal(evidence.status,'open')
  assert.equal(evidence.response,answer.answer)
  assert.equal(evidence.source_artifact_id,reply.sourceArtifactId)
  const disputed = (await agent.get(base+'/readiness').expect(200)).body
  assert.ok(disputed.blockers.includes('financial_disputes'))
  assert.equal(disputed.gates.find((gate:{id:string})=>gate.id==='financial_disputes').targetId,finance.id)
  const schedule={ids:applied.ids,start:'2027-01-01',parallel:1,days:14}
  const planned=(await write('/delivery/programme').send(schedule).expect(200)).body
  assert.equal(planned.plan[1].startDate,'2027-01-15')
  assert.equal(planned.plan[1].dependencies[0],planned.plan[0].opportunityId)
  await write('/delivery/programme').send({...schedule,days:30,reviewedHash:planned.hash}).expect(409)
  await write('/delivery/programme').send({...schedule,reviewedHash:planned.hash}).expect(200)
  await write('/delivery/programme').send({...schedule,reviewedHash:planned.hash}).expect(409)
  const pilots=(await agent.get(base+'/delivery/pilots').expect(200)).body.pilots
  assert.equal(pilots.length,2)
  const metric={measure:'Processing time',baseline:'8',target:'4',observed:'5',unit:'min',direction:'lower',observedOn:'2025-01-12'}
  const updatePilot=(m:unknown)=>agent.patch(base+'/delivery/pilots/'+pilots[0].id).set('Origin','http://localhost:5173')
    .send({expectedVersion:pilots[0].version,measuredOutcomes:[m]})
  await updatePilot({...metric,observedOn:null}).expect(400)
  await updatePilot({...metric,observedOn:'2099-01-01'}).expect(400)
  await updatePilot({...metric,baselineOn:'2025-01-15'}).expect(400)
  await updatePilot(metric).expect(200)
  await updatePilot(metric).expect(409)
  const reportRoute=`/api/organisations/${organisationId}/reports`
  const reportJob=(await agent.post(reportRoute).set('Origin','http://localhost:5173')
    .send({assessmentId,title:'Evidence trace check',idempotencyKey:'report-'+suffix}).expect(202)).body.job
  for(let i=0;i<80;i++) {
    const job=(await pool.query('SELECT status,last_error FROM accelerator_runs WHERE id=$1',[reportJob.id])).rows[0]
    if(job.status==='completed')break
    assert.notEqual(job.status,'failed',job.last_error)
    await new Promise(resolve=>setTimeout(resolve,80))
  }
  const snapshot=(await pool.query('SELECT sections FROM report_snapshots WHERE assessment_id=$1',[assessmentId])).rows[0]?.sections
  assert.equal(snapshot.reportContext.valueRanges.length,3)
  assert.equal(snapshot.reportContext.governanceDecisions[0].rationale,requestDecision.rationale)
  assert.equal(snapshot.reportContext.pilots.length,2)
  assert.equal(snapshot.reportContext.intendedDecision,'Choose whether to pilot invoice review')
  assert.equal(snapshot.reportContext.originalProblem,'Confirm process linking')
  assert.deepEqual(snapshot.reportContext.scopeExclusions,['Payments'])
  assert.ok(snapshot.reportContext.financialDisputes.some((row:{validationId:string})=>row.validationId===reply.validationId))
  assert.equal(snapshot.reportContext.pilots[0].measuredOutcomes[0].observed,'5')
  assert.ok(snapshot.reportContext.solutionDetail.some((d:{activities:string[]})=>d.activities.includes('Receive invoices')))
  assert.ok(snapshot.reportContext.evidenceAppendix.some((row:{sourceArtifactId:string})=>row.sourceArtifactId===reply.sourceArtifactId))

  await responseWrite('/reports/refresh').send({}).expect(403)
  const refreshPack = async () => (await write('/reports/refresh').send({}).expect(200)).body
  const [firstPack, samePack] = await Promise.all([refreshPack(), refreshPack()])
  assert.equal(firstPack.id,samePack.id)
  assert.equal(firstPack.version,1)
  assert.notEqual(firstPack.refreshed,samePack.refreshed)
  const packRoute=reportRoute+'/'+firstPack.id
  const patchReport=(data:object)=>agent.patch(packRoute).set('Origin','http://localhost:5173').send(data)
  const sections={executiveSummary:'Retain this consultant commentary.'}
  await patchReport({expectedVersion:1,sections:{...sections,reportContext:{}}}).expect(400)
  await patchReport({expectedVersion:1,sections}).expect(200)
  await pool.query(`INSERT INTO assessment_comments(organisation_id,assessment_id,body)
    VALUES ($1,$2,'Check changed volumes')`,[organisationId,assessmentId])
  await write('/preparation-tasks').send({task:'Review invoice sample',ownerLabel:'Operations',dueDate:'2027-01-10'}).expect(201)
  await write('/decision-asks').send({ask:'Approve the trial?',ownerLabel:'Sponsor'}).expect(201)
  await patchReport({expectedVersion:2,status:'final'}).expect(409)
  const { refreshWatchedPacks }=await import('../services/working-pack')
  await refreshWatchedPacks()
  const currentPack=async ()=>(await agent.get(reportRoute).query({assessmentId}).expect(200)).body.reports[0]
  const revised=await currentPack()
  assert.equal(revised.version,3)
  assert.equal(revised.sections.executiveSummary,sections.executiveSummary)
  assert.equal(revised.sections.reviewNarrative,true)
  assert.ok(revised.sections.changes.includes('Discussion'))
  assert.ok(revised.sections.changes.includes('Preparation and decisions'))
  assert.equal(revised.sections.decisionPack.preparationTasks[0].owner,'Operations')
  assert.equal(revised.sections.decisionPack.preparationTasks[0].dueDate,'2027-01-10')
  assert.match(revised.sections.decisionPack.decisionAsks[0],/Approve the trial.*Sponsor/)
  assert.equal(revised.isFresh,true)
  await patchReport({expectedVersion:3,status:'final'}).expect(409)
  await patchReport({expectedVersion:3,sections}).expect(200)
  await patchReport({expectedVersion:4,status:'final'}).expect(200)
  await patchReport({expectedVersion:5,sections}).expect(409)
  const download = (format:string,expectedVersion=5)=>agent.post(packRoute+'/export')
    .set('Origin','http://localhost:5173').send({format,expectedVersion,client:'Review sample',accent:'#133555'})
  await download('pdf',4).expect(409)
  await download('unsupported').expect(400)
  const archive = (formats: string[], expectedVersion = 5) => agent.post(packRoute + '/export')
    .set('Origin', 'http://localhost:5173')
    .send({format:'zip', formats, expectedVersion, client:'Review sample', accent:'#133555'})
  await archive(['summary', 'xlsx'], 4).expect(409)
  await archive([]).expect(400)
  await archive(['summary','summary']).expect(400)
  const bundle = await archive(['summary', 'xlsx']).buffer(true).parse((res,done)=>{
    const chunks: Buffer[]=[]
    res.on('data',chunk=>chunks.push(Buffer.from(chunk))).on('end',()=>done(null,Buffer.concat(chunks)))
  }).expect(200).expect('Content-Type', /application\/zip/).expect('Cache-Control', /no-store/)
  assert.match(bundle.headers['content-disposition'], /-v5\.zip/)
  const names = Object.keys(unzipSync(bundle.body))
  assert.equal(names.length,2)
  assert.match(names[0], /^Latitude-summary-\w{8}-v5\.pdf$/)
  assert.match(names[1], /^Latitude-xlsx-\w{8}-v5\.xlsx$/)
  for(const format of ['pdf','summary','technical','roadmap','evidence','pptx','appendix','xlsx']) {
    const file=await download(format).buffer(true).parse((res,done)=>{
      const chunks: Buffer[]=[]
      res.on('data',chunk=>chunks.push(Buffer.from(chunk))).on('end',()=>done(null,Buffer.concat(chunks)))
    }).expect(200)
    assert.ok(file.headers['content-disposition'].includes('-v5.'))
    assert.equal(file.body.subarray(0,2).toString(), ['pptx','appendix','xlsx'].includes(format)?'PK':'%P')
    if (format === 'pptx' || format === 'appendix') {
      assert.match(file.headers['content-type'], /presentationml.presentation/)
      assert.ok(file.headers['content-disposition'].includes(format === 'pptx' ? 'Latitude-board-' : 'Latitude-appendix-'))
    }
    assert.ok(file.body.length>1000)
  }
  assert.equal((await refreshPack()).version,5)
  await write('/decision-asks').send({ask:'Approve the second trial?'}).expect(201)
  const nextPack=await refreshPack()
  assert.notEqual(nextPack.id,firstPack.id)
  assert.equal(nextPack.version,6)
  assert.equal((await pool.query('SELECT version FROM report_snapshots WHERE id=$1',[firstPack.id])).rows[0].version,5)

  const attested = await agent.post(`${opportunityPath}/value-attestations`).set('Origin', 'http://localhost:5173').send({
    expectedVersion: modelled.body.opportunity.version, rationale: 'Synthetic finance owner reviewed these source-linked inputs.', sourceArtifactIds: [sourceId],
    annualValueLow: 100000, annualValueBase: 120000, annualValueHigh: 140000,
    investmentRequiredLow: 10000, investmentRequiredBase: 12000, investmentRequiredHigh: 14000,
    valueFormula: 'Recorded volume times recorded unit benefit', valueSource: 'Synthetic email response', valueAssumptions: ['Synthetic measured input'],
  }).expect(200)
  assert.equal(attested.body.opportunity.valueValidated, true)
  const described = await agent.patch(opportunityPath).set('Origin', 'http://localhost:5173').send({
    expectedVersion: attested.body.opportunity.version, description: 'A clearer description with the same value inputs',
  }).expect(200)
  assert.equal(described.body.opportunity.valueValidated, true)
  const changed = await agent.patch(opportunityPath).set('Origin', 'http://localhost:5173').send({
    expectedVersion: described.body.opportunity.version,
    valueDriverInputs: { financialModel: { annualRecurringCost: null, adoptionRate: 0.5, benefitAllocation: 0.5, monthsBeforeBenefits: 6 } },
  }).expect(200)
  assert.equal(changed.body.opportunity.valueValidated, false)
  await agent.post(`${opportunityPath}/value-attestations`).set('Origin', 'http://localhost:5173').send({
    expectedVersion: changed.body.opportunity.version, rationale: 'Attempting to attest an incomplete cost model', sourceArtifactIds: [sourceId],
  }).expect(400)

  const attestPath = '/validations/'+reply.validationId+'/attest'
  const review = {expectedVersion:1, outcome:'confirmed',confidence:'medium',rationale:'Compared the exact statement with the source email.'}
  const confirmed = (await write(attestPath).send(review).expect(200)).body
  assert.equal(confirmed.validation.status,'validated')
  assert.equal(confirmed.validation.response,evidence.response)
  await write(attestPath).send(review).expect(409)
  const rejection = await write(attestPath).send({...review,expectedVersion:2,outcome:'rejected',rationale:'Superseded by subsequent written evidence.'}).expect(200)
  assert.equal(rejection.body.validation.outcome,'rejected')
  const update = await write('/inbox/sources').send({sections:[{sourceTitle:'Finance update',sourceType:'email',contributor:'Finance',notes:'Accounts payable reviews 4,000 invoices per month. Implementation cost is £19,000.'}]}).expect(200)
  const draft = (await write('/inbox/preview').send({ids:update.body.ids}).expect(200)).body.drafts[0]
  assert.equal(draft.match.id,finance.id)
  const link = {drafts:[{...draft,linkTo:{id:draft.match.id,version:draft.match.version}}]}
  const previousAmount = (await rows()).find(r=>r.id===finance.id)?.amount
  const followUp = (await write('/inbox/apply').send(link).expect(200)).body
  assert.deepEqual(followUp.linkedIds,[finance.id])
  assert.ok(followUp.addedQuotes>0)
  assert.equal((await rows()).find(r=>r.id===finance.id)?.amount,previousAmount)
  assert.equal((await write('/inbox/apply').send(link).expect(200)).body.skipped,1)

  const revisionSource=(await pool.query('SELECT id,version FROM assessment_validation_records WHERE opportunity_id=$1 AND source_artifact_id=$2',[finance.id,update.body.ids[0]])).rows[0]
  const revise=()=>agent.patch(base+'/opportunities/'+finance.id).set('Origin','http://localhost:5173')
  const financialReview={validationId:revisionSource.id,validationVersion:revisionSource.version,reason:'Confirmed the revised invoice count with Finance.'}
  const expectedVersion=(await rows()).find(r=>r.id===finance.id)?.version
  await revise().send({financialReview:{...financialReview,validationVersion:99},expectedVersion}).expect(409)
  await revise().send({financialReview,annualValue:10,expectedVersion}).expect(400)
  const revisedCase=(await revise().send({financialReview,expectedVersion}).expect(200)).body.opportunity
  assert.equal(revisedCase.valueDriverInputs.operationalDrivers.annualVolume,48000)
  assert.equal(revisedCase.valueValidated,false)
  assert.equal(revisedCase.valueSourceMetadata.revisions[0].validationId,revisionSource.id)
  assert.equal(revisedCase.valueSourceMetadata.revisions[0].previousVersion,expectedVersion)
  await revise().send({financialReview,expectedVersion}).expect(409)

  const charts = base + '/chart-plan'
  await participant.put(charts).set('Origin','http://localhost:5173').send({ expectedVersion: 0, plan: {} }).expect(403)
  const before = (await agent.get(charts).expect(200)).body
  assert.equal(before.version, 0)
  const savePlan = (effort: Record<string, number>) => agent.put(charts).set('Origin','http://localhost:5173')
    .send({ expectedVersion: 0, plan: { effort } })
  await savePlan({ [finance.id]: -2 }).expect(400)
  await savePlan({ '144d8c4b-4493-4a59-b926-9f7c804cdcf8': 9 }).expect(400)
  const version = async () => (await pool.query('SELECT report_revision FROM assessments WHERE id=$1',[assessmentId])).rows[0].report_revision
  const originalRevision = await version()
  await savePlan({ [finance.id]: 12.5 }).expect(200)
  assert.notEqual(await version(), originalRevision)
  await savePlan({ [finance.id]: 15 }).expect(409)
  const after = (await agent.get(charts).expect(200)).body
  assert.equal(after.version, 1)
  assert.equal(after.plan.effort[finance.id], 12.5)
  const cases = (await agent.get(base + '/opportunities').expect(200)).body.opportunities
  assert.ok(cases.find((item: { id: string }) => item.id === finance.id).functionName)

  const sendActual = (key: string, sourceId: string) => agent.put(charts).set('Origin','http://localhost:5173')
    .send({expectedVersion:1,plan:{ ...after.plan,realised:{[key]:{benefit:100,sourceId}} }})
  await sendActual('GBP:2999 Q1',batch.body.ids[0]).expect(400)
  await sendActual('GBP:2024 Q1',finance.id).expect(400)
  await sendActual('GBP:2024 Q1',batch.body.ids[0]).expect(200)
  const splitBenefit = (data: Record<string,unknown>) => agent.put(charts).set('Origin','http://localhost:5173')
    .send({expectedVersion:2,plan:{ ...after.plan,composition:{[finance.id]:data}}})
  await splitBenefit({cashablePct:60,marginPct:50}).expect(400)
  await splitBenefit({extraAvoidance:100,sourceId:finance.id}).expect(400)
  await splitBenefit({extraAvoidance:100,sourceId:batch.body.ids[0]}).expect(200)
  const amended = await refreshPack()
  const packed = (await pool.query('SELECT sections FROM report_snapshots WHERE id=$1',[amended.id])).rows[0].sections.reportContext
  assert.ok(packed.chartExhibits.some((chart: { kind: string, rows: unknown[][] }) =>
    chart.kind === 'effort' && chart.rows.some(row => row[1] === 12.5)))
  const standalone = (await write('/roadmap').send({title:'Calendar check',stage:'near_term',
    startDate:'2025-07-01',targetDate:'2025-07-31'}).expect(201)).body.initiative
  assert.equal(standalone.startDate,'2025-07-01')
  const assign = {capacity:{assignments:{[standalone.id]:{standaloneDays:2}}}}
  await agent.put(charts).set('Origin','http://localhost:5173').send({expectedVersion:3,plan:assign}).expect(200)
  await agent.delete(base+'/roadmap/'+standalone.id).set('Origin','http://localhost:5173')
    .query({expectedVersion:standalone.version}).expect(204)
  const cleaned = (await agent.get(charts).expect(200)).body
  assert.equal(cleaned.version,5)
  assert.deepEqual(cleaned.plan.capacity.assignments,{})
  await agent.put(charts).set('Origin','http://localhost:5173').send({expectedVersion:5,plan:after.plan}).expect(200)
  const register=(await agent.get('/api/organisations/'+organisationId+'/assessments').expect(200)).body.assessments
  const openProgress=(await agent.get(base+'/progress').expect(200)).body
  const listed=register.find((assessment:{id:string})=>assessment.id===assessmentId)
  assert.equal(listed.progress,openProgress.progress)
  assert.deepEqual(listed.progressBreakdown,openProgress.breakdown)
})
