import test from 'node:test'
import assert from 'node:assert/strict'
import { dependencyCharts, dependencyNetwork } from './dependency-chart'
import type { ChartInitiative, ChartInput } from './chart-contract'

const root: ChartInitiative = {
  id:'a', title:'Foundation', status:'draft', startDate:'2028-02-28', targetDate:'2028-02-29',
}
const b = { ...root, id:'b', title:'Long branch', startDate:'2028-03-01', targetDate:'2028-03-05', dependencyIds:['a'] }
const c = { ...b, id:'c', title:'Short branch', targetDate:'2028-03-02' }
const d = { ...b, id:'d', title:'Decision', startDate:'2028-03-08', targetDate:'2028-03-08', dependencyIds:['b','c'] }
const data = (...initiatives:ChartInitiative[]): ChartInput => ({
  initiatives, validations:[], plan:{}, profile:{}, opportunities:[],
})

test('dependency DAG computes slack across joins, independent branches and ties using inclusive days', () => {
  const input = data(d,b,c,root)
  const graph = dependencyNetwork(input)
  assert.equal(graph.length,8)
  assert.deepEqual(graph.rows.map(r => r.slack),[0,0,3,0])
  assert.deepEqual(graph.rows[3].predecessors,[2,3])
  assert.deepEqual(dependencyCharts(input)[0].rows[3], [4,'Decision','2,3',1,'Critical','draft','2028-03-08',0])
  const tied = dependencyNetwork(data(root,b,{...c,targetDate:b.targetDate},d))
  assert.ok(tied.rows.every(row => row.path === 'Critical'))
  const parallel = dependencyNetwork(data(root,{...b,dependencyIds:[]}))
  assert.equal(parallel.length,5)
  assert.equal(parallel.rows.find(r => r.item.id === 'a')?.slack,3)
})

test('cycles mark actual members, exclude cancelled work and withhold durations for missing dates', () => {
  const cycle = dependencyNetwork(data({...root, dependencyIds:['b']},b,c))
  assert.equal(cycle.length,null)
  assert.deepEqual(cycle.rows.filter(r => r.cycle).map(r => r.item.id),['a','b'])
  assert.equal(cycle.rows.find(r => r.item.id === 'c')?.status,'waiting')
  const cancelled = dependencyNetwork(data({...root,status:'cancelled'},b))
  assert.equal(cancelled.rows.length,1)
  assert.equal(cancelled.rows[0].status,'missing')
  assert.equal(cancelled.length,null)
  const partial = dependencyNetwork(data({...root,startDate:null},b))
  assert.equal(partial.rows[0].duration,null)
  assert.equal(partial.rows[1].slack,null)
  assert.equal(dependencyNetwork(data(root,{...b,startDate:root.targetDate})).length,null)
  assert.equal(dependencyCharts(data()).length,0)
})

test('recorded blockers propagate across the network without inventing delay durations', () => {
  const graph = dependencyNetwork(data({...root,status:'blocked'},b,c,d))
  assert.equal(graph.length,8)
  assert.deepEqual(graph.rows.map(row => row.status),['blocked','waiting','waiting','waiting'])
})
