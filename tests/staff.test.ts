import { fixturePreset } from './fixture'
import test from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import Papa from 'papaparse'
import { createProject, newQuestion } from '../src/data/presets'
import { rankProject, standardScoring } from '../src/core/scoring'
import { staffTables } from '../src/analysis/staffExport'
import type { Script } from '../src/core/types'
test('staff files match the whole cohort with optional pupil details, varied paper sizes and tie cutoffs', () => {
  const project = createProject(fixturePreset())
  const [a, b] = project.preset.papers
  b.options = 3
  b.questions = [newQuestion()]
  b.scoring = { ...standardScoring, start: 15 }
  function script(id: string): Script {
    return {
      id,
      status: 'reviewed',
      paperId: a.id,
      studentCode: '',
      batchId: '1',
      fields: { name: 'Example pupil ' + id },
      email: 'example' + id + '@school.invalid',
      answers: a.questions.map((q) => q.correct),
      issues: [],
      image: '',
      source: 'Run.pdf',
      page: +id,
    }
  }
  project.scripts = [
    script('1'),
    script('2'),
    { ...script('3'), paperId: b.id, answers: ['A'] },
    { ...script('4'), status: 'pending' },
  ]
  const rows = rankProject(project)
  const files = unzipSync(staffTables(project, rows, true))
  const table = (file: string) => Papa.parse<string[]>(strFromU8(files[file])).data
  const papers = table('01 Papers.csv')
  assert.deepEqual(papers[1].slice(0, 7), ['P7', '7', 'Provisional', '2', '1', '0', '125'])
  assert.deepEqual(papers[2].slice(6, 9), ['16', '16', '16'])
  assert.equal(papers[3][6], '125')
  assert.equal(papers[3][7], '')
  const rules = table('02 Cutoffs.csv')
  assert.deepEqual(rules[1].slice(5), ['2', '125', '125', '1', '1'])
  assert.deepEqual(rules[2].slice(5), ['0', '', '', '', ''])
  const questions = table('03 Questions.csv')
  assert.equal(questions.length, 52)
  assert.ok(questions.every((row) => row.length === questions[0].length))
  assert.equal(questions[26].at(-1), '')
  assert.equal(table('04 Results.csv').length, 4)
  assert.ok(!strFromU8(files['04 Results.csv']).includes('@school.'))
  assert.match(table('05 Score checks.csv').at(-1)![6], /15/)
  const anonymous = unzipSync(staffTables(project, rows, false))
  assert.equal(Object.keys(anonymous).length, 4)
  assert.ok(Object.values(anonymous).every((v) => !strFromU8(v).includes('Example pupil')))
})

test('a contact field on another paper cannot leak into a like-named staff export column', () => {
  const project = createProject(fixturePreset())
  const [a, b] = project.preset.papers
  a.fields.push({ id: 'club', label: 'Club', kind: 'text', role: 'other', required: false, options: [] })
  b.fields.push({ id: 'mail', label: 'Club', kind: 'text', role: 'email', required: false, options: [] })
  const address = 'private@example.invalid'
  const first: Script = {
    id: 'A',
    batchId: '1',
    image: '',
    status: 'reviewed',
    paperId: a.id,
    page: 1,
    source: 'paper.pdf',
    fields: { name: 'First', club: 'Orchestra' },
    studentCode: '11',
    email: '',
    answers: a.questions.map((q) => q.correct),
    issues: [],
  }
  project.scripts = [
    first,
    {
      ...first,
      id: 'B',
      paperId: b.id,
      page: 2,
      studentCode: '12',
      fields: { name: 'Second', mail: address },
      email: address,
    },
  ]
  const staff = unzipSync(staffTables(project, rankProject(project), true))
  assert.ok(strFromU8(staff['04 Results.csv']).includes('Orchestra'))
  assert.ok(Object.values(staff).every((v) => !strFromU8(v).includes(address)))
})
