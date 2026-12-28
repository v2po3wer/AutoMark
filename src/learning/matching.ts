import type { Project } from '../core/types'
import type { Learning } from './schema'
import { eventRows, fresh, norm, type Person } from './data'

export const newID = () => 'AM-' + crypto.randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()
export function provision(p: Project): Project {
  if (!p.confirmed) return p
  const l = p.learning ?? fresh()
  const ids = { ...l.ids },
    generated = { ...l.generated }
  let added = 0
  for (const s of p.scripts) {
    if (s.absent || s.status === 'excluded' || s.status === 'pending' || ids[s.id]) continue
    generated[s.id] = ids[s.id] = newID()
    added++
  }
  if (!added) return p
  return { ...p, learning: { ...l, ids, generated } }
}
const clean = (s: string) =>
  norm(s)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[’']/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
const season = (s: string) => Number(s.match(/(?:19|20)\d\d/)?.[0]) || 0
const year = (s: string) => Number(s.match(/^(?:(?:year|yr|y|grade)\s*)?(\d{1,2})$/i)?.[1]) || 0
function describe(x: Person) {
  const { paper, script } = x.result
  const field =
    paper.fields.find((f) => f.role === 'other' && /^(?:school )?house$/i.test(f.label.trim())) ??
    paper.fields.find((f) => f.id === 'house')
  const fieldYear = paper.fields.find((f) => /^(year( group)?|grade)$/i.test(f.label.trim()))
  const group =
    year(paper.year.trim()) ||
    year(paper.title.trim()) ||
    year(fieldYear ? (script.fields[fieldYear.id] ?? '') : '')
  const house = field ? clean(script.fields[field.id] ?? '') : ''
  const name = clean(x.name)
  const when = season(x.season)
  const tokens = name.split(' ').filter(Boolean)
  const valid = tokens.length > 1 && !/\d/.test(name) && !/^UNKNOWN |^UNNAMED |^NO NAME/.test(name)
  const signature = JSON.stringify([name, when, group, house])
  return { x, group, house, name, when, valid, signature, tokens, ref: x.project + '_' + script.id }
}
type Candidate = ReturnType<typeof describe>
export const detail = (x: Person) => {
  const c = describe(x)
  return [
    x.name,
    x.season,
    c.group ? 'Year ' + c.group : 'Year unknown',
    c.house ? 'House ' + c.house : 'House unknown',
    x.result.script.studentCode || x.result.script.id.slice(0, 8),
  ].join(' · ')
}
function distance(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 3 || a.length > 100) return 100
  let prior = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(prior[j] + 1, next[j - 1] + 1, prior[j - 1] + Number(a[i - 1] !== b[j - 1]))
    prior = next
  }
  return prior[b.length]
}
function compare(a: Candidate, b: Candidate) {
  const exact = a.name === b.name && !!a.name
  const gap = a.when - b.when
  const progress = a.group && b.group && a.when && b.when ? gap > 0 && a.group - b.group === gap : undefined
  const house = a.house && b.house ? a.house === b.house : undefined
  const similar =
    !exact &&
    a.tokens.length > 1 &&
    b.tokens.length > 1 &&
    ((a.tokens[0] === b.tokens[0] && a.tokens.at(-1) === b.tokens.at(-1)) ||
      (a.tokens.at(-1) === b.tokens.at(-1) && a.name[0] === b.name[0]) ||
      [...a.tokens].sort().join(' ') === [...b.tokens].sort().join(' ') ||
      distance(a.name, b.name) <= Math.min(3, Math.max(1, Math.floor(a.name.length / 5))))
  if (!exact && !similar) return
  return {
    candidate: b,
    clear: !!(exact && a.valid && progress && house),
    priority: (exact ? 10 : 0) + (progress ? 3 : 0) + (house ? 2 : 0),
    reason: [
      exact ? 'Same name' : 'Similar name',
      progress === undefined ? 'year missing' : progress ? 'expected year' : 'year conflict',
      house === undefined ? 'house missing' : house ? 'same house' : 'house differs',
    ].join(' · '),
  }
}
type Hit = NonNullable<ReturnType<typeof compare>>
export type Suggestion = {
  row: Person
  previous: Candidate[]
  hits: Hit[]
  action: 'review' | 'match' | 'new' | 'kept'
  reason: string
}
export type Choices = Record<string, string[]>
export function suggest(current: Person[], past: Person[], draft: Learning): Suggestion[] {
  const old = past.map(describe),
    active = current.map((x) => describe({ ...x, season: draft.year || x.season }))
  const counts = new Map<string, number>(),
    claimed = new Map<string, number>()
  const inUse = new Map<string, string>()
  for (const a of active) {
    const sid = a.x.result.script.id
    counts.set(a.name, (counts.get(a.name) ?? 0) + 1)
    if (draft.ids[sid]) inUse.set(norm(draft.ids[sid]), sid)
  }
  const options = active.map((a) => {
    const hits = old
      .flatMap((b) => {
        if (draft.detached?.[b.ref] && !draft.links?.[b.ref]) return []
        const h = compare(a, b)
        if (h) return [h]
        return b.x.id && b.x.id === norm(draft.ids[a.x.result.script.id] ?? '')
          ? [{ candidate: b, clear: false, priority: 1, reason: 'Same ID but different name' }]
          : []
      })
      .sort((a, b) => b.priority - a.priority)
    for (const h of hits) if (h.clear) claimed.set(h.candidate.ref, 1 + (claimed.get(h.candidate.ref) ?? 0))
    return hits
  })
  return active.map((a, i) => {
    const row = a.x,
      sid = row.result.script.id,
      hits = options[i]
    const matches = hits.filter((h) => h.clear).map((h) => h.candidate)
    const automatic = draft.generated?.[sid] === draft.ids[sid] || !draft.ids[sid]
    const known = hits.filter((h) => h.candidate.x.id && norm(draft.ids[sid] ?? '') === h.candidate.x.id)
    const conflict = hits.some((h) => {
      const id = h.candidate.x.id
      return id && inUse.has(id) && inUse.get(id) !== sid
    })
    const manual = new Set(
      matches
        .map((m) => m.x)
        .filter((m) => m.id && !m.automatic)
        .map((m) => m.id)
    )
    const collision =
      (counts.get(a.name) ?? 0) > 1 ||
      matches.some((m) => claimed.get(m.ref) !== 1) ||
      new Set(matches.map((m) => m.x.project)).size !== matches.length ||
      new Set(matches.map((m) => m.when)).size !== matches.length
    if (
      !automatic &&
      (!hits.length || (known.length === hits.length && hits.every((h) => h.clear) && !collision))
    )
      return { row, hits, previous: [], action: 'kept', reason: 'Existing school ID' }
    if (!hits.length && !collision && a.valid)
      return { row, hits, previous: [], action: 'new', reason: 'No earlier match' }
    if (
      automatic &&
      matches.length &&
      matches.length === hits.length &&
      !collision &&
      !conflict &&
      manual.size <= 1
    )
      return { row, hits, previous: matches, action: 'match', reason: 'Unique name, year and house' }
    return {
      row,
      hits,
      previous: [],
      action: 'review',
      reason: collision
        ? 'Possible duplicate'
        : conflict
          ? 'ID already used'
          : !a.valid
            ? 'Check the name'
            : !automatic || manual.size > 1
              ? 'Existing ID needs checking'
              : 'Check the evidence',
    }
  })
}
export function decide(plan: Suggestion[], choices: Choices, study: Learning) {
  const ids = { ...study.ids },
    generated = { ...study.generated }
  const links: NonNullable<Learning['links']> = {}
  const existing = new Set<string>(),
    claimed = new Set<string>()
  for (const s of plan) {
    const sid = s.row.result.script.id
    const picked = choices[sid]
    if (s.action === 'review' && !picked) throw Error('Review each flagged pupil first.')
    const old = picked ? s.hits.map((h) => h.candidate).filter((b) => picked.includes(b.ref)) : s.previous
    if (new Set(old.map((b) => b.x.project)).size !== old.length)
      throw Error('Choose only one script from each earlier event for ' + s.row.name + '.')
    const manual = ids[sid] && ids[sid] !== generated[sid]
    const fixed = new Set(old.filter((b) => b.x.id && !b.x.automatic).map((b) => b.x.id))
    if (manual) fixed.add(norm(ids[sid]))
    if (fixed.size > 1)
      throw Error('Conflicting permanent IDs for ' + s.row.name + '. Check the IDs before linking.')
    const prior = old.filter((b) => b.x.id).sort((a, b) => a.when - b.when)[0]
    const refusedID =
      picked &&
      s.hits.some(
        (h) =>
          h.candidate.x.id && h.candidate.x.id === norm(ids[sid] ?? '') && !picked.includes(h.candidate.ref)
      )
    if (manual && refusedID)
      throw Error('This school ID still links to a deselected pupil. Check the ID for ' + s.row.name + '.')
    const id = manual
      ? ids[sid]
      : ([...fixed][0] ?? prior?.x.id ?? (refusedID ? newID() : ids[sid] || newID()))
    if (picked && s.hits.some((h) => h.candidate.x.id === norm(id) && !picked.includes(h.candidate.ref)))
      throw Error(
        'The selected ID is also used by a deselected entry. Check the earlier IDs for ' + s.row.name + '.'
      )
    if (existing.has(norm(id)))
      throw Error('Duplicate ID for ' + s.row.name + '. Check this year’s register.')
    existing.add(norm(id))
    ids[sid] = id
    if (!manual && !fixed.size) generated[sid] = id
    else delete generated[sid]
    for (const b of old) {
      if (claimed.has(b.ref))
        throw Error('Two pupils selected the same earlier script. Check ' + s.row.name + '.')
      claimed.add(b.ref)
      links[b.ref] = {
        sid,
        before: b.x.id,
        source: b.signature,
        target: describe({ ...s.row, season: study.year || s.row.season }).signature,
        id: norm(id),
      }
    }
  }
  return { ...study, ids, generated, links }
}
export function linked(previous: Person[], rows: Person[], l: Learning) {
  const now = new Map(rows.map((r) => [r.result.script.id, r]))
  const stale: string[] = []
  const history = previous.map((x) => {
    const b = describe(x),
      link = l.links?.[b.ref]
    if (!link) return l.detached?.[b.ref] ? { ...x, id: '' } : x
    const current = now.get(link.sid)
    if (
      !current ||
      current.id !== link.id ||
      link.before !== x.id ||
      b.signature !== link.source ||
      describe(current).signature !== link.target
    ) {
      stale.push(x.name)
      return { ...x, id: '' }
    }
    return { ...x, id: link.id }
  })
  return { history, stale }
}
export const historical = (list: Project[]) => list.flatMap((x) => eventRows(x))

// Manual corrections stay in the current project. Never mutate a historical competition.
export function associate(l: Learning, rows: Person[], prior: Person[], x: Person, i: number, join: boolean) {
  if (!x.id || !prior[i] || !rows.includes(x)) throw Error('Check the selected pupil and earlier event.')
  const b = describe(prior[i]),
    links = { ...l.links },
    detached = { ...l.detached }
  const current = linked(prior, rows, l).history
  if (join) {
    if (current[i].id && rows.some((a) => a.id === current[i].id && a !== x))
      throw Error('Separate the earlier entry from its current pupil first.')
    if (current.some((v, j) => i !== j && v.project === prior[i].project && v.id === x.id))
      throw Error('Separate the existing entry from this event before merging another.')
    links[b.ref] = {
      sid: x.result.script.id,
      before: b.x.id,
      source: b.signature,
      target: describe(x).signature,
      id: x.id,
    }
    delete detached[b.ref]
  } else {
    if (current[i].id !== x.id) throw Error('This link has already changed.')
    delete links[b.ref]
    detached[b.ref] = true
  }
  return { ...l, links, detached }
}
