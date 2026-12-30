import type { Project } from '../core/types'

export const proofPrefix = 'Name proofreading · '
export type Direction = 'undo' | 'redo'
const editable = [
  'scripts',
  'preset',
  'importWarnings',
  'imports',
  'scenarios',
  'setup',
  'expectedScripts',
  'houseSettings',
  'addressRule',
  'name',
] as const
type Restore = Pick<Project, (typeof editable)[number]>
type RecordEntry = {
  changes: Partial<Restore>
  label: string
  project: string
  at: number
  invalidate: boolean
  design: boolean
  importing?: string
  proofId?: string
  reading?: NonNullable<Project['nameReadings']>[string]
}
const size = 20

function copyFields(project: Project, fields: Partial<Restore>) {
  const entries = editable.filter((key) => Object.hasOwn(fields, key)).map((key) => [key, project[key]])
  return Object.fromEntries(entries) as Partial<Restore>
}

/** Only keep references to immutable values from this open project. Never
 * roll back register codes, confirmations, sent records or the audit log. */
export class SessionHistory {
  private undo: RecordEntry[] = []
  private redo: RecordEntry[] = []
  clear() {
    this.undo = []
    this.redo = []
  }
  record(
    project: Project,
    changes: Partial<Project>,
    message: string | undefined,
    invalidate: boolean,
    at: number
  ) {
    const keys = Object.keys(changes)
    // An OCR checkpoint is metadata. It must not disturb undo or redo.
    if (keys.length === 1 && keys[0] === 'nameReadings' && !invalidate && !message) return
    // Everything outside the allowlist is a boundary. This includes printed
    // layouts, register codes, verification, communication and follow-on rounds.
    if (!keys.length || keys.some((k) => !editable.some((key) => key === k))) {
      this.clear()
      return
    }
    // Editing after Undo starts a new branch. Even a quick design edit must
    // be reversible back to the just-restored state.
    const last = this.undo.at(-1)
    if (last && last.project !== project.id) this.clear()
    const branching = this.redo.length > 0
    this.redo = []
    // A background import writes a sequence of checkpoints. Group consecutive
    // writes for the same active job, keeping its scripts, warning list and
    // ledger together. A user edit in the middle starts a separate undo group.
    const job = changes.imports?.[0]
    const batch = job && keys.every((k) => k === 'scripts' || k === 'imports' || k === 'importWarnings')
    const importing = batch && job.state === 'active' ? job.id : undefined
    if (!branching && last && batch && last.project === project.id && last.importing === job.id) {
      last.changes = { ...copyFields(project, changes), ...last.changes }
      last.at = at
      last.invalidate ||= invalidate
      last.importing = importing
      if (message) last.label = message.slice(0, 1900)
      return
    }
    const design =
      !message &&
      !!changes.preset &&
      !invalidate &&
      keys.every((k) => k === 'preset' || k === 'expectedScripts')
    if (
      !branching &&
      last &&
      last.project === project.id &&
      last.design &&
      design &&
      at >= last.at &&
      at - last.at < 1400
    ) {
      // Retain the earliest value of every field touched by the whole group.
      last.changes = { ...copyFields(project, changes), ...last.changes }
      last.at = at
      return
    }
    const proofId =
      message?.startsWith(proofPrefix) &&
      keys.length === 1 &&
      changes.scripts?.length === project.scripts.length
        ? changes.scripts.find((s, i) => s !== project.scripts[i])?.id
        : undefined
    this.undo.push({
      proofId,
      reading: proofId ? project.nameReadings?.[proofId] : undefined,
      project: project.id,
      changes: copyFields(project, changes),
      invalidate,
      at,
      design,
      importing,
      label: (
        message ||
        (batch ? 'Imported scans.' : design ? 'Edited the document design.' : 'Edited the project.')
      ).slice(0, 1900),
    })
    if (this.undo.length > size) this.undo.shift()
  }
  peek(direction: Direction) {
    const entry = this[direction].at(-1)
    return entry ? { label: entry.label, at: entry.at, proofId: entry.proofId } : undefined
  }
  restore(project: Project, direction: Direction, at = new Date().toISOString()) {
    const entry = this[direction].at(-1)
    if (!entry || entry.project !== project.id) return
    this[direction].pop()
    this[direction === 'undo' ? 'redo' : 'undo'].push({
      ...entry,
      reading: entry.proofId ? project.nameReadings?.[entry.proofId] : undefined,
      design: false,
      importing: undefined,
      changes: copyFields(project, entry.changes),
    })
    // A correction removes its proposal on save. Restore only that proposal
    // on Undo so a separate background read can never be rolled back.
    let readings = project.nameReadings
    if (entry.proofId) {
      readings = { ...readings }
      if (entry.reading) readings[entry.proofId] = entry.reading
      else delete readings[entry.proofId]
    }
    const message = ((direction === 'undo' ? 'Undid' : 'Redid') + ' “' + entry.label + '”').slice(0, 1950)
    return {
      ...project,
      ...entry.changes,
      ...(entry.proofId ? { nameReadings: readings } : {}),
      updated: at,
      confirmed: project.confirmed && !entry.invalidate,
      log: [...project.log, { at, message }].slice(-20000),
    }
  }
}
