import test from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import Papa from 'papaparse'
import { createProject, customPreset, newQuestion } from '../src/data/presets'
import { rankProject } from '../src/core/scoring'
import { staffTables } from '../src/analysis/staffExport'
import type { Script } from '../src/core/types'

test('unassigned counts omit excluded scans and keep active scans awaiting review', () => {
  const project = createProject(customPreset())
  const scan: Script = {
    id: 'one',
    batchId: 'batch',
    image: '',
    status: 'pending',
    paperId: '',
    page: 1,
    source: 'Example.pdf',
    fields: {},
    studentCode: '',
    email: '',
    answers: [],
    issues: [],
  }
  project.scripts = [scan, { ...scan, id: 'two', page: 2, status: 'excluded' }]
  const notes = () => strFromU8(unzipSync(staffTables(project, rankProject(project), false))['Read me.txt'])
  const first = notes()
  assert.match(first, /Pending review +1\r\nExcluded scripts +1\r\nUnassigned pages +1\r\n/)
  scan.status = 'excluded'
  assert.match(notes(), /Pending review +0\r\nExcluded scripts +2\r\nUnassigned pages +0\r\n/)
})

test('staff files report the question priorities actually compared on this paper', () => {
  const project = createProject(customPreset())
  const [paper] = project.preset.papers
  paper.questions = Array.from({ length: 4 }, newQuestion)
  paper.questions[1].voided = 'drop'
  paper.questions[2].voided = 'credit'
  project.preset.ties = 'all'
  project.preset.tieBreaks = [{ kind: 'order', from: 1, to: 4, order: [6, 4, 3, 2, 1] }]
  const priorities = () => {
    const files = unzipSync(staffTables(project, rankProject(project), false))
    return Papa.parse<string[]>(strFromU8(files['01 Papers.csv'])).data[1].at(-1)
  }
  assert.equal(priorities(), 'Question priority Q4, Q1')
  paper.questions[0].voided = 'credit'
  paper.questions[3].voided = 'drop'
  assert.equal(priorities(), 'Question priority (none on paper)')
})
