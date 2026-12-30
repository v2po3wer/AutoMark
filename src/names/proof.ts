import type { Result, RosterEntry } from '../core/types'
import { nameField } from './entry'

export type ProofFilter =
  'auto' | 'uncertain' | 'all' | 'recipients' | 'repeat' | 'missing' | 'typed' | 'different'
export type ProofOrder = 'name' | 'source' | 'paper'

// Preserve letters and accents. For a second look, group variants that
// differ only by case, spacing, hyphens, apostrophes or full stops.
// This check never changes a name, code, score or eligibility decision.
export function repeatKey(value: string) {
  return value
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\s\u2010\u2011'’.\-]/gu, '')
}

function spelling(value: string) {
  return value.trim().normalize('NFC').replace(/\s+/gu, ' ').toLowerCase()
}

export type ProofView = {
  order: ProofOrder
  filter: ProofFilter
  query: string
  paper: string
  page?: number
}

export function nameProof(results: Result[], roster?: RosterEntry[]) {
  // A register can change after a paper was reviewed. Compare its current
  // spelling only when both the code and paper match. Never relink a script.
  const byCode = new Map(roster?.map((person) => [person.code, person]))
  const count = new Map<string, number>()
  const rows = results.flatMap((result) => {
    const { paper, script } = result
    if (script.status !== 'ready' && script.status !== 'reviewed') return []
    const field = nameField(paper)
    const snapshot = script.registerName?.trim() || ''
    const person = script.studentCode ? byCode.get(script.studentCode) : undefined
    const registered =
      roster === undefined ? snapshot : person?.paperId === paper.id ? person.name.trim() : ''
    const recorded = (field && script.fields[field.id]?.trim()) || ''
    const saved = recorded || snapshot
    const different = !!(saved && registered && spelling(saved) !== spelling(registered))
    const key = repeatKey(saved)
    if (key) count.set(key, (count.get(key) || 0) + 1)
    return [
      {
        result,
        field,
        saved,
        registered,
        different,
        key,
        recipient: !!(result.certificate || result.invites.length),
        query: [saved, registered, paper.code, paper.title, script.source, script.page, script.studentCode]
          .join(' ')
          .normalize()
          .toLowerCase(),
      },
    ]
  })
  return rows.map((row) => ({ ...row, repeat: (count.get(row.key) || 0) > 1 }))
}

export type ProofRow = ReturnType<typeof nameProof>[number]

// Restore the view after Review. If a correction resolved the current filter,
// keep the sort order and show the corrected row in the full list.
export function returningView(rows: ProofRow[], id?: string, view?: ProofView): ProofView {
  if (view && !id) return view
  if (view && id) {
    const row = rows.find((row) => row.result.script.id === id)
    if (!row || proofList([row], view.filter, view.paper, view.query, view.order).length) return view
  }
  return { order: view?.order ?? 'name', filter: 'all', paper: '', query: '' }
}

const alphabet = new Intl.Collator('en-GB', { numeric: true, sensitivity: 'accent' })

export function proofList(
  rows: ProofRow[],
  filter: ProofFilter,
  paperId: string,
  search: string,
  order: ProofOrder
) {
  const words = search.toLowerCase().normalize().split(/\s+/).filter(Boolean)
  const filtered = rows.filter((row) => {
    if (paperId && row.result.paper.id !== paperId) return false
    if (filter === 'recipients' && !row.recipient) return false
    if (filter === 'repeat' && !row.repeat) return false
    if (filter === 'missing' && row.saved) return false
    if (filter === 'auto' && !row.result.script.autoName) return false
    if (filter === 'uncertain' && row.result.script.autoName !== 'uncertain') return false
    if (filter === 'typed' && row.registered) return false
    if (filter === 'different' && !row.different) return false
    return words.every((word) => row.query.includes(word))
  })
  return filtered.sort((a, b) => {
    if (order === 'paper') {
      const byPaper = alphabet.compare(a.result.paper.code, b.result.paper.code)
      if (byPaper) return byPaper
    }
    const l = a.result.script,
      r = b.result.script
    const byName = Number(!!a.saved) - Number(!!b.saved) || alphabet.compare(a.key, b.key)
    const byPdf = alphabet.compare(l.source, r.source) || l.page - r.page
    return order === 'source' ? byPdf || byName : byName || byPdf
  })
}
