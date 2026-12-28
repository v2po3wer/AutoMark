import { checkPreset } from '../core/archive'
import { validKey, writtenConflict } from '../core/response'
import { maxScore } from '../core/scoring'
import type { Paper, Preset, Project } from '../core/types'
import { layout } from '../scan/layout'
import { sheetConflict } from '../sheets/issue'
import {
  expectedOf,
  planOf,
  sitting,
  stillCurrent,
  structureIssue,
  sameSettings,
  type Draft,
  type Step,
} from './draft'

export type Finding = {
  severity: 'error' | 'note'
  step: Step
  message: string
  paper?: string
}
export type Prepared = {
  patch: Partial<Project>
  invalidate: boolean
  project: Project
}
export type Inspection = {
  findings: Finding[]
  prepared?: Prepared
}

/** Summarise only edits that would be committed. Do not expose answer values or candidate data. */
export function pendingChanges(before: Project, after: Project) {
  const old = before.preset
  const next = after.preset
  const general: string[] = []
  if (old.name !== next.name || old.season !== next.season || old.organisation !== next.organisation)
    general.push('Competition details')
  if (!sameSettings(before.setup, after.setup)) general.push('Timetable and printing plan')
  if (!sameSettings(before.expectedScripts, after.expectedScripts)) general.push('Headcounts')
  if (!sameSettings(old.awards, next.awards)) general.push('Certificates')
  if (!sameSettings(old.rounds, next.rounds)) general.push('Invitations')
  if (old.ties !== next.ties || !sameSettings(old.tieBreaks, next.tieBreaks)) general.push('Tie policy')
  const papers = new Map<string, string[]>()
  const prior = new Map(old.papers.map((p) => [p.id, p]))
  for (const p of next.papers) {
    const src = prior.get(p.id)
    if (!src) {
      papers.set(p.id, ['New paper'])
      continue
    }
    if (p === src) continue
    const parts: string[] = []
    if (
      src.title !== p.title ||
      src.code !== p.code ||
      src.year !== p.year ||
      src.instructions !== p.instructions
    )
      parts.push('Paper details')
    if (!sameSettings(src.fields, p.fields)) parts.push('Candidate fields')
    if (src.options !== p.options) parts.push('MCQ options')
    if (src.questions.length !== p.questions.length)
      parts.push(src.questions.length + ' → ' + p.questions.length + ' questions')
    const touched = p.questions.flatMap((q, i) => (!sameSettings(q, src.questions[i]) ? [i + 1] : []))
    if (touched.length && touched.length <= 4) parts.push(touched.map((i) => 'Q' + i).join(', ') + ' edited')
    else if (touched.length) parts.push(touched.length + ' question positions edited')
    if (!sameSettings(src.scoring, p.scoring)) parts.push('Total score settings')
    if (parts.length) papers.set(p.id, parts)
  }
  return { general, papers }
}

function text(e: unknown) {
  return e instanceof Error ? e.message : 'Check this setting.'
}

export function layoutError(paper: Paper) {
  try {
    layout(paper)
    return ''
  } catch (e) {
    return text(e)
  }
}

function headline(preset: Preset) {
  return [preset.name, preset.season].filter(Boolean).join(' ').slice(0, 120).trim()
}

/** Summarise potentially surprising defaults, never rewrite them automatically. */
export function recommendations(draft: Draft): Finding[] {
  const notes: Finding[] = []
  const registered = new Map<string, number>()
  for (const r of draft.source.roster) registered.set(r.paperId, (registered.get(r.paperId) ?? 0) + 1)
  for (const p of draft.preset.papers) {
    const note = (step: Step, message: string) => notes.push({ severity: 'note', step, paper: p.id, message })
    const keyed = p.questions.filter((q) => q.mode !== 'written' && !q.voided)
    if (keyed.length > 1 && keyed.every((q) => q.correct === keyed[0].correct))
      note('papers', 'The same key appears on every automatically marked question. Check for starter values.')
    else {
      let run = 0
      for (const [i, q] of p.questions.entries()) {
        if (!q.voided && (q.correct === 'A' || q.correct === '0')) {
          run = p.questions[i - 1]?.mode === q.mode ? run + 1 : 1
          if (run >= 4) {
            note('papers', 'Check repeated starter values from Q' + (i - 2) + ' before marking.')
            break
          }
        } else run = 0
      }
    }
    if (p.questions.some((q) => q.mode === 'integer' && !q.integerGrid && !q.voided))
      note(
        'papers',
        'Integer boxes need transcription. Use a digit grid to read shaded answers automatically.'
      )
    if (p.questions.every((q) => q.voided)) note('papers', 'All questions have been cancelled or credited.')
    if (p.questions.some((q) => !q.voided && (q.wrong > q.right || q.blank > q.right)))
      note('scoring', 'A wrong or blank answer earns more than a correct answer.')
    const count = registered.get(p.id) ?? 0
    const mode = sitting(draft, p.id).registration
    if (mode !== 'open' && !count)
      note('candidates', 'Personalised printing needs a register. Import one after applying setup.')
    else if (mode === 'register' && draft.targets[p.id]?.trim() && count !== Number(draft.targets[p.id]))
      note('candidates', 'The expected headcount differs from the number of registered candidates.')
    else if (mode === 'mixed' && draft.targets[p.id]?.trim() && count > Number(draft.targets[p.id]))
      note('candidates', 'The register is larger than the expected headcount.')
    if (mode !== 'register' && !p.fields.some((f) => f.role === 'name'))
      note(
        'candidates',
        'Blank sheets have no name field. Keep a separate way to identify each script if needed.'
      )
    if (
      (draft.preset.tieBreaks ?? []).some(
        (t) =>
          (!t.paperId || t.paperId === p.id) &&
          ((t.kind === 'order' && t.order?.some((i) => i > p.questions.length)) ||
            (['last', 'range', 'rangeMarks'].includes(t.kind) && t.to > p.questions.length))
      )
    )
      note('awards', 'A tiebreak refers to questions beyond the end of this paper.')
    const ceiling = maxScore(p)
    if (
      [...draft.preset.awards, ...draft.preset.rounds].some(
        (r) =>
          r.by === 'score' &&
          r.min > ceiling &&
          !r.policy?.group &&
          (!r.paperIds.length || r.paperIds.includes(p.id))
      )
    )
      note('awards', 'A score threshold is above the maximum for this paper.')
    const bands = draft.preset.awards.filter((r) => !r.paperIds.length || r.paperIds.includes(p.id))
    if (bands.slice(0, -1).some((r) => r.by === 'rank' && r.min === 1 && r.max === null && !r.policy))
      note(
        'awards',
        'A participation rule precedes other awards. Only the first matching certificate is assigned.'
      )
  }
  return notes
}

/** Validate on entry to Checks and re-run against the current project immediately before apply. */
export function inspect(draft: Draft, live: Project): Inspection {
  const findings: Finding[] = []
  function fail(step: Step, message: string, paper?: string) {
    findings.push({ severity: 'error', step, message, paper })
  }
  if (!stillCurrent(draft, live)) {
    fail(
      'event',
      'The project changed outside the assistant. Reload the latest setup before applying changes.'
    )
    return { findings }
  }
  const raw = draft.preset
  const patch: Partial<Project> = {}
  if (!raw.name.trim()) fail('event', 'Enter a competition name.')
  const codes = new Set<string>()
  for (const p of raw.papers) {
    const code = p.code.trim().toLowerCase()
    if (!code || !p.title.trim()) fail('papers', 'Enter a title and a code for each paper.', p.id)
    else if (codes.has(code)) fail('papers', 'Give this paper a unique code.', p.id)
    codes.add(code)
    const size = layoutError(p)
    if (size) fail('papers', size, p.id)
    const invalid = p.questions.findIndex((q) => !validKey(q, p.options))
    if (invalid >= 0) fail('papers', 'Check the key or maximum mark for Q' + (invalid + 1) + '.', p.id)
    if (p.scoring?.ceiling != null && p.scoring.floor != null && p.scoring.floor > p.scoring.ceiling)
      fail('scoring', 'The minimum total exceeds the maximum.', p.id)
  }
  try {
    const plan = planOf(draft)
    if (!sameSettings(plan, live.setup)) patch.setup = plan
  } catch (e) {
    fail(text(e).includes('duration') ? 'papers' : 'event', text(e))
  }
  try {
    const counts = expectedOf(draft)
    if (!sameSettings(counts, live.expectedScripts)) patch.expectedScripts = counts
  } catch (e) {
    fail('candidates', text(e))
  }
  const shape = structureIssue(live, raw)
  if (shape) fail('papers', shape)
  const marks = writtenConflict(live, raw)
  if (marks) fail('scoring', marks)
  if (!findings.length) {
    try {
      const preset = checkPreset(raw)
      const conflict = sheetConflict(live, preset)
      if (conflict) fail('papers', conflict)
      if (raw !== live.preset && !sameSettings(preset, live.preset)) {
        if (live.roundLink)
          fail('papers', 'Change the linked paper in its original project before importing results.')
        else {
          patch.preset = preset
          if (live.name === headline(live.preset) && headline(preset) !== live.name)
            patch.name = headline(preset)
        }
      }
    } catch (e) {
      const message = text(e)
      const step = /awards|rounds|ties|tieBreak/i.test(message)
        ? 'awards'
        : /field/i.test(message)
          ? 'candidates'
          : 'papers'
      fail(step, message)
    }
  }
  findings.push(...recommendations(draft))
  if (findings.some((f) => f.severity === 'error')) return { findings }
  return { findings, prepared: { patch, project: { ...live, ...patch }, invalidate: !!patch.preset } }
}
