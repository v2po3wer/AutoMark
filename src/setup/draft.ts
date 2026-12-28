import type { Paper, Project, Preset } from '../core/types'
import { csv } from '../core/io'
import { maxScore } from '../core/scoring'
import { parseCounts } from '../workspace/counts'
import {
  activeSetup,
  endTime,
  registrationLabel,
  setupPlanSchema,
  sittingFor,
  type SetupPlan,
  type Sitting,
} from './plan'
import { integerValue, shapeLock } from './builder'

export const steps = ['event', 'papers', 'candidates', 'scoring', 'awards', 'checks'] as const
export type Step = (typeof steps)[number]
export const stepName: Record<Step, string> = {
  event: 'Event',
  papers: 'Papers',
  candidates: 'Candidates',
  scoring: 'Scoring',
  awards: 'Awards',
  checks: 'Checks',
}

export type Draft = {
  source: Project
  preset: Preset
  plan: SetupPlan
  targets: Record<string, string>
  durations: Record<string, string>
}

export function draftOf(source: Project): Draft {
  const entries = (value: (id: string) => string) =>
    Object.fromEntries(source.preset.papers.map((p) => [p.id, value(p.id)]))
  return {
    source,
    preset: source.preset,
    plan: source.setup ?? { papers: {} },
    targets: entries((id) =>
      Object.hasOwn(source.expectedScripts ?? {}, id) ? String(source.expectedScripts![id]) : ''
    ),
    durations: entries((id) => String(sittingFor(source, id).duration ?? '')),
  }
}
export function sitting(draft: Draft, id: string) {
  return sittingFor({ setup: draft.plan, roster: draft.source.roster }, id)
}
export function withSitting(draft: Draft, id: string, patch: Partial<Sitting>): Draft {
  return {
    ...draft,
    plan: { ...draft.plan, papers: { ...draft.plan.papers, [id]: { ...sitting(draft, id), ...patch } } },
  }
}
export function withPaper(draft: Draft, id: string, patch: Partial<Paper>): Draft {
  return {
    ...draft,
    preset: {
      ...draft.preset,
      papers: draft.preset.papers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    },
  }
}

/** Keep original papers and bound rules. Only an unsaved addition may be discarded here. */
export function withoutAddedPaper(draft: Draft, id: string): Draft {
  if (draft.source.preset.papers.some((p) => p.id === id))
    throw new Error('Use Papers & keys to remove a saved paper.')
  if ([...draft.preset.awards, ...draft.preset.rounds].some((r) => r.paperIds.includes(id)))
    throw new Error('Remove the new rules for this paper first.')
  const preset = { ...draft.preset, papers: draft.preset.papers.filter((p) => p.id !== id) }
  const targets = { ...draft.targets },
    durations = { ...draft.durations }
  delete targets[id]
  delete durations[id]
  return { ...draft, preset, targets, durations, plan: activeSetup(preset, draft.plan)! }
}

export function planOf(draft: Draft) {
  const plan = activeSetup(draft.preset, draft.plan)!
  const papers = { ...plan.papers }
  for (const paper of draft.preset.papers) {
    const input = draft.durations[paper.id] ?? ''
    if (!input && !Object.hasOwn(papers, paper.id)) continue
    const duration = input ? integerValue(input, 1, 1440, paper.code + ' duration') : undefined
    papers[paper.id] = { ...sitting(draft, paper.id), duration }
  }
  const result = setupPlanSchema.safeParse({ ...plan, papers })
  if (!result.success)
    throw new Error('Check the sitting date, times and venue. ' + result.error.issues[0].message)
  const next = result.data
  return next.date || next.time || next.venue || Object.keys(next.papers).length ? next : undefined
}

export function expectedOf(draft: Draft) {
  const valid = parseCounts(draft.targets)
  if (!valid.counts) throw new Error(valid.error)
  const expected = Object.entries(valid.counts)
  return expected.length ? Object.fromEntries(expected) : undefined
}

export function stillCurrent(draft: Draft, live: Project) {
  const p = draft.source
  // Appending a log entry alone is safe. Replacing scripts while editing is not.
  return (
    p.id === live.id &&
    p.preset === live.preset &&
    p.setup === live.setup &&
    p.roster === live.roster &&
    p.scripts === live.scripts &&
    p.issuedSheets === live.issuedSheets &&
    p.expectedScripts === live.expectedScripts &&
    p.roundLink === live.roundLink &&
    p.confirmed === live.confirmed
  )
}

/** Order by the local start, keeping simultaneous papers in the organiser's order. */
export function runningOrder(draft: Draft) {
  return draft.preset.papers
    .map((paper) => {
      const session = sitting(draft, paper.id)
      const start = session.time || draft.plan.time
      const input = draft.durations[paper.id]?.trim() || ''
      const duration = /^\d+$/.test(input) && +input >= 1 && +input <= 1440 ? +input : undefined
      return { paper, registration: session.registration, start, duration, end: endTime(start, duration) }
    })
    .sort((a, b) => (a.start || '99:99').localeCompare(b.start || '99:99'))
}

/** Export the schedule without imported candidate details, keys or marks. */
export function timetable(draft: Draft) {
  const setup = planOf(draft)
  const targets = expectedOf(draft)
  const rows = runningOrder(draft).map(({ paper, start, duration, end, registration }) => {
    return [
      draft.preset.name,
      draft.preset.season,
      paper.code,
      paper.title,
      paper.year,
      setup?.date ?? '',
      setup?.venue ?? '',
      start ?? '',
      duration ?? '',
      end,
      registrationLabel[registration],
      targets?.[paper.id] ?? '',
      paper.questions.length,
      maxScore(paper),
    ]
  })
  return csv([
    [
      'Competition',
      'Season',
      'Code',
      'Paper',
      'Year',
      'Date',
      'Venue',
      'Start',
      'Minutes',
      'Finish',
      'Printing plan',
      'Expected',
      'Questions',
      'Maximum',
    ],
    ...rows,
  ])
}

/** Plain project data. Optional unset values and differing property order are equivalent.
 * Short-circuit shared subtrees, especially embedded document artwork. */
export function sameSettings(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a))
    return Array.isArray(b) && a.length === b.length && a.every((v, i) => sameSettings(v, b[i]))
  if (Array.isArray(b)) return false
  const entries = (source: object) => Object.entries(source).filter(([, v]) => v !== undefined)
  const left = entries(a)
  return (
    left.length === entries(b).length &&
    left.every(
      ([key, value]) => Object.hasOwn(b, key) && sameSettings(value, (b as Record<string, unknown>)[key])
    )
  )
}

export function structureIssue(project: Project, next: Preset) {
  const old = new Map(project.preset.papers.map((p) => [p.id, p]))
  for (const paper of next.papers) {
    const original = old.get(paper.id)
    if (!original || paper === original) continue
    const lock = shapeLock(project, paper.id)
    if (!lock) continue
    if (
      paper.code !== original.code ||
      paper.options !== original.options ||
      paper.questions.length !== original.questions.length ||
      paper.questions.some((q, i) => {
        const originalQ = original.questions[i]
        return (
          q.mode !== originalQ.mode ||
          (q.integerDigits ?? 3) !== (originalQ.integerDigits ?? 3) ||
          !!q.integerSigned !== !!originalQ.integerSigned ||
          !!q.integerGrid !== !!originalQ.integerGrid
        )
      }) ||
      !sameSettings(paper.fields, original.fields)
    )
      return original.code + ' · ' + lock
  }
  return ''
}
