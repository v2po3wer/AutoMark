import type { Project, Script } from './types'
import { activeCounts } from '../workspace/counts'
import { activeSetup } from '../setup/plan'
import { writtenConflict } from './response'
import { sheetConflict } from '../sheets/issue'
import { verificationAdvice } from '../verification/advice'
import { countedDuplicate } from './integrity'

/** An editor may have started before the next import batch arrived. Keep later additions
 * in arrival order. Reject a second edit to the very same record instead of losing work. */
export function mergeScripts(base: Script[], latest: Script[], edited: Script[]): Script[] {
  if (latest === edited || base === latest) return edited
  if (base === edited) return latest
  const old = new Map(base.map((s) => [s.id, s]))
  const changes = new Map(edited.map((s) => [s.id, s]))
  if (changes.size !== edited.length) throw new Error('Duplicate script identifier. Check this batch.')
  const merged: Script[] = []
  const conflict = new Error(
    'This script changed while you were working. Check the current version before applying the edit again.'
  )
  for (const s of latest) {
    const prior = old.get(s.id)
    const next = changes.get(s.id)
    changes.delete(s.id)
    if (next === s || next === prior) {
      merged.push(s)
      continue
    }
    if (prior === s) {
      if (next) merged.push(next)
      continue
    }
    if (next || prior) throw conflict
    merged.push(s)
  }
  for (const next of changes.values()) {
    const prior = old.get(next.id)
    if (prior && prior !== next) throw conflict
    if (!prior) merged.push(next)
  }
  return merged
}

/** Apply shared edit checks to every route, including undo and batch processing. */
export function projectChanges(base: Project, current: Project, patch: Partial<Project>) {
  if (current.id !== base.id || (patch.id && current.id !== patch.id))
    throw new Error('The active project changed. Reopen the original project.')
  const edits = { ...patch }
  if (edits.scripts) edits.scripts = mergeScripts(base.scripts, current.scripts, edits.scripts)
  const preset = patch.preset
  if (preset) {
    const problem =
      sheetConflict(current, preset) || writtenConflict({ scripts: edits.scripts || current.scripts }, preset)
    if (problem) throw new Error(problem)
    edits.expectedScripts = activeCounts(
      preset,
      'expectedScripts' in edits ? edits.expectedScripts : current.expectedScripts
    )
    if ('setup' in edits || (current.setup && current.preset.papers !== preset.papers))
      edits.setup = activeSetup(preset, 'setup' in edits ? edits.setup : current.setup)
  }
  return edits
}

export function confirmationProblem(project: Project) {
  if (project.importWarnings?.length) return 'Review import warnings before confirming.'
  if (
    project.scripts.some(
      (s) =>
        s.status === 'pending' ||
        (s.status !== 'excluded' && (s.absent || s.unmarked?.length || s.review?.hold))
    )
  )
    return 'Check outstanding scripts before confirming.'
  if (countedDuplicate(project.scripts)) return 'Check duplicate scripts before confirming.'
  return verificationAdvice(project).block
}
