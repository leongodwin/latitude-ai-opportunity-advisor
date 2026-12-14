import assert from 'node:assert/strict'
import test from 'node:test'
import { extractReadiness } from './readiness-extraction'

const teams = ['Finance', 'Customer service', 'Operations']

test('one workshop covers 17 ratings across three functions and keeps an unmentioned change score missing', () => {
  const text = [
    'Finance: data quality 3/5, skills 3/5, technology 4/5, governance 2/5, sponsorship 5/5, change readiness 3/5.',
    'Customer service: data quality 4/5, skills 3/5, technology 3/5, governance 2/5, sponsorship 4/5, change readiness 3/5.',
    'Operations: data quality is poor, skills are basic, technology 3/5, governance 1/5, sponsorship 3/5.',
  ].join('\n')
  const results = extractReadiness(text, teams)
  assert.deepEqual(results.map(r => r.score), [3, 3, 4, 2, 5, 3, 4, 3, 3, 2, 4, 3, 2, 2, 3, 1, 3])
  assert.equal(results.filter(r => r.basis === 'explicit').length, 15)
  assert.ok(results.every(row => text.includes(row.quote)))
  assert.deepEqual(results.filter(r => r.basis === 'inferred').map(r => [r.functionName, r.dimension, r.quote]), [
    ['Operations', 'data', 'Operations: data quality is poor'], ['Operations', 'skills', 'skills are basic'],
  ])
})

test('interview responses can use a linked function and a transcript can explicitly switch teams', () => {
  const text = 'WEBVTT\n\n00:00:00.000 --> 00:00:02.240\n<v Lee>AI literacy is rated 3 out of 5. Governance: 2 / 5.</v>\n\n' +
    '00:00:03.000 --> 00:00:09.099\n<v Kai>Customer support: infrastructure is strong; leadership support: 4/5</v>'
  const results = extractReadiness(text, teams, 'finance')
  assert.deepEqual(results.map(r => [r.functionName, r.dimension, r.score, r.basis]), [
    ['Finance', 'skills', 3, 'explicit'], ['Finance', 'governance', 2, 'explicit'],
    ['Customer service', 'technology', 4, 'inferred'], ['Customer service', 'sponsorship', 4, 'explicit'],
  ])
  assert.ok(results.every(r => text.includes(r.quote)))
})

test('conflicting observations remain distinct, repeated quotes collapse, targets and questions are skipped', () => {
  const text = 'Finance\nSkills: 2/5; skills 2 out of 5. Skills 3/5.\n' +
    'What if governance is 5/5?\nTarget: skills 5/5, data quality 4/5.\nBaseline: governance 1/5.'
  assert.deepEqual(extractReadiness(text, teams).map(r => [r.dimension, r.score]), [
    ['skills', 2], ['skills', 3], ['governance', 1],
  ])
  const plain = extractReadiness('We have no executive sponsor. No staff are trained.', teams, 'Finance')
  assert.deepEqual(plain.map(r => [r.dimension, r.score, r.basis]), [
    ['sponsorship', 1, 'inferred'], ['skills', 1, 'inferred'],
  ])
})

test('ambiguous, unrelated, future, negated and out of range statements cannot receive ratings', () => {
  for (const text of [
    'Finance and Operations: data quality 3/5',
    'Legal: data quality 5/5; skills: 5/5',
    'Sponsorship is not strong. Skills are unknown. Governance is not 5/5.',
    'Our pilot should reach technology 4/5. We want skills 3/5 by 2027.',
    'We will reach skills 3/5, governance 4/5.\nTarget scores\nFinance: governance 5/5\nOps: technology 5/5',
    'There are no sponsor concerns. We process and change 3,000 orders each month.',
    'Skills 3.5/5; change 4/10; governance 5/50; sponsorship 6/5; technology 2.1',
    'Readiness 4/5. We process 5,000 records and change 3 orders daily. Data quality is high priority.',
    'Q: What is your governance rating? Technology 5/5?',
  ]) assert.deepEqual(extractReadiness(text, teams, 'Finance'), [], text)
  assert.deepEqual(extractReadiness('Data quality: 5/5.', teams), [])
  assert.deepEqual(extractReadiness('Data quality: 5/5.', teams, 'Legal'), [])
})

test('a current score can follow planning notes and a target section', () => {
  const text = 'We plan to interview Finance. Governance 2/5. Target: governance 5/5. Current data: 3/5.'
  assert.deepEqual(extractReadiness(text, teams).map(r => [r.dimension, r.score]), [
    ['governance', 2], ['data', 3],
  ])
})

test('case-insensitive function names and custom labels are matched literally', () => {
  assert.deepEqual(extractReadiness('R&D (East): risk controls = 4; readiness for change is moderate.', ['R&D (East)'])
    .map(row => [row.dimension, row.score]), [['governance', 4], ['change', 3]])
  assert.deepEqual(extractReadiness('service desk: skills 3/5', ['Customer service', 'Customer support']), [])
})
