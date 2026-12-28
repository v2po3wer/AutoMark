import type { Result } from '../core/types'
import { validResponse } from '../core/response'
import {
  type Round,
  type RoundDefinition,
  type RoundEntry,
  type Response,
  type RoundEvent,
  type MarkChange,
  type Selection,
  selectionSchema,
  definitionError,
  unresolved,
  validEntry,
} from './model'
import { type Candidate, selectionIds, snapshot, roundWarnings, sourceChanges } from './link'

// Bound detailed history by its serialised size. Keep descriptions for large imports.
const detailLimit = 4_000_000
export function canUndoImport(changes: MarkChange[]) {
  return JSON.stringify(changes).length <= detailLimit
}

function allowChanges(round: Round) {
  if (round.confirmedAt) throw new Error('Reopen the round to change confirmed marks.')
}
export function record(round: Round, event: Omit<RoundEvent, 'at'>): Round {
  const history = [...round.history.slice(-499), { ...event, at: new Date().toISOString() }]
  // Keep event descriptions for 500 operations. Retain exact old and new
  // mark values for recent operations without repeatedly storing entire grids.
  let remaining = detailLimit
  for (let i = history.length - 1; i >= 0; i--) {
    const { changes, ...rest } = history[i]
    if (!changes) continue
    if (remaining >= 0) remaining -= JSON.stringify(changes).length
    if (remaining < 0) history[i] = rest
  }
  return { ...round, history }
}

export function createRound(
  d: RoundDefinition,
  sourceId: string | undefined,
  s: Selection,
  pool: Candidate[],
  selected: Set<string>
): Round {
  const error = definitionError(d)
  if (error) throw new Error(error)
  if (!selected.size) throw new Error('Choose at least one candidate.')
  const empty: Round = {
    ...d,
    title: d.title.trim(),
    id: crypto.randomUUID(),
    sourceId,
    selection: s,
    eligibleIds: [],
    entries: [],
    history: [],
  }
  const r = addEntrants(empty, pool, selected, s)
  return record(r, { kind: 'create', message: 'Created round with ' + r.entries.length + ' entrants.' })
}

/** Adding people assigns new numbers. Existing numbers, even if withdrawn,
 * are reserved for as long as any printed copies might be in circulation. */
function addEntrants(round: Round, pool: Candidate[], adds: Set<string>, selection: Selection): Round {
  if (
    !selectionSchema.safeParse(selection).success ||
    (round.sourceId && (selection.kind === 'invite' || selection.paperId))
  )
    throw new Error('Choose a valid entry rule.')
  const selected = pool.filter((c) => adds.has(c.scriptId))
  const already = new Set(round.entries.map((e) => e.scriptId))
  if (selected.length !== adds.size || selected.some((c) => already.has(c.scriptId)))
    throw new Error('Check the register. One or more candidates are missing or already entered.')
  if (selected.length + already.size > 20000) throw new Error('A round can have up to 20,000 entrants.')
  let code = round.entries.reduce((n, e) => Math.max(n, Number(e.code)), 0)
  if (code + adds.size > 999999) throw new Error('No more scanner numbers are available.')
  const newEntries: RoundEntry[] = selected.map((c) => ({
    scriptId: c.scriptId,
    name: c.name,
    code: String(++code),
    status: 'pending',
    answers: round.questions.map(() => null),
    notes: '',
    source: snapshot(c, selection),
  }))
  return {
    ...round,
    selection,
    eligibleIds: selectionIds(pool, selection),
    entries: [...round.entries, ...newEntries],
  }
}

export function reconcile(
  round: Round,
  pool: Candidate[],
  add: Set<string>,
  selection = round.selection
): Round {
  allowChanges(round)
  const changes = sourceChanges(round, pool)
  if (changes.missing.size) throw new Error('Restore missing source entries or mark them as withdrawn first.')
  const current = new Map(pool.map((c) => [c.scriptId, c]))
  const refreshed = round.entries.map((e) => {
    const c = current.get(e.scriptId)
    return c ? { ...e, name: c.name, source: snapshot(c, selection) } : e
  })
  return record(addEntrants({ ...round, entries: refreshed }, pool, add, selection), {
    kind: add.size ? 'enrol' : 'reconcile',
    message:
      'Reviewed source results. Added ' +
      add.size +
      ', refreshed ' +
      changes.changed.size +
      ', including ' +
      changes.relabelled.size +
      ' identity updates. Existing marks retained.',
  })
}

export function amendDefinition(round: Round, d: RoundDefinition): Round {
  if (round.proof && JSON.stringify(round.questions) !== JSON.stringify(d.questions))
    throw Error('The marking scheme is in use by Booklet marking.')
  allowChanges(round)
  const error = definitionError(d)
  if (error) throw new Error(error)
  if (
    d.questions.length !== round.questions.length ||
    d.options !== round.options ||
    !!d.totalOnly !== !!round.totalOnly ||
    d.questions.some((q, i) => {
      const old = round.questions[i]
      return (
        q.mode !== old.mode ||
        q.integerDigits !== old.integerDigits ||
        !!q.integerSigned !== !!old.integerSigned ||
        !!q.integerGrid !== !!old.integerGrid
      )
    })
  )
    throw new Error('Start a new round to change the question layout.')
  for (const entry of round.entries) {
    const index = entry.answers.findIndex(
      (answer, i) => answer !== null && !validResponse(d.questions[i], answer, round.options)
    )
    if (index >= 0)
      throw new Error(
        'Candidate ' +
          entry.code +
          ' has a mark outside the new range for Q' +
          (index + 1) +
          '. Check that entry first.'
      )
  }
  const edited = d.questions.flatMap((q, i) => {
    const before = round.questions[i]
    return before.correct !== q.correct ||
      before.right !== q.right ||
      before.wrong !== q.wrong ||
      before.blank !== q.blank ||
      before.voided !== q.voided ||
      before.partial !== q.partial
      ? ['Q' + (i + 1)]
      : []
  })
  return record(
    { ...round, title: d.title.trim(), date: d.date, questions: d.questions },
    {
      kind: 'edit',
      message: edited.length
        ? 'Adjusted scoring for ' +
          (edited.length > 32 ? edited.length + ' questions' : edited.join(', ')) +
          '. Scores recalculated.'
        : 'Updated the round details.',
    }
  )
}

export function responseOf(e: Response): Response {
  return { status: e.status, answers: e.answers, notes: e.notes }
}
export function sameResponse(a: Response, b: Response) {
  return (
    a.status === b.status &&
    a.notes === b.notes &&
    a.answers.length === b.answers.length &&
    a.answers.every((v, i) => v === b.answers[i])
  )
}
export function diffEntries(round: Round, entries: Map<string, Response>): MarkChange[] {
  const current = new Map(round.entries.map((e) => [e.scriptId, e]))
  return [...entries].flatMap(([scriptId, next]) => {
    const prev = current.get(scriptId)
    if (!prev) throw new Error('A candidate is missing from the register.')
    if (next.notes.length > 500 || !validEntry(next, round))
      throw new Error('Check the marks and notes for candidate ' + prev.code + '.')
    return sameResponse(prev, next) ? [] : [{ scriptId, before: responseOf(prev), after: responseOf(next) }]
  })
}
export function applyChanges(
  round: Round,
  changes: MarkChange[],
  kind: 'mark' | 'csv' | 'scan' | 'undo'
): Round {
  allowChanges(round)
  if (!changes.length) throw new Error('There are no changes to save.')
  const lookup = new Map(changes.map((c) => [c.scriptId, c]))
  if (lookup.size !== changes.length) throw new Error('Duplicate candidate in changes.')
  const entries = round.entries.map((e) => {
    const c = lookup.get(e.scriptId)
    if (!c) return e
    if (!sameResponse(c.before, e))
      throw new Error('This row changed during review. Check the latest marks and try again.')
    if (c.after.notes.length > 500 || !validEntry(c.after, round))
      throw new Error('Check the marks for candidate ' + e.code + '.')
    lookup.delete(e.scriptId)
    return { ...e, ...responseOf(c.after) }
  })
  if (lookup.size) throw new Error('Changes contain an unrecognised candidate.')
  const verb = {
    mark: 'Saved marks',
    csv: 'Imported marks from a table',
    scan: 'Imported reviewed scans',
    undo: 'Undid the last change',
  }[kind]
  return record(
    { ...round, entries },
    {
      kind,
      message: verb + ' for ' + changes.length + ' ' + (changes.length === 1 ? 'entrant.' : 'entrants.'),
      changed: changes.length,
      changes,
    }
  )
}
export function undoMarks(round: Round): Round {
  const last = round.history.at(-1)
  if (!last?.changes || !['mark', 'csv', 'scan'].includes(last.kind))
    throw new Error('Only the latest entry or import can be undone.')
  return applyChanges(
    round,
    last.changes.map((c) => ({ scriptId: c.scriptId, before: c.after, after: c.before })),
    'undo'
  )
}

export function lockRound(round: Round, rounds: Round[], results: Result[], confirmed: boolean): Round {
  allowChanges(round)
  const warnings = roundWarnings(round, rounds, results, confirmed)
  if (warnings.length) throw new Error(warnings[0])
  if (round.entries.some(unresolved))
    throw new Error('Resolve missing marks or record absences before confirming.')
  return record(
    { ...round, confirmedAt: new Date().toISOString() },
    { kind: 'confirm', message: 'Results confirmed and editing locked.' }
  )
}
export function reopenRound(round: Round, reason: string): Round {
  if (!round.confirmedAt) throw new Error('This round is already editable.')
  if (!reason.trim() || reason.length > 300) throw new Error('Give a short reason for reopening the round.')
  return record(
    { ...round, confirmedAt: undefined },
    { kind: 'reopen', message: 'Reopened for editing. ' + reason.trim() }
  )
}
