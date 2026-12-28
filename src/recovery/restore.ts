import type { Project, RosterEntry, Script } from '../core/types'
import { paperTag } from '../scan/routing'
import type { CompactProject } from './timeline'

/** A recovery never undoes an accepted message, re-enables a sample account,
 * reuses a retired code without review or overwrites the original project. */
function changedOwner(a?: RosterEntry, b?: RosterEntry) {
  return !a || !b || a.name !== b.name || a.paperId !== b.paperId
}
function safeName(name: string) {
  return (
    name
      .slice(0, 108)
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd() + ' (recovered)'
  )
}

export function restorePlan(past: CompactProject, latest?: CompactProject) {
  if (latest && past.id !== latest.id) throw new Error('Recovery points cannot be combined across projects.')
  const pastEntries = new Map(past.roster.map((row) => [row.code, row]))
  const latestEntries = new Map(latest?.roster.map((row) => [row.code, row]))
  const latestScripts = new Map(latest?.scripts.map((row) => [row.id, row]))
  const retired = new Set([...(past.retiredCodes ?? []), ...(latest?.retiredCodes ?? [])])
  let verify = 0
  if (latest) {
    for (const row of latest.roster) {
      if (changedOwner(row, pastEntries.get(row.code))) retired.add(row.code)
    }
    for (const row of past.roster) {
      if (changedOwner(row, latestEntries.get(row.code))) retired.add(row.code)
    }
  }
  const review = new Set<string>()
  for (const script of past.scripts) {
    if (script.status === 'excluded' || !latest) continue
    const now = latestScripts.get(script.id)
    const previous = pastEntries.get(script.studentCode),
      current = latestEntries.get(script.studentCode)
    const diverged =
      script.studentCode &&
      (previous || current) &&
      (changedOwner(previous, current) || previous?.email !== current?.email)
    const altered = now && (script.email !== now.email || script.studentCode !== now.studentCode)
    if (diverged || altered || (!now && script.email)) {
      review.add(script.id)
      verify++
    }
  }
  const issuedSheets = { ...past.issuedSheets }
  const layouts = new Map(past.preset.papers.map((p) => [p.id, paperTag(p)]))
  let changedLayouts = 0
  for (const [id, tag] of Object.entries(latest?.issuedSheets ?? {})) {
    if (!layouts.has(id) || layouts.get(id) !== tag) changedLayouts++
    else if (!['__proto__', 'constructor', 'prototype'].includes(id)) issuedSheets[id] = tag
  }
  const sent = { ...past.sent, ...latest?.sent }
  return {
    issuedSheets,
    changedLayouts,
    sent,
    review,
    verify,
    retiredCodes: [...retired],
    addedCodes: retired.size - new Set(past.retiredCodes).size,
    sample: !latest || !!latest.sample || !!past.sample,
  }
}

export function restoredCopy(past: Project, latest?: CompactProject, at = new Date().toISOString()): Project {
  const plan = restorePlan(past, latest)
  const scripts = past.scripts.map((s): Script => {
    if (!plan.review.has(s.id)) return s
    const message =
      'Restored contact details differ from the latest project. Check identity and email before approval.'
    if (s.issues.length >= 500 || s.issues.some((i) => i.message === message))
      return { ...s, status: 'pending' }
    return { ...s, status: 'pending', issues: [...s.issues, { kind: 'identity', message }] }
  })
  const record = [
    'Recovered a separate copy of the version saved ' + past.updated + '. Results reopened.',
    latest
      ? 'Retained accepted mail and current communication preferences.'
      : 'Latest history unavailable. Direct mail is disabled in this copy.',
    plan.addedCodes ? plan.addedCodes + ' additional codes protected.' : '',
    plan.verify ? plan.verify + ' contact details to review.' : '',
    plan.changedLayouts ? 'Check previously issued sheet layouts before using this copy.' : '',
  ]
    .filter(Boolean)
    .join(' ')
  return {
    ...past,
    id: crypto.randomUUID(),
    name: safeName(past.name),
    created: at,
    updated: at,
    scripts,
    confirmed: false,
    sent: plan.sent,
    communications: latest ? latest.communications : past.communications,
    issuedSheets: Object.keys(plan.issuedSheets).length ? plan.issuedSheets : undefined,
    retiredCodes: plan.retiredCodes.length ? plan.retiredCodes : undefined,
    sample: plan.sample,
    log: [...past.log, { at, message: record }].slice(-20000),
  }
}
