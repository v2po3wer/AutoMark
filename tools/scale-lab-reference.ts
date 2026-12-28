/**
 * Deterministic scale fixtures and independent scorecards. Only types travel
 * from the application into this module. In particular, generating the answers
 * and the expected results never calls the app's readers or marking code.
 */
import assert from 'node:assert/strict'
import type { Paper, Preset, Project, Question, Result, Rule, Scoring, Script } from '../src/core/types'

export const houses = ['Aster', 'Birch', 'Cedar', 'Dahlia']
const names = ['Ari', 'Alex', 'Fran', 'Jules', 'Léa', 'Ren', 'Pat']
const stamp = '2026-01-05T12:00:00.000Z'
const designs: Preset['designs'] = {
  report: { colour: '#295963', top: 5, note: '' },
  certificate: {
    style: 'classic',
    colour: '#103c56',
    ruleColour: true,
    date: '5 January',
    title: '{{competition}}',
    lead: 'Presented to',
    line: '{{award}} for {{paper}}',
    signers: [
      { name: '', role: 'Organiser' },
      { name: '', role: '' },
    ],
  },
  invitation: {
    style: 'classic',
    colour: '#224567',
    overrides: [],
    event: {
      title: '{{round}}',
      date: '7 February',
      time: '10 am',
      venue: 'Hall',
      replyTo: 'Organiser',
      replyBy: '1 February',
      message: 'Please join us for {{round}}.',
      instructions: 'Bring a pen.',
      host: 'Example Events',
    },
  },
  templates: [],
}
export const flat: Scoring = {
  start: 0,
  floor: null,
  ceiling: null,
  best: null,
  scale: 1,
  rounding: 'none',
  step: 1,
}
const mc: Question = { mode: 'one', correct: 'B', right: 2, wrong: -0.5, blank: 0 }
const base: Question[] = [
  { ...mc, correct: 'C' },
  { ...mc, correct: 'AD', right: 2.5, blank: 0.25 },
  { ...mc, mode: 'all', correct: 'BD', right: 3 },
  { ...mc, mode: 'all', correct: 'AC', partial: 'subset', right: 4 },
  { ...mc, mode: 'all', correct: 'ABC', partial: 'balanced', right: 6 },
  { ...mc, mode: 'integer', integerSigned: true, integerDigits: 3, correct: '-112', right: 3.5 },
  { ...mc, mode: 'integer', integerDigits: 1, correct: '0' },
  { mode: 'written', correct: '', right: 4.5, wrong: 0, blank: 0 },
  { mode: 'written', correct: '', right: 10, wrong: 0, blank: 0 },
  { ...mc, correct: 'D', voided: 'credit' },
  { ...mc, correct: 'A', voided: 'drop' },
  { ...mc, mode: 'integer', correct: '211', integerDigits: 3, right: 4, wrong: -1, blank: 0 },
]

function paper(id: string, questions: Question[], scoring: Scoring): Paper {
  return {
    id,
    code: id.toUpperCase(),
    title: id + ' paper',
    year: '8',
    options: 4,
    instructions: 'Complete all items.',
    fields: [
      { id: 'name', role: 'name', kind: 'text', label: 'Name', required: true, options: [] },
      { id: 'team', role: 'other', kind: 'choice', label: 'House', options: [...houses], required: true },
    ],
    questions: structuredClone(questions),
    scoring,
  }
}

function award(id: string, by: Rule['by'], min: number, max: number | null, paperIds: string[] = []): Rule {
  return { id, label: id + ' distinction', by, min, max, paperIds, color: '#215365' }
}

export function markingPreset(): Preset {
  const first = paper('mix', base, { ...flat, rounding: 'nearest', step: 0.5, start: 1.75 })
  const second = paper(
    'choice',
    Array.from({ length: 25 }, (_, i) => ({ ...mc, correct: 'DCBA'[i % 4] })),
    { ...flat, floor: 0, best: 18, start: 3 }
  )
  const third = paper('short', base.slice(4, 11), {
    ...flat,
    scale: 1.25,
    rounding: 'up',
    step: 1,
    ceiling: 22,
  })
  return {
    name: 'Sample challenge',
    season: '2026',
    organisation: 'Example Events',
    papers: [first, second, third],
    awards: [
      award('Winner', 'rank', 1, 1),
      award('Silver', 'percentile', 80, 100),
      award('Special', 'score', 9.5, null, ['mix', 'short']),
      award('Finisher', 'rank', 1, null),
    ],
    rounds: [award('Workshop', 'percentile', 60, 100), award('Final', 'rank', 1, 20, ['choice', 'mix'])],
    ties: 'all',
    tieBreaks: [
      { kind: 'correct', from: 1, to: 1, paperId: 'mix' },
      { kind: 'errors', from: 1, to: 1, paperId: 'mix' },
      { kind: 'highest', from: 1, to: 1, paperId: 'mix' },
      { kind: 'rangeMarks', from: 6, to: 9, paperId: 'mix' },
      { kind: 'last', from: 1, to: 5, paperId: 'choice' },
      { kind: 'rarest', from: 1, to: 1, paperId: 'choice' },
      { kind: 'range', from: 6, to: 11, paperId: 'choice' },
      { kind: 'order', from: 1, to: 7, order: [3, 6, 2, 4, 5], paperId: 'short' },
      { kind: 'countback', from: 1, to: 7, paperId: 'short' },
    ],
    designs: structuredClone(designs),
  }
}

/** A repeatable, non-secret simulation. Include tied perfect and blank papers. */
function generate(seed: number) {
  let state = seed
  return (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return Math.floor((state * n) / 4294967296)
  }
}
export function scriptFor(p: Paper, index: number): Script {
  const rand = generate(Math.imul(index + 223, 16777619))
  const group = Math.floor(index / 3)
  const serial = String(index + 1).padStart(5, '0')
  const answers = p.questions.map((q) => {
    const hit = q.mode === 'written' ? String(q.right) : q.mode === 'one' ? q.correct[0] : q.correct
    if (group % 67 === 0) return hit
    if (group % 83 === 1) return ''
    if (rand(8) === 0) return ''
    if (rand(4) === 0) return hit
    if (q.mode === 'integer') {
      if (q.correct === '0') return String(rand(10))
      return ['0', '11', '112', '121', '211', q.integerSigned ? '-121' : '7'][rand(6)]
    }
    if (q.mode === 'written') return String(rand(1 + q.right * 4) / 4)
    if (q.mode === 'all') return ['A', 'C', 'AB', 'AD', 'AC', 'BC', 'BD', 'ABC', 'BCD', 'ABCD'][rand(10)]
    return 'ABCD'[rand(4)]
  })
  return {
    id: 'entry_' + serial,
    studentCode: String(index + 100001),
    paperId: p.id,
    batchId: 'generated',
    source: 'Sample',
    page: index + 1,
    fields: { name: names[index % names.length] + ' Example ' + serial, team: houses[group % 4] },
    answers,
    issues: [],
    status: 'reviewed',
    email: 'p' + serial + '@example.invalid',
    image: '',
    manual: true,
  }
}
export function fixture(n: number): Project {
  const preset = markingPreset()
  const scripts = Array.from({ length: n }, (_, i) => scriptFor(preset.papers[i % 3], i))
  return {
    id: 'scale_event',
    name: preset.name,
    preset,
    scripts,
    roster: scripts.map((s) => ({
      code: s.studentCode,
      paperId: s.paperId,
      name: s.fields.name,
      fields: { ...s.fields },
      email: s.email,
    })),
    confirmed: true,
    log: [],
    sent: {},
    created: stamp,
    updated: stamp,
    sample: true,
  }
}

/**
 * Enumerate the whole factorial design once. Ten starting points, five best-N
 * rules, five scales, ten rounding policies and four ranges = 10,000 rules.
 * Step is fixed when rounding is disabled so there are no redundant variants.
 */
export function* combinations(): Generator<Scoring> {
  const modes: Pick<Scoring, 'rounding' | 'step'>[] = [{ rounding: 'none', step: 1 }]
  for (const rounding of ['up', 'down', 'nearest'] as const)
    for (const step of [0.25, 1, 5]) modes.push({ rounding, step })
  for (const start of [-11, -6.25, -1, 0, 1.25, 5, 7, 8, 15.5, 20])
    for (const best of [null, 1, 3, 5, 8])
      for (const scale of [0.25, 0.5, 1, 1.5, 2])
        for (const mode of modes)
          for (const [floor, ceiling] of [
            [null, null],
            [0, null],
            [-5, 10],
            [null, 20],
          ])
            yield { start, best, scale, ...mode, floor, ceiling }
}

/** Marks and rules in this fixture use exactly representable fractions.
 * Do all finalisation in integer 1/10,000 marks and assert exact scaling.
 * Using the residual against two neighbouring multiples also tests negative
 * half increments independently of the product's rounding implementation.
 */
const unit = 10_000
function toUnit(value: number) {
  const units = Math.round(value * unit)
  assert.equal(units / unit, value)
  return units
}
export function totalScore(p: Paper, marks: number[]) {
  const s = p.scoring ?? flat
  const values = marks.filter((_, index) => p.questions[index].voided !== 'drop').map(toUnit)
  values.sort((a, b) => a - b)
  const points = values.slice(-(s.best ?? values.length)).reduce((sum, x) => sum + x, 0)
  let scaled = ((points + toUnit(s.start)) * toUnit(s.scale)) / unit
  assert.ok(Number.isSafeInteger(scaled), 'The reference cases require exact four-place scaling')
  const step = toUnit(s.step)
  if (s.rounding !== 'none' && scaled % step !== 0) {
    const low = scaled - (((scaled % step) + step) % step)
    const high = low + step
    const closerLow = scaled - low < high - scaled || (scaled - low === high - scaled && scaled < 0)
    scaled = s.rounding === 'down' || (s.rounding === 'nearest' && closerLow) ? low : high
  }
  return Math.min(s.ceiling ?? Infinity, Math.max(s.floor ?? -Infinity, scaled / unit))
}
export function full(q: Question, value: string) {
  if (!value) return false
  if (q.mode === 'written') return Number(value) === q.right
  if (q.mode === 'integer') return Number(value) === Number(q.correct)
  if (q.mode === 'one') return [...q.correct].includes(value)
  return value === q.correct
}
function mark(q: Question, answer: string) {
  if (q.voided === 'credit') return q.right
  if (q.voided === 'drop') return 0
  if (!answer) return q.blank
  if (q.mode === 'written') return Number(answer)
  if (full(q, answer)) return q.right
  if (q.mode !== 'all' || !q.partial) return q.wrong
  const matches = [...q.correct].filter((x) => answer.includes(x)).length
  const extras = answer.length - matches
  if (q.partial === 'subset' && extras) return q.wrong
  const net = matches - extras
  if (net <= 0) return q.wrong
  return (net * q.right + (q.correct.length - net) * q.blank) / q.correct.length
}
export function scoreCard(p: Paper, s: Script) {
  assert.equal(s.paperId, p.id)
  assert.equal(s.answers.length, p.questions.length)
  const marks = p.questions.map((q, i) => mark(q, s.answers[i]))
  const counted = p.questions.filter((q) => !q.voided)
  const solved = p.questions.map((q, i) => !q.voided && full(q, s.answers[i]))
  const correct = solved.filter(Boolean).length
  const blank = p.questions.filter((q, i) => !q.voided && s.answers[i] === '').length
  return {
    marks,
    solved,
    score: totalScore(p, marks),
    correct,
    blank,
    wrong: counted.length - correct - blank,
    maximum: totalScore(
      p,
      p.questions.map((q) => (q.voided === 'drop' ? 0 : q.right))
    ),
  }
}

export function assertMarks(r: Result, expected: ReturnType<typeof scoreCard>) {
  for (const k of ['score', 'maximum', 'correct', 'wrong', 'blank'] as const)
    assert.equal(r[k], expected[k], r.script.id + ' ' + k)
  assert.deepEqual(r.marks, expected.marks, r.script.id + ' marks')
  const adjusted = [...r.marks, ...(r.adjustments ?? []).map((a) => a.points)]
    .map(toUnit)
    .reduce((a, b) => a + b, 0)
  assert.equal(adjusted / unit, expected.score, r.script.id + ' adjustment reconciliation')
}

function receives(r: Rule, paper: string, rank: number, score: number, n: number) {
  if (r.paperIds.length && !r.paperIds.includes(paper)) return false
  const threshold = r.by === 'rank' ? rank : r.by === 'score' ? score : ((n - rank + 1) * 100) / n
  return threshold >= r.min && threshold <= (r.max ?? Infinity)
}

/** Construct tie groups directly. Count the members of strictly better groups
 * for each place, without depending on the application's sorted row order.
 * The scale preset exercises all nine tiebreaks across three different papers.
 */
export function checkRanked(preset: Preset, scripts: Script[], rows: Result[]) {
  let examined = 0
  for (const p of preset.papers) {
    const cards = scripts
      .filter((s) => s.paperId === p.id && (s.status === 'ready' || s.status === 'reviewed'))
      .map((s) => ({ id: s.id, ...scoreCard(p, s) }))
    const best = cards.reduce((n, c) => Math.max(n, c.score), -Infinity)
    const frequencies = Array<number>(p.questions.length).fill(0)
    for (const card of cards)
      card.solved.forEach((v, i) => {
        if (v) frequencies[i]++
      })
    const groups = new Map<string, { key: number[]; ids: string[] }>()
    for (const card of cards) {
      const key = [card.score]
      if (preset.ties === 'all' || (preset.ties === 'first' && card.score === best))
        for (const tie of preset.tieBreaks ?? []) {
          if (tie.paperId && tie.paperId !== p.id) continue
          switch (tie.kind) {
            case 'correct':
              key.push(card.correct)
              break
            case 'errors':
              key.push(-card.wrong)
              break
            case 'last':
              key.push(card.solved.slice(-tie.to).filter(Boolean).length)
              break
            case 'range':
              key.push(card.solved.filter((hit, i) => hit && i >= tie.from - 1 && i < tie.to).length)
              break
            case 'rangeMarks':
              key.push(card.marks.slice(tie.from - 1, tie.to).reduce((sum, n) => sum + toUnit(n), 0))
              break
            case 'highest':
              key.push(card.solved.reduce((max, hit, i) => (hit ? i + 1 : max), 0))
              break
            case 'rarest': {
              const others = card.solved.reduce(
                (min, hit, i) => (hit ? Math.min(min, frequencies[i]) : min),
                cards.length + 1
              )
              key.push(-others)
              break
            }
            case 'order':
              // Missing questions and cancellations have the same value for everyone.
              for (const n of tie.order!) key.push(card.solved[n - 1] ? 1 : 0)
              break
            case 'countback':
              for (let i = card.marks.length - 1; i >= 0; i--) key.push(card.marks[i])
              break
            default:
              throw new Error('Unexpected tie rule in reference data')
          }
        }
      const hash = key.join('|')
      if (!groups.has(hash)) groups.set(hash, { key, ids: [] })
      groups.get(hash)!.ids.push(card.id)
    }
    const order = new Map<string, number>()
    let place = 1
    const tiers = [...groups.values()].sort((a, b) => {
      const i = a.key.findIndex((v, j) => v !== b.key[j])
      return i < 0 ? 0 : b.key[i] - a.key[i]
    })
    for (const tier of tiers) {
      for (const id of tier.ids) order.set(id, place)
      place += tier.ids.length
    }
    const remaining = new Map(cards.map((c) => [c.id, c]))
    let last = 0
    for (const row of rows.filter((r) => r.paper.id === p.id)) {
      const id = row.script.id
      const card = remaining.get(id)
      assert.ok(card, 'Duplicate, cross-paper or unexpected candidate ' + id)
      remaining.delete(id)
      assertMarks(row, card)
      const rank = order.get(id)!
      assert.equal(row.rank, rank, id + ' rank')
      assert.ok(rank >= last, 'Output is out of rank order')
      last = rank
      assert.equal(row.size, cards.length)
      assert.ok(Math.abs(row.percentile - 100 * (1 - (rank - 1) / cards.length)) < 1e-10, id + ' percentile')
      const matches = (r: Rule) => receives(r, p.id, rank, card.score, cards.length)
      assert.equal(row.certificate?.id, preset.awards.find(matches)?.id, id + ' award')
      assert.deepEqual(
        row.invites.map((r) => r.id),
        preset.rounds.filter(matches).map((r) => r.id),
        id + ' invitations'
      )
      examined++
    }
    assert.equal(remaining.size, 0, 'Missing candidates on ' + p.id)
  }
  assert.equal(rows.length, examined)
}
