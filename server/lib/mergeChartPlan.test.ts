import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeChartPlan} from '../../src/lib/mergeChartPlan'

test('Chart recovery preserves distinct edits, handles deletes and identifies contested amounts', () => {
  const result = mergeChartPlan({effort:{a:1,b:2,c:3,d:4}}, {effort:{a:5,b:2,d:6}}, {effort:{a:1,b:7,c:3,d:7}})
  assert.deepEqual(result.value,{effort:{a:5,b:7,d:6}})
  assert.deepEqual(result.conflicts,['effort / d'])
  const observation = (benefit:number,sourceId:string) => ({realised:{q:{benefit,sourceId}}})
  const merged = mergeChartPlan(observation(10,'a'),observation(5,'a'),observation(10,'b'))
  assert.deepEqual(merged.conflicts,['realised / q'])
  assert.deepEqual(merged.value,observation(5,'a'))
})
