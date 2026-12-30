import type { Paper, Preset, Project, Question, Field, Rule } from '../core/types'
import { defaultDesigns } from '../print/design'

export const uid = () => crypto.randomUUID()
export function newQuestion(): Question {
  return { mode: 'one', correct: 'A', right: 1, wrong: 0, blank: 0 }
}
export const nameField = (): Field => ({
  id: 'name',
  label: 'Name',
  role: 'name',
  splitName: true,
  kind: 'text',
  required: true,
  options: [],
})
export function newPaper(n = 1): Paper {
  return {
    id: uid(),
    title: 'Paper ' + n,
    year: '',
    code: 'P' + n,
    options: 4,
    fields: [nameField()],
    questions: Array.from({ length: 20 }, newQuestion),
    instructions: 'Use a dark pencil. Fill each circle completely. Rub out changes fully.',
  }
}
export function rankRule(id: string, label: string, min: number, max: number | null, color: string): Rule {
  return { id, label, by: 'rank', min, max, color, paperIds: [] }
}
export function customPreset(): Preset {
  return {
    name: 'New competition',
    season: String(new Date().getFullYear()),
    organisation: '',
    logo: undefined,
    papers: [newPaper()],
    awards: [],
    rounds: [],
    ties: 'share',
    designs: defaultDesigns(),
  }
}
export function createProject(preset: Preset, name?: string): Project {
  const now = new Date().toISOString()
  return {
    name: (name || [preset.name, preset.season].filter(Boolean).join(' ')).slice(0, 120).trim(),
    id: uid(),
    preset,
    scripts: [],
    roster: [],
    created: now,
    updated: now,
    confirmed: false,
    log: [{ at: now, message: 'Project created' }],
    sent: {},
  }
}
