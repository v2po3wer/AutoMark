import { createProject, customPreset, newQuestion, rankRule } from './presets'
import type { Field } from '../core/types'
import { ingest } from '../core/batch'
import { makeSheets } from '../scan/sheets'

function choice(id: string, label: string, options: string[]): Field {
  return { id, label, options, kind: 'choice', role: 'other', required: true }
}

/** Generate the example locally. Each name is printed on an uncoded sheet.
 * Two scripts have already been checked. The other two are ready for review.
 */
export async function demoProject() {
  const preset = customPreset()
  preset.name = 'Science Quiz'
  preset.season = ''
  preset.awards = [
    rankRule('gold', 'Gold', 1, 1, '#BF892B'),
    rankRule('silver', 'Silver', 2, 2, '#72869C'),
    rankRule('bronze', 'Bronze', 3, 3, '#A4673D'),
  ]
  const paper = preset.papers[0]
  paper.title = 'General science'
  paper.fields.push(choice('form', 'Form', ['A', 'B']), choice('house', 'House', ['Red', 'Blue']))
  paper.questions = Array.from({ length: 10 }, (_, i) => ({
    ...newQuestion(),
    correct: 'ABCD'[(3 * i + 1) % 4],
  }))
  const project = createProject(preset, preset.name + ' · Demo')
  project.sample = true
  const copies = ['Ari Moss', 'Zoe Lake', 'Kim Vale', 'Ivo Ash'].map((name, i) => ({
    paper,
    student: {
      name,
      code: '',
      email: '',
      paperId: paper.id,
      fields: { form: i % 2 ? 'B' : 'A', house: i === 1 || i === 2 ? 'Red' : 'Blue' },
    },
    marks: paper.questions.map((q, j) =>
      j < 9 - i ? q.correct : j === 9 ? '' : q.correct === 'A' ? 'B' : 'A'
    ),
  }))
  const bytes = await makeSheets(preset, copies)
  const file = new File([new Uint8Array(bytes)], 'Demo sheets.pdf', { type: 'application/pdf' })
  const { added, errors } = await ingest([file], project, 'standard', () => {}, new AbortController().signal)
  if (errors.length || added.length !== copies.length)
    throw new Error(errors[0] || 'Unable to create the demo scripts.')
  project.scripts = added.map((script, i) => {
    if (i >= 2) return script
    const { name, fields } = copies[i].student
    return { ...script, fields: { ...fields, name }, issues: [], status: 'reviewed' as const }
  })
  return project
}
