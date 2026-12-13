import assert from 'node:assert/strict'
import test from 'node:test'
import { applyProcessPackBlueprintItem, buildLaunchBlueprint } from './launch-blueprints'

test('applying a blueprint writes supplied activity positions and preserves a shared process on replay', async () => {
  const stored: Array<{ name: string; id: string; sortOrder: number }> = []
  const query = async (sql: string, parameters: unknown[]) => {
    if (sql.includes("kind = 'function'")) return { rows: [{ id: 'function' }] }
    if (sql.includes("kind = 'process'")) return { rows: [{ id: 'process' }] }
    if (sql.includes("kind = 'activity'")) {
      assert.match(sql, /sort_order AS "sortOrder"/)
      return { rows: stored.slice() }
    }
    if (sql.includes('INSERT INTO knowledge_items')) {
      assert.match(sql, /description, sort_order, created_by/)
      assert.match(sql, /'activity', \$3, \$4, \$5, \$6, \$6/)
      const record = { id: String(stored.length), name: String(parameters[2]), sortOrder: Number(parameters[4]) }
      stored.push(record)
      return { rows: [record] }
    }
    return { rows: [] }
  }
  const client = { query } as unknown as Parameters<typeof applyProcessPackBlueprintItem>[0]
  const activities = ['Receive invoice', 'Validate invoice', 'Approve', 'Archive']
  const apply = () => applyProcessPackBlueprintItem(client, {
    organisationId: 'org', assessmentId: 'assessment', userId: 'owner',
    proposal: { proposedChanges: {
      functionName: 'Finance', processName: 'Invoice handling', evidencePrompts: [],
      activities: activities.map(name => ({ name, description: name })),
    } },
  })
  await apply()
  await apply()
  assert.deepEqual(stored.map(row => row.name), activities)
  assert.deepEqual(stored.map(row => row.sortOrder), [1, 2, 3, 4])
  activities.push('Notify supplier')
  await apply()
  assert.equal(stored.at(-1)?.sortOrder, 5)
})

test('buildLaunchBlueprint tailors reviewed launch seeds to assessment depth', () => {
  const rapid = buildLaunchBlueprint({
    depth: 'rapid',
    selectedTemplateIds: [],
    existingProcessNames: [],
  })
  const deep = buildLaunchBlueprint({
    depth: 'deep',
    selectedTemplateIds: [],
    existingProcessNames: [],
  })

  assert.ok(rapid.some((proposal) => proposal.kind === 'launch_blueprint_process_pack'))
  assert.ok(deep.length > rapid.length)
  assert.ok(deep.some((proposal) =>
    proposal.itemKey === 'discovery:sales-proposal-copilot',
  ))
  assert.ok(rapid.every((proposal) => proposal.group?.strategy === 'ordered_atomic'))
})

test('buildLaunchBlueprint skips already-selected discovery and process items', () => {
  const proposals = buildLaunchBlueprint({
    depth: 'standard',
    selectedTemplateIds: ['finance', 'finance-ap-manager', 'finance-invoice-handling'],
    existingProcessNames: ['Accounts payable'],
  })

  assert.equal(proposals.some((proposal) => proposal.itemKey === 'process-pack:accounts-payable'), false)
  assert.equal(proposals.some((proposal) => proposal.itemKey === 'discovery:finance-invoice-handling'), false)
})

test('buildLaunchBlueprint uses brief inputs and exclusions to tailor recommendations', () => {
  const proposals = buildLaunchBlueprint({
    depth: 'standard',
    selectedTemplateIds: [],
    existingProcessNames: [],
    goals: 'Improve sales proposal reuse and commercial response quality',
    exclusions: ['finance'],
    technologyConstraints: ['CRM', 'content library'],
  })

  assert.equal(proposals.some((proposal) => proposal.itemKey.includes('finance')), false)
  assert.ok(proposals.every((proposal) => proposal.proposedChanges.scopeExclusions))
})
