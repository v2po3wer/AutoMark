import { checkProof } from '../learning/proof'
import type { Result } from '../core/types'
import { standings, type Round, type RoundSource, type Selection } from './model'

/** Never match by spelling or by row position. The original script ID survives
 * reranking, a corrected name, and exporting to a separate project archive. */
export type Candidate = {
  scriptId: string
  name: string
  paper: string
  invites: string[]
  groups: { label: string; value: string }[]
} & Omit<RoundSource, 'invited'>

export function sourcePool(sourceId: string | undefined, rounds: Round[], results: Result[]): Candidate[] {
  if (!sourceId)
    return results.map((r) => ({
      scriptId: r.script.id,
      name: r.student,
      code: r.script.studentCode,
      paperId: r.paper.id,
      paper: r.paper.title,
      score: r.score,
      rank: r.rank,
      maximum: r.maximum,
      size: r.size,
      invites: r.invites.map((x) => x.id),
      groups: r.paper.fields
        .filter((f) => f.role === 'other' && r.script.fields[f.id])
        .map((f) => ({ label: f.label, value: r.script.fields[f.id] })),
    }))
  const source = rounds.find((r) => r.id === sourceId)
  if (!source) return []
  const originals = new Map(results.map((r) => [r.script.id, r]))
  return standings(source).map((r) => {
    const first = originals.get(r.entry.scriptId)
    return {
      scriptId: r.entry.scriptId,
      name: r.entry.name,
      code: r.entry.code,
      paperId: source.id,
      paper: source.title,
      score: r.score,
      rank: r.rank,
      maximum: r.maximum,
      size: r.size,
      invites: [],
      groups: first
        ? first.paper.fields
            .filter((f) => f.role === 'other' && first.script.fields[f.id])
            .map((f) => ({ label: f.label, value: first.script.fields[f.id] }))
        : [],
    }
  })
}

export function matches(c: Candidate, s: Selection) {
  if (s.paperId && c.paperId !== s.paperId) return false
  switch (s.kind) {
    case 'all':
      return true
    case 'invite':
      return !!s.inviteId && c.invites.includes(s.inviteId)
    case 'rank':
      return s.cut !== undefined && c.rank <= s.cut
    case 'minimum':
      return s.cut !== undefined && c.score >= s.cut
    case 'manual':
      return false
  }
}
export function snapshot(c: Candidate, s: Selection): RoundSource {
  const { paperId, code, rank, score, maximum, size } = c
  return { paperId, code, rank, score, maximum, size, invited: matches(c, s) }
}
export function selectionIds(pool: Candidate[], s: Selection) {
  return pool.filter((c) => matches(c, s)).map((c) => c.scriptId)
}

export function sourceChanges(round: Round, pool: Candidate[]) {
  const byId = new Map(pool.map((c) => [c.scriptId, c]))
  const original = new Set(round.eligibleIds)
  const eligible = new Set(selectionIds(pool, round.selection))
  const added = [...eligible].filter((id) => !original.has(id))
  const removed = [...original].filter((id) => !eligible.has(id))
  const missing = new Set<string>()
  const changed = new Set<string>()
  const relabelled = new Set<string>()
  for (const entry of round.entries) {
    const c = byId.get(entry.scriptId)
    if (!c) {
      if (entry.status !== 'withdrawn') missing.add(entry.scriptId)
      continue
    }
    const after = snapshot(c, round.selection)
    const before = entry.source
    const identityChanged =
      entry.name !== c.name || before.paperId !== after.paperId || before.code !== after.code
    if (identityChanged) relabelled.add(entry.scriptId)
    if (
      identityChanged ||
      before.rank !== after.rank ||
      before.score !== after.score ||
      before.maximum !== after.maximum ||
      before.size !== after.size ||
      before.invited !== after.invited
    )
      changed.add(entry.scriptId)
  }
  return {
    added,
    removed,
    missing,
    changed,
    relabelled,
    stale: !!(missing.size || added.length || removed.length || changed.size),
  }
}

/** Derived every time. No background job can silently remove a candidate,
 * overwrite manual decisions or leave stale confirmed results looking final. */
export function roundWarnings(
  round: Round,
  rounds: Round[],
  results: Result[],
  confirmed: boolean
): string[] {
  const warnings: string[] = []
  if (!confirmed) warnings.push('Confirm the opening results before confirming follow-on marks.')
  const earlier = new Map(rounds.map((r) => [r.id, r]))
  const visited = new Set<string>()
  let target: Round | undefined = round
  while (target) {
    if (visited.has(target.id)) {
      warnings.push('Check the order of earlier rounds. A round cannot lead back to itself.')
      break
    }
    const problem = checkProof(target)
    if (problem) warnings.push(problem)
    visited.add(target.id)
    const source: Round | undefined = target.sourceId ? earlier.get(target.sourceId) : undefined
    if (target.sourceId && !source) {
      warnings.push('The source round cannot be found.')
      break
    }
    if (source && !source.confirmedAt)
      warnings.push('Confirm “' + source.title + '” before confirming later rounds.')
    const diff = sourceChanges(target, sourcePool(target.sourceId, rounds, results))
    if (diff.stale) {
      if (target.id !== round.id) {
        warnings.push('Review the changed source in “' + target.title + '” first.')
      } else {
        if (diff.missing.size)
          warnings.push(
            diff.missing.size +
              ' no longer in the source results. Restore the original records or withdraw those entrants.'
          )
        if (diff.changed.size || diff.added.length || diff.removed.length)
          warnings.push(
            'Earlier results or eligibility have changed. Review the register to keep the link up to date.'
          )
      }
    }
    target = source
  }
  return warnings
}
