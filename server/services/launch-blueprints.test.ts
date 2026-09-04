import assert from 'node:assert/strict'
import test from 'node:test'
import { buildLaunchBlueprint } from './launch-blueprints'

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
