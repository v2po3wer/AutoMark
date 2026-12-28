import type { Field, Paper, Preset, Project, Question, Rule, Script } from '../core/types'
import { isNumeric, normaliseResponse, validKey } from '../core/response'
import { letters, rankProject } from '../core/scoring'
import { newPaper, uid } from '../data/presets'

export const formats = {
  one: 'Single choice',
  all: 'Select all that apply',
  integer: 'Integer answer',
  written: 'Written marks',
}

export type Section = { start: number; end: number; item: Question }

function sameFormat(a: Question, b: Question) {
  return (
    a.mode === b.mode &&
    (a.mode !== 'integer' ||
      ((a.integerDigits ?? 3) === (b.integerDigits ?? 3) &&
        !!a.integerSigned === !!b.integerSigned &&
        !!a.integerGrid === !!b.integerGrid))
  )
}
export function sections(paper: Paper): Section[] {
  const ranges: Section[] = []
  paper.questions.forEach((item, i) => {
    const previous = ranges.at(-1)
    if (previous && sameFormat(item, previous.item)) previous.end = i
    else ranges.push({ start: i, end: i, item })
  })
  return ranges
}

export function formatName(q: Question) {
  if (q.mode !== 'integer') return formats[q.mode]
  const n = q.integerDigits ?? 3
  return (
    (q.integerGrid ? 'Integer grid' : 'Integer box') +
    ' · ' +
    n +
    ' digit' +
    (n === 1 ? '' : 's') +
    (q.integerSigned ? ', signed' : '')
  )
}

export function rangeLabel(r: Pick<Section, 'start' | 'end'>) {
  return 'Q' + (r.start + 1) + (r.end > r.start ? '–' + (r.end + 1) : '')
}

export function nextPaper(papers: Paper[], clone?: Paper) {
  let index = papers.length + 1
  const used = new Set(papers.map((paper) => paper.code.toUpperCase().trim()))
  while (used.has('P' + index)) index++
  return clone
    ? { ...structuredClone(clone), title: clone.title.slice(0, 115) + ' copy', code: 'P' + index, id: uid() }
    : newPaper(index)
}

export function shapeLock(project: Project, id: string) {
  if (project.scripts.some((s) => s.paperId === id))
    return 'Recorded scripts protect the layout and question types.'
  if (project.roster.some((r) => r.paperId === id))
    return 'Register entries protect the layout and question types.'
  if (Object.hasOwn(project.issuedSheets ?? {}, id))
    return 'Printed sheets protect the layout and question types.'
  return ''
}

export function pointValue(text: string, label: string) {
  const raw = text.trim().replace('−', '-')
  if (!/^[+-]?(?:\d+(?:\.\d{1,4})?|\.\d{1,4})$/.test(raw) || Math.abs(Number(raw)) > 10000)
    throw new Error(label + ' must be between −10,000 and 10,000 with at most four decimal places.')
  return Number(raw)
}

export function integerValue(text: string, min: number, max: number, label: string) {
  if (!/^\d+$/.test(text.trim()) || Number(text) < min || Number(text) > max)
    throw new Error(
      label +
        ' must be a whole number between ' +
        min.toLocaleString('en-GB') +
        ' and ' +
        max.toLocaleString('en-GB') +
        '.'
    )
  return Number(text)
}

/** A block replaces an explicit inclusive slice, or appends after the last question.
 * Preserve scoring, cancellations, and partial credit for unchanged question types. */
export type BlockDraft = {
  start: number
  remove: number
  count: string
  mode: Question['mode']
  digits: number
  signed: boolean
  grid: boolean
  key: string
  points: string
  starter: boolean
}

export function blockDraft(paper: Paper, section?: Section): BlockDraft {
  const start = section?.start ?? paper.questions.length
  const remove = section ? section.end - section.start + 1 : 0
  const sample = section?.item
  const items = paper.questions.slice(start, start + remove)
  const varied = sample && items.some((q) => q.right !== sample.right)
  return {
    start,
    remove,
    count: remove ? String(remove) : String(Math.min(5, 100 - start)),
    mode: sample?.mode ?? 'one',
    digits: sample?.integerDigits ?? 3,
    signed: !!sample?.integerSigned,
    grid: !!sample?.integerGrid,
    starter: false,
    key: items.map((q) => q.correct).join(' '),
    points: varied ? '' : String(sample?.right ?? 1),
  }
}

export function answerTokens(mode: Question['mode'], key: string, count: number) {
  if (mode === 'written') return []
  const chars = key.trim()
  if (!chars) return []
  if (mode === 'one' && count > 1 && /^[a-j]+$/i.test(chars) && chars.length === count) return [...chars]
  return chars.split(/[\s,;]+/).filter(Boolean)
}

export function buildBlock(paper: Paper, block: BlockDraft, locked: boolean) {
  const { start, remove, mode, digits, signed, grid, starter } = block
  const size = paper.questions.length
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(remove) ||
    start < 0 ||
    remove < 0 ||
    start + remove > size ||
    (!remove && start !== size)
  )
    throw new Error('Select an existing range or append new questions.')
  const capacity = 100 - size + remove
  if (!capacity) throw new Error('This paper already has 100 questions.')
  const count = integerValue(block.count, 1, capacity, 'Question count')
  if (locked && remove !== count) throw new Error('This layout has a fixed question count.')
  if (locked && starter) throw new Error('Enter the actual key for this paper.')
  if (paper.scoring?.best && size - remove + count < paper.scoring.best)
    throw new Error('Reduce the number of questions counted in Scoring before shortening this paper.')
  if (mode === 'integer' && (!Number.isInteger(digits) || digits < 1 || digits > 9))
    throw new Error('Use between one and nine digits.')
  if (mode !== 'written' && !starter && /^[,;]|[,;]$|[,;]\s*[,;]/.test(block.key.trim()))
    throw new Error('A key is missing. Fill each position between separators.')
  const keys = answerTokens(mode, block.key, count)
  if (mode !== 'written' && !starter && keys.length !== count)
    throw new Error('Enter ' + count + ' ' + (count === 1 ? 'key' : 'keys') + '. Found ' + keys.length + '.')
  const right =
    mode === 'written' && block.points.trim() ? pointValue(block.points, 'Maximum mark') : undefined
  if (right !== undefined && right <= 0) throw new Error('The maximum mark must be positive.')
  const result = Array.from({ length: count }, (_, i): Question => {
    const current = i < remove ? paper.questions[start + i] : undefined
    // A replacement never inherits incompatible flags or hidden adjustments.
    const q: Question = { mode, correct: '', right: 1, wrong: 0, blank: 0 }
    if (mode === 'integer')
      Object.assign(q, { integerDigits: digits, integerSigned: signed, integerGrid: grid })
    if (locked && (!current || !sameFormat(current, q)))
      throw new Error('This layout has fixed question types.')
    if (current) {
      if (current.voided) q.voided = current.voided
      if (mode === 'all' && current.mode === 'all' && current.partial) q.partial = current.partial
      if (mode !== 'written')
        Object.assign(q, { right: current.right, wrong: current.wrong, blank: current.blank })
    }
    if (mode === 'written') {
      if (right === undefined && current?.mode !== 'written')
        throw new Error('Enter a maximum mark for each new written question.')
      q.right = right ?? current!.right
    } else {
      try {
        q.correct = normaliseResponse(q, starter ? (mode === 'integer' ? '0' : 'A') : keys[i])
      } catch (e) {
        throw new Error('Q' + (start + i + 1) + ' · ' + (e instanceof Error ? e.message : 'Check this key.'))
      }
    }
    if (!validKey(q, paper.options))
      throw new Error(
        'Q' +
          (start + i + 1) +
          ' · ' +
          (isNumeric(q) ? 'Check the key and marks.' : 'Use letters A–' + letters(paper.options).at(-1) + '.')
      )
    if (current && sameFormat(current, q) && current.correct === q.correct && current.right === q.right)
      return current
    return q
  })
  return [...paper.questions.slice(0, start), ...result, ...paper.questions.slice(start + remove)]
}

export function validateChoices(paper: Paper, options: number) {
  const invalid = paper.questions.findIndex((q) => !isNumeric(q) && !validKey(q, options))
  if (invalid >= 0) return 'Q' + (invalid + 1) + ' has a key outside this range. Change its key first.'
  return ''
}

export function groupField(fields: Field[], label: string, raw: string, required: boolean): Field {
  const clean = label.trim()
  if (fields.length >= 12) throw new Error('Each paper can have up to 12 fields.')
  if (!clean || clean.length > 64 || /^(name|email|code|paper)$/i.test(clean))
    throw new Error('Give this group a different label, such as Form or Team.')
  if (fields.some((f) => f.label.trim().toLowerCase() === clean.toLowerCase()))
    throw new Error('This paper already has that field.')
  const options = raw.trim() ? raw.split(/[,\n]/).map((v) => v.trim()) : []
  if (
    options.length &&
    (options.length < 2 ||
      options.length > 20 ||
      options.some((v) => !v || v.length > 64) ||
      new Set(options.map((v) => v.toLowerCase())).size !== options.length)
  )
    throw new Error(
      'Enter 2–20 different, non-empty choices of up to 64 characters each, or leave the list empty for free text.'
    )
  return {
    id: uid(),
    role: 'other',
    label: clean,
    kind: options.length ? 'choice' : 'text',
    options,
    required,
  }
}

export type RuleForm = {
  label: string
  kind: 'top' | 'score' | 'participation' | 'percentile'
  value: string
  scope: 'paper' | 'all'
}
export function planRule(form: RuleForm, paper: Paper, rules: Rule[]): Rule {
  const label = form.label.trim()
  if (!label || label.length > 120) throw new Error('Use a label of up to 120 characters.')
  if (rules.length >= 200) throw new Error('No more than 200 rules can be added.')
  const top = form.kind === 'top'
  const all = form.kind === 'participation'
  const by = top || all ? 'rank' : form.kind === 'score' ? 'score' : 'percentile'
  const min =
    by === 'rank'
      ? 1
      : by === 'percentile'
        ? integerValue(form.value, 0, 100, 'Percentile')
        : pointValue(form.value, 'Score')
  const max = top ? integerValue(form.value, 1, 20000, 'Places') : null
  return {
    id: uid(),
    by,
    label,
    min,
    max,
    color: all ? '#517372' : '#137464',
    paperIds: form.scope === 'paper' ? [paper.id] : [],
  }
}

export function correctEntry(q: Question) {
  return q.mode === 'written' ? String(q.right) : q.mode === 'one' ? q.correct[0] || '' : q.correct
}

export function exampleScript(paper: Paper, id: string, answers: string[]): Script {
  return {
    id,
    answers,
    paperId: paper.id,
    studentCode: '',
    email: '',
    page: 1,
    fields: {},
    issues: [],
    batchId: 'preview',
    source: 'Preview',
    status: 'reviewed',
    image: '',
  }
}

/** Construct a genuine tied total using equal scoring positions where possible.
 * Use the real ranker so the example follows the competition's existing rules. */
export function tieExample(preset: Preset, paper: Paper) {
  const full = paper.questions.map(correctEntry)
  const pair = new Map<number, number>()
  let swap: [number, number] | undefined
  for (const [i, q] of paper.questions.entries()) {
    if (q.voided) continue
    const difference = Math.round((q.right - q.blank) * 10000)
    const first = pair.get(difference)
    if (first !== undefined) swap = [first, i]
    else pair.set(difference, i)
  }
  const scripts = ['early', 'late'].map((id, i) => {
    const entries = full.slice()
    if (swap) entries[swap[i]] = ''
    return exampleScript(paper, id, entries)
  })
  const rows = rankProject({ preset: { ...preset, papers: [paper], awards: [], rounds: [] }, scripts })
  if (swap && rows[0].score !== rows[1].score) {
    // A best-N rule can distinguish two omissions worth the same nominal marks.
    const same = scripts.map((s) => ({ ...s, answers: full }))
    return {
      rows: rankProject({ preset: { ...preset, papers: [paper], awards: [], rounds: [] }, scripts: same }),
      swap: undefined,
    }
  }
  return { rows, swap }
}

/** The example starts at full marks. Explicit blanks stay blank even as the key changes. */
export function previewAnswers(paper: Paper, changes: Record<number, string>) {
  const invalid: number[] = []
  const entries = paper.questions.map((q, i) => {
    if (!Object.hasOwn(changes, i)) return correctEntry(q)
    if (q.voided) return ''
    try {
      const answer = normaliseResponse(q, changes[i])
      if (
        !isNumeric(q) &&
        ((q.mode === 'one' && answer.length > 1) ||
          [...answer].some((c) => !letters(paper.options).includes(c)))
      )
        throw new Error()
      return answer
    } catch {
      invalid.push(i)
      return ''
    }
  })
  return { entries, invalid }
}
