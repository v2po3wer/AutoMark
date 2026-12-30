import { studentName } from '../core/scoring'
import type { Project, Script } from '../core/types'
import type { Page } from '../ui/common'

export type PaletteAction =
  'focus' | 'table' | 'theme' | 'home' | 'preset' | 'continue' | 'next' | 'resumeReview' | 'resumeMarking'
export type Destination =
  | { kind: 'page'; page: Page }
  | { kind: 'paper'; id: string }
  | { kind: 'script' | 'manual' | 'roster'; id: string }
  | { kind: 'action'; action: PaletteAction }
  | { kind: 'guide' | 'export' }

export type SearchItem = {
  title: string
  detail: string
  destination: Destination
  keys: string[]
  state?: 'pending' | 'ready' | 'reviewed' | 'excluded'
  scan?: Pick<Script, 'page' | 'studentCode'>
}

export const words = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

const pages: [Page, string, string][] = [
  [
    'overview',
    'Project progress and script counts',
    'start expected totals history activity rename dashboard headcount undo redo',
  ],
  [
    'scan',
    'Import PDFs and read handwritten names',
    'inbox files pages handwriting sheets ocr register optional manual uncertain test scanner diagnostics rapid name entry',
  ],
  [
    'review',
    'Inspect scans and resolve flags',
    'pending marks ambiguous blanks corrections duplicates approve exclude zoom',
  ],
  [
    'results',
    'Rankings, question analysis and what-if scoring',
    'statistics table csv charts distribution export excel compare simulation marks staff summary report pdf',
  ],
  [
    'papers',
    'Answer keys, blank sheets and scoring',
    'print marks penalty rules choices questions fields template form check key',
  ],
  ['register', 'Optional list for printed pupil codes', 'csv personalised sheets import names spreadsheet'],
  [
    'awards',
    'Rules, tie-breaks, name proofreading and confirmation',
    'prizes certificates round invitations verify ranks cutoffs proofread names spellings',
  ],
  [
    'booklets',
    'Scan and mark written answer booklets',
    'proof pages examiner grading moderation comments borderline scripts',
  ],
  [
    'growth',
    'Track progress and compare results across rounds',
    'analytics progression year groups history follow-on rounds reports',
  ],
  ['houses', 'House scores and points', 'teams participation standings certificates'],
  [
    'designs',
    'Edit reports, certificates and invitations',
    'layout documents logos fonts date event preview',
  ],
  [
    'delivery',
    'Print packs and check recipients',
    'documents release save pdf email smtp drafts send addresses checklist',
  ],
  ['similarity', 'Compare answers across scripts', 'pairs shared responses private'],
  [
    'setup',
    'Review the competition and scoring settings',
    'assistant wizard organise competition preflight template',
  ],
  [
    'sheets',
    'Arrange and test printable answer sheets',
    'grid page designer layout fields questions paper preview scan simulation',
  ],
  [
    'marking',
    'Enter marks, integer answers and written scores',
    'manual marking marks entry paste import csv spreadsheet written marks integers mcq',
  ],
  [
    'verification',
    'Check scripts and confirm the marking',
    'verify review random sample checks second marking',
  ],
  [
    'insights',
    'Explore question performance and compare groups',
    'analysis analytics trends items distractors discrimination omission anomaly history cohorts mean median difficulty',
  ],
  [
    'scenarios',
    'Compare changes to scoring and awards',
    'what if simulation trial alternative scores ties compare',
  ],
  [
    'rounds',
    'Track candidates through later rounds',
    'follow on subsequent rounds qualification progress written marks attendance comparison candidate history',
  ],
  [
    'studio',
    'Design certificates and results documents',
    'certificate designer print styles artwork fields layout invitations template',
  ],
  [
    'recovery',
    'Manage local and portable backups',
    'restore archive recovery snapshots history passwords encrypted export encryption folder',
  ],
  [
    'settings',
    'Choose display, keyboard and performance options',
    'settings dark mode light theme high contrast zoom shortcuts keys graphics diagnostics scale accessibility memory',
  ],
]

/** The index lives inside the open search dialog. No images, answers, scores,
 * email addresses or unconfirmed handwriting suggestions are indexed. */
export function buildIndex(p: Pick<Project, 'scripts' | 'preset'>, titles: Record<Page, string>) {
  const index: SearchItem[] = []
  function append(
    destination: Destination,
    title: string,
    detail: string,
    aliases: string[] = [],
    state?: SearchItem['state'],
    scan?: SearchItem['scan']
  ) {
    index.push({
      destination,
      title,
      detail,
      keys: [title, ...aliases, detail].map(words).filter(Boolean),
      state,
      scan,
    })
  }
  for (const [page, detail, alias] of pages) append({ kind: 'page', page }, titles[page], detail, [alias])
  append({ kind: 'export' }, 'Export project', 'Save a complete .amproj copy', ['save backup download copy'])
  append({ kind: 'guide' }, 'Quick guide', 'Instructions and keyboard shortcuts', [
    'help instructions keys hotkeys tips',
  ])
  const papers = new Map(p.preset.papers.map((q) => [q.id, q]))
  for (const paper of papers.values()) {
    append({ kind: 'paper', id: paper.id }, paper.title, paper.code + ' · Open paper setup', [paper.code])
  }
  for (const s of p.scripts) {
    const paper = papers.get(s.paperId)
    const detail = [
      paper?.code,
      s.studentCode && '#' + s.studentCode,
      s.manual ? 'Mark entry' : s.source,
      !s.manual && 'p. ' + s.page,
    ]
      .filter(Boolean)
      .join(' · ')
    append(
      { kind: s.manual ? 'manual' : 'script', id: s.id },
      studentName(paper, s),
      detail,
      [
        s.studentCode,
        paper?.title || '',
        paper?.code || '',
        s.manual ? 'manual entry' : s.source,
        s.manual ? '' : 'page ' + s.page,
      ],
      s.status,
      { page: s.manual ? -1 : s.page, studentCode: s.studentCode }
    )
  }
  return index
}

export function search(index: SearchItem[], query: string, limit = 15) {
  // Treat explicit identifiers as constraints. In "Hall 2.pdf page 2" the
  // number in the filename must not make every page in that file a match.
  const page = /(?:^|\s)(?:page\s+|p\.\s*)(\d+)(?=\s|$)/i.exec(query)
  const code = /(?:^|\s)#(\d+)(?=\s|$)/.exec(query)
  const targeted = !!(page || code)
  const remaining = page ? query.replace(page[0], ' ') : query
  const q = words(code ? remaining.replace(code[0], ' ') : remaining)
  if (!q && !targeted) {
    const initial = query.trim() ? [] : index.filter((item) => item.destination.kind === 'page')
    return { hits: initial.slice(0, limit), count: initial.length }
  }
  const parts = q ? q.split(' ') : []
  const hits: { item: SearchItem; score: number }[] = []
  for (const item of index) {
    if (page && item.scan?.page !== Number(page[1])) continue
    if (code && item.scan?.studentCode !== code[1]) continue
    if (
      !targeted &&
      ['script', 'manual', 'roster'].includes(item.destination.kind) &&
      q.length < 2 &&
      !/^\d+$/.test(q)
    )
      continue
    const keys = item.keys
    if (!parts.every((part) => keys.some((k) => k.includes(part)))) continue
    let score = 0
    if (keys[0] === q) score = 100
    else if (keys.includes(q)) score = 95
    else if (keys[0]?.startsWith(q)) score = 88
    else if (keys[0]?.includes(' ' + q)) score = 83
    else if (parts.every((part) => keys[0]?.includes(part))) score = 78
    else if (keys.some((k) => k.startsWith(q))) score = 69
    else if (parts.every((part) => keys.some((k) => k.startsWith(part) || k.includes(' ' + part)))) score = 61
    if (item.destination.kind === 'page') score += 3
    hits.push({ item, score })
  }
  hits.sort((a, b) => b.score - a.score)
  return { hits: hits.slice(0, limit).map((r) => r.item), count: hits.length }
}

export const largeRoster = 50_000
/** Offer an unstarted register row only if it has no script in this project.
 * Lookup by #code still works for unusually large registers. */
export function registerIndex(p: Pick<Project, 'scripts' | 'preset' | 'roster'>, exactCode?: string) {
  const index: SearchItem[] = []
  if (!exactCode && p.roster.length > largeRoster) return index
  if (exactCode && p.scripts.some((s) => s.studentCode === exactCode)) return index
  const assigned = exactCode ? undefined : new Set(p.scripts.map((s) => s.studentCode))
  const papers = new Map(p.preset.papers.map((q) => [q.id, q.code]))
  for (const row of p.roster) {
    if (
      !row.code ||
      assigned?.has(row.code) ||
      (exactCode && row.code !== exactCode) ||
      !papers.has(row.paperId)
    )
      continue
    const paper = papers.get(row.paperId) || ''
    const title = row.name || '#' + row.code
    index.push({
      title,
      detail: [paper, '#' + row.code, 'Register · Start mark entry'].filter(Boolean).join(' · '),
      destination: { kind: 'roster', id: 'code:' + row.code },
      keys: [words(title), words(row.code), words(paper)].filter(Boolean),
      scan: { page: -1, studentCode: row.code },
    })
    if (exactCode) break
  }
  return index
}
export function actionItem(action: PaletteAction, title: string, detail: string, keywords = ''): SearchItem {
  return {
    destination: { kind: 'action', action },
    title,
    detail,
    keys: [title, detail, keywords].map(words).filter(Boolean),
  }
}
export type SearchScope = 'all' | 'tools' | 'people' | 'papers'
export function paletteSearch(index: SearchItem[], actions: SearchItem[], query: string, scope: SearchScope) {
  const isPerson = (item: SearchItem) => ['roster', 'manual', 'script'].includes(item.destination.kind)
  if (!query.trim()) {
    const pages = index.filter((item) => item.destination.kind === 'page')
    const tools = index.filter(
      (item) => item.destination.kind === 'guide' || item.destination.kind === 'export'
    )
    const hits =
      scope === 'people'
        ? []
        : scope === 'papers'
          ? index.filter((item) => item.destination.kind === 'paper')
          : [...actions, ...pages, ...tools]
    return { hits, count: hits.length }
  }
  const matches =
    scope === 'all'
      ? [...actions, ...index]
      : scope === 'people'
        ? index.filter(isPerson)
        : scope === 'papers'
          ? index.filter((item) => item.destination.kind === 'paper')
          : [...actions, ...index.filter((item) => item.destination.kind !== 'paper' && !isPerson(item))]
  return search(matches, query, 25)
}
