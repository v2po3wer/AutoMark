import type { Project, Result } from '../core/types'
import { countedDuplicate } from '../core/integrity'
import { csv } from '../core/io'
import { releaseChecks } from '../delivery/dispatch'
import { directory } from '../delivery/directory'
import { reconcile, difference } from '../workspace/counts'
import { attendanceReport } from './attendance'
import { sampleProgress } from './sample'
import { eventChecklist } from './checklist'
import { countText } from './model'
import { unresolvedAwards } from '../awards/policy'

function scriptCounts() {
  return { scans: 0, manual: 0, absent: 0, missing: 0, linked: 0 }
}
/** Distinguish manually entered marks from scan counts. Anonymous pages count
 * towards the physical headcount but cannot be matched to absent candidates. */
export function verificationSummary(p: Project, results: Result[]) {
  const scanCounts = reconcile(p)
  const attendance = attendanceReport(p)
  const copies = countedDuplicate(p.scripts)
  const sample = sampleProgress(p)
  const tasks = eventChecklist(p)
  const counts = new Map(p.preset.papers.map((paper) => [paper.id, scriptCounts()]))
  let pending = 0,
    held = 0,
    unlinked = 0,
    unresolvedCode = 0,
    manual = 0,
    scans = 0
  const flagged = new Map<string, number>()
  for (const script of p.scripts) {
    if (script.status === 'excluded') continue
    const row = counts.get(script.paperId)
    if (script.manual) {
      manual++
      if (row) row.manual++
    } else {
      scans++
      if (row) row.scans++
    }
    if (script.status === 'pending') {
      pending++
      if (script.review?.hold) held++
      const reasons = new Set<string>(script.issues.map((x) => x.kind))
      if (script.manual && script.unmarked?.length) reasons.add('manual')
      for (const reason of reasons) flagged.set(reason, (flagged.get(reason) ?? 0) + 1)
    }
  }
  for (const item of attendance.entries) {
    const row = counts.get(item.person.paperId)
    if (!row) continue
    const absent = item.absence || item.decision === 'absent'
    if (absent && item.state !== 'conflict') row.absent++
    if (item.included.length) row.linked++
    else if (!absent) row.missing++
  }
  for (const s of attendance.outstanding) {
    if (!s.studentCode) unlinked++
    else unresolvedCode++
  }
  const papers = scanCounts.papers.map((row) => ({
    ...row,
    ...counts.get(row.id)!,
    balance: difference(row),
  }))
  const unassigned = {
    scans: scans - papers.reduce((n, paper) => n + paper.scans, 0),
    manual: manual - papers.reduce((n, paper) => n + paper.manual, 0),
    excluded: scanCounts.excluded - papers.reduce((n, paper) => n + paper.excluded, 0),
  }
  const issues = Array.from(flagged.entries())
  const delivery = releaseChecks(
    p.preset,
    results,
    results,
    ['report', 'certificate', 'invitation'],
    false,
    p.roster
  )
  const contacts = Array.from(directory(p, results).values()).filter((item) => !item.excluded)
  const checked = Array.from(delivery.checks.values())
  const distribution = {
    names: checked.filter((x) => !!x.identity).length,
    addresses: contacts.filter((x) => x.state !== 'usable').length,
    missing: contacts.filter((x) => x.state === 'missing').length,
    excluded: results.length - contacts.length,
    usable: contacts.filter((x) => x.state === 'usable').length,
    invitations: delivery.warnings.length,
    accepted: results.filter((r) => Object.hasOwn(p.sent, r.script.id) && !!p.sent[r.script.id]).length,
  }
  const blockers: string[] = []
  const warnings: string[] = []
  const awards = unresolvedAwards(p.preset, results)
  if (pending) blockers.push(countText(pending, 'script') + ' to review')
  if (copies) blockers.push('Repeated scan or candidate code in results')
  if (p.importWarnings?.length) blockers.push(countText(p.importWarnings.length, 'import warning'))
  if (attendance.conflicts) blockers.push(countText(attendance.conflicts, 'attendance conflict'))
  if (sample?.open.length)
    blockers.push(countText(sample.open.length, 'sample discrepancy', 'sample discrepancies') + ' to resolve')
  if (awards) blockers.push(countText(awards, 'award or invitation rule') + ' awaiting a tie decision')
  if (!results.length) blockers.push('No scored scripts yet')
  if (scanCounts.missing) warnings.push(scanCounts.missing + ' short of entered targets')
  if (scanCounts.extra) warnings.push(scanCounts.extra + ' above entered targets')
  if (attendance.missing)
    warnings.push(
      countText(attendance.missing, 'register entry', 'register entries') + ' without a linked script'
    )
  if (attendance.stale)
    warnings.push(countText(attendance.stale, 'register change') + ' since attendance was recorded')
  if (p.roster.length && unlinked) warnings.push(countText(unlinked, 'anonymous script'))
  if (unresolvedCode) warnings.push(countText(unresolvedCode, 'code') + ' without a match on this paper')
  if (sample?.waiting.length) warnings.push(countText(sample.waiting.length, 'outstanding sample check'))
  if (sample && (sample.changed || sample.retired))
    warnings.push('Some scripts have changed since the sample was drawn')
  if (distribution.names) warnings.push(countText(distribution.names, 'missing or shared name'))
  if (distribution.invitations)
    warnings.push(countText(distribution.invitations, 'invitation detail') + ' to check')
  return {
    attendance,
    scanCounts,
    unassigned,
    papers,
    sample,
    tasks,
    issues,
    held,
    pending,
    manual,
    scans,
    blockers,
    warnings,
    distribution,
    resultCount: results.length,
    confirmed: p.confirmed && !blockers.length,
    sampleData: !!p.sample,
    saveCount: tasks.filter((item) => item.state === 'done').length,
  }
}
export type VerificationSummary = ReturnType<typeof verificationSummary>
export function verificationCsv(summary: VerificationSummary) {
  return csv([
    [
      'Paper',
      'Expected',
      'Scans',
      'Manual',
      'Included',
      'Scored',
      'Pending',
      'Excluded',
      'Register size',
      'Linked candidates',
      'Absences',
      'Without linked script',
      'Target check',
    ],
    ...summary.papers.map((r) => [
      r.code,
      r.expected ?? '',
      r.scans,
      r.manual,
      r.received,
      r.scored,
      r.pending,
      r.excluded,
      r.registered,
      r.linked,
      r.absent,
      r.missing,
      r.balance,
    ]),
    ...(summary.scanCounts.unknown || summary.unassigned.excluded
      ? [
          [
            'Unassigned',
            '',
            summary.unassigned.scans,
            summary.unassigned.manual,
            summary.scanCounts.unknown,
            0,
            summary.scanCounts.unknown,
            summary.unassigned.excluded,
            '',
            '',
            '',
            '',
            summary.scanCounts.unknown ? 'Assign paper' : 'Excluded',
          ],
        ]
      : []),
  ])
}
