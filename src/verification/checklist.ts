import type { Project } from '../core/types'
import { paperTag } from '../scan/routing'
import { revision, tasks, type Check, type VerificationState } from './model'

type SignStatus = 'open' | 'changed' | 'done'
export const steps: Record<
  Check,
  {
    title: string
    detail: string
    action: string
    target: 'papers' | 'sheets' | 'scan' | 'register' | 'attendance' | 'awards' | 'delivery' | 'recovery'
  }
> = {
  key: {
    title: 'Check the key and scoring',
    detail: 'Compare every paper with an independent copy of the key or mark scheme.',
    action: 'Papers & keys',
    target: 'papers',
  },
  sheets: {
    title: 'Check the issued papers',
    detail: 'Match the codes and layout to the printed copies in the room.',
    action: 'Sheet designer',
    target: 'sheets',
  },
  scanner: {
    title: 'Check print and scanner quality',
    detail: 'Run the scanner test on the equipment in use. Skip this for manual-only entry.',
    action: 'Scan inbox',
    target: 'scan',
  },
  register: {
    title: 'Check who is expected',
    detail: 'Check the register, paper assignments and headcounts. Anonymous sheets can use counts alone.',
    action: 'Register',
    target: 'register',
  },
  collection: {
    title: 'Account for every script',
    detail: 'Count returned papers, verify attendance and explain any difference from the expected totals.',
    action: 'Attendance',
    target: 'attendance',
  },
  awards: {
    title: 'Verify awards and invitations',
    detail: 'Review ties, thresholds and invitations for later rounds.',
    action: 'Awards & rounds',
    target: 'awards',
  },
  documents: {
    title: 'Check recipients and documents',
    detail:
      'Spot-check names, awards, addresses and attachments. Keep printed handouts in distribution order.',
    action: 'Print & email',
    target: 'delivery',
  },
  backup: {
    title: 'Keep a recovery copy',
    detail: 'Save and verify a private project backup on a separate approved device.',
    action: 'Backups & history',
    target: 'recovery',
  },
}

// Schema parsing may reorder fields. Sort the keys of every object and omit
// undefined properties to make equivalent in-memory and imported data agree.
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable)
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return Object.fromEntries(entries.map(([k, v]) => [k, stable(v)]))
  }
  return value
}
/** Only visit data used by completed checks. A scanner check during setup
 * must not serialise an entire register, marking run or design library. */
function revisions(p: Project) {
  const { papers } = p.preset
  const stamps: Partial<Record<Check, string>> = {}
  let scriptList: string | undefined
  function scripts() {
    return (scriptList ??= revision(
      p.scripts.map((s) => [s.id, s.paperId, s.studentCode, s.status, !!s.absent, !!s.manual])
    ))
  }
  function stamp(task: Check): string {
    return (stamps[task] ??= calculate[task]())
  }
  const calculate: Record<Check, () => string> = {
    key: () => revision(papers.map((x) => [x.id, x.options, stable(x.questions), stable(x.scoring)])),
    scanner: () => revision(papers.map((paper) => [paperTag(paper), stable(paper.sheet)])),
    sheets: () =>
      revision(
        stamp('scanner'),
        papers.map((x) => [x.title, x.instructions]),
        stable(p.issuedSheets)
      ),
    register: () =>
      revision(
        p.roster.map((r) => [r.code, r.paperId, r.name, r.email, stable(r.fields)]),
        stable(p.expectedScripts),
        stable(p.setup)
      ),
    collection: () =>
      revision(stamp('register'), scripts(), stable(p.verification?.attendance), p.importWarnings),
    awards: () =>
      revision(
        scripts(),
        p.scripts.map((s) => [s.answers, s.unmarked, s.email, s.registerName, stable(s.fields)]),
        stamp('key'),
        p.preset.ties,
        stable(p.preset.tieBreaks),
        stable(p.preset.awards),
        stable(p.preset.rounds),
        stable(p.houseSettings)
      ),
    documents: () =>
      revision(
        stamp('awards'),
        stamp('register'),
        p.confirmed,
        p.name,
        papers.map((x) => [x.code, x.title, x.year]),
        p.preset.organisation,
        p.preset.season,
        p.preset.logo,
        stable(p.preset.designs),
        stable(p.communications),
        stable(p.addressRule)
      ),
    backup: () =>
      revision(
        stamp('documents'),
        stamp('collection'),
        stamp('sheets'),
        p.scripts.map((s) => [s.fingerprint, s.notes, stable(s.review)]),
        stable(p.progression),
        stable(p.roundLink),
        stable(p.imports),
        p.retiredCodes,
        stable(p.scenarios),
        stable(p.sent),
        stable(p.verification?.active),
        stable(p.verification?.history)
      ),
  }
  return stamp
}

function status(p: Project, key: Check, stamp: string): SignStatus {
  const saved = p.verification?.checklist?.[key]
  return saved ? (saved.stamp === stamp ? 'done' : 'changed') : 'open'
}
export function checklistStatus(project: Project, key: 'key' | 'scanner'): SignStatus {
  return status(project, key, revisions(project)(key))
}
export function eventChecklist(p: Project) {
  const stamp = revisions(p)
  return tasks.map((key) => ({
    key,
    ...steps[key],
    at: p.verification?.checklist?.[key]?.at,
    state: status(p, key, p.verification?.checklist?.[key] ? stamp(key) : ''),
  }))
}
export type EventChecklist = ReturnType<typeof eventChecklist>
export function signOff(p: Project, key: Check, at: string): VerificationState {
  const stamp = revisions(p)(key)
  const checklist = { ...p.verification?.checklist }
  if (status(p, key, stamp) === 'done') delete checklist[key]
  else checklist[key] = { at, stamp }
  return { ...p.verification, checklist }
}
