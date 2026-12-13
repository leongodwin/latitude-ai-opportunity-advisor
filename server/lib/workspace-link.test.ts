import assert from 'node:assert/strict'
import test from 'node:test'
import { readWorkspaceLink } from '../../src/lib/workspace-link'
test('deep links require a valid view and both workspace identifiers', () => {
  const id = '10000000-0000-4000-9000-000000000001'
  assert.deepEqual(
    readWorkspaceLink('?view=decision&organisationId=' + id + '&assessmentId=' + id + '&caseId=' + id),
    { invalid: false, view: 'decision', organisationId: id, assessmentId: id, caseId: id },
  )
  assert.deepEqual(readWorkspaceLink('?view=decision'), { invalid: true })
  assert.deepEqual(readWorkspaceLink('?view=none&organisationId=' + id + '&assessmentId=' + id), {
    invalid: true,
  })
  assert.equal(readWorkspaceLink('?invite=token'), null)
})

test('links only focus recognised review destinations', () => {
  const id='10000000-0000-4000-9000-000000000001'
  const query='?view=value&organisationId='+id+'&assessmentId='+id+'&caseId='+id+'&field='
  const review=readWorkspaceLink(query+'review')
  assert.ok(review && !review.invalid && review.caseId===id && review.field==='review')
  const target=readWorkspaceLink(query+'financialModel')
  assert.ok(target && !target.invalid && target.caseId===id && target.field==='financialModel')
  const other=readWorkspaceLink(query+'unrelated')
  assert.ok(other && !other.invalid && !other.field)
})
