import type { Paper, Question } from '../core/types'
import { letters } from '../core/scoring'
import { csv } from '../core/io'
import type { ScanRead } from '../scan/read'
import type { TestPattern } from '../scan/routing'
import type { SheetCopy } from '../scan/sheets'

export const patterns = ['A', 'B'] as const
export function automaticQuestion(q: Question) {
  return q.mode !== 'written' && (q.mode !== 'integer' || !!q.integerGrid)
}

/** Show every printed digit, even when canonical storage drops the padding. */
export function displayPattern(q: Question, value: string) {
  if (!value) return '–'
  if (q.mode !== 'integer') return value
  const sign = q.integerSigned ? (value.startsWith('-') ? '−' : '+') : ''
  return sign + value.replace(/^-/, '').padStart(q.integerDigits ?? 3, '0')
}

// These patterns depend only on the sheet layout. They never use a real
// answer key, a pupil code, a name or an existing script.
export function testPattern(paper: Paper, side: TestPattern) {
  const options = letters(paper.options)
  const marks = paper.questions.map((q, i) => {
    if (!automaticQuestion(q)) return ''
    if (q.mode === 'integer') {
      const digits = Array.from({ length: q.integerDigits ?? 3 }, (_, column) => {
        const a = (i + column * 3) % 10
        return side === 'A' ? a : 9 - a
      })
      const n = Number(digits.join(''))
      return String(q.integerSigned && side === 'B' ? -n : n)
    }
    if (side === 'A') return i % 7 === 5 ? '' : options[i % options.length]
    if (i % 7 === 1) return ''
    if (i % 11 === 2) return options[0] + options[options.length - 1]
    return options[options.length - 1 - (i % options.length)]
  })
  const fields: Record<string, string> = {}
  for (const f of paper.fields) {
    if (f.kind === 'choice') fields[f.id] = f.options[side === 'A' ? 0 : f.options.length - 1]
  }
  return { marks, fields }
}

export function scannerCopies(paper: Paper, byHand: boolean): SheetCopy[] {
  return patterns.map((scannerTest) => {
    if (byHand) return { paper, scannerTest }
    const { marks, fields } = testPattern(paper, scannerTest)
    return {
      paper,
      scannerTest,
      marks,
      student: { code: '', name: '', email: '', paperId: paper.id, fields },
    }
  })
}

export type TestRead = Pick<
  ScanRead,
  'paperId' | 'scannerTest' | 'issues' | 'answers' | 'fields' | 'optical'
> &
  Partial<Pick<ScanRead, 'ink'>>
export type TestPage = { source: string; page: number; read?: TestRead; error?: string }
type Comparison = {
  source: string
  page: number
  side?: TestPattern
  checks: number
  matched: number
  issues: string[]
  quality?: number
  adjusted?: number
  weakestMark?: number
  strongestBlank?: number
}

export function checkScanner(paper: Paper, pages: TestPage[]) {
  const seen = new Set<TestPattern>()
  const rows = pages.map(({ source, page, read, error }): Comparison => {
    const row: Comparison = { source, page, checks: 0, matched: 0, issues: [] }
    if (!read || error) {
      row.issues.push(error || 'Page unreadable. Rescan at 150–300 dpi.')
      return row
    }
    const side = read.scannerTest
    if (side === 'conflict') {
      row.issues.push(read.issues[0]?.message || 'The scanner test codes disagree.')
      return row
    }
    row.side = side
    if (!side || read.paperId !== paper.id) {
      row.issues.push(
        read.issues.some((i) => i.kind === 'registration')
          ? 'Missing corners. Scan the whole sheet at actual size.'
          : side
            ? 'Wrong layout. Check the paper or print a fresh test.'
            : 'No matching test code. Use only pages from Test scanner and keep both strips clear.'
      )
      return row
    }
    if (seen.has(side)) row.issues.push('Repeated test ' + side + '. Scan one of each page.')
    seen.add(side)
    const { marks, fields } = testPattern(paper, side)
    row.quality = read.optical?.quality
    row.adjusted = read.optical?.aligned
    function compare(label: string, expected: string, actual: string | undefined) {
      row.checks++
      if (expected === actual) row.matched++
      else
        row.issues.push(
          label +
            ' · expected ' +
            (expected || 'blank') +
            ', read ' +
            (actual === undefined ? 'nothing' : actual || 'blank') +
            '.'
        )
    }
    marks.forEach((value, i) => {
      const question = paper.questions[i]
      if (!automaticQuestion(question)) return
      const label = 'Q' + (i + 1)
      compare(label, value, read.answers[i])
      const shape = read.optical?.answers[i]
      if (shape !== undefined && shape !== value && shape !== read.answers[i])
        row.issues.push(label + ' · shape reading differs from the pattern.')
      // A digit row stores just the strongest choice, so include only MCQ
      // circles when comparing filled with deliberately empty circles.
      if (question.mode === 'integer') return
      read.ink?.[i]?.forEach((ink, option) => {
        if (value.includes(String.fromCharCode(65 + option)))
          row.weakestMark = Math.min(row.weakestMark ?? 1, ink)
        else row.strongestBlank = Math.max(row.strongestBlank ?? 0, ink)
      })
    })
    for (const f of paper.fields) if (f.kind === 'choice') compare(f.label, fields[f.id], read.fields[f.id])
    for (const issue of read.issues) {
      if (issue.kind === 'field' && paper.fields.some((f) => f.id === issue.fieldId && f.kind === 'text'))
        continue
      if (
        issue.kind === 'answer' &&
        issue.question !== undefined &&
        paper.questions[issue.question] &&
        !automaticQuestion(paper.questions[issue.question])
      )
        continue
      row.issues.push(issue.message)
    }
    return row
  })
  const missing = patterns.filter((s) => !seen.has(s))
  return { rows, missing, pass: !missing.length && rows.every((r) => !r.issues.length) }
}

export function scannerCsv(paper: Paper, result: ReturnType<typeof checkScanner>) {
  return csv([
    [
      'Paper',
      'PDF',
      'Page',
      'Pattern',
      'Matched',
      'Expected checks',
      'Finding',
      'Scan quality / 100',
      'Locally adjusted questions',
      'Lowest MCQ fill',
      'Highest MCQ background',
    ],
    ...result.rows.flatMap((row) =>
      (row.issues.length ? row.issues : ['All checks passed']).map((issue) => [
        paper.code,
        row.source,
        row.page,
        row.side || '',
        row.matched,
        row.checks,
        issue,
        row.quality ?? '',
        row.adjusted ?? '',
        row.weakestMark ?? '',
        row.strongestBlank ?? '',
      ])
    ),
    ...result.missing.map((side) => [paper.code, '', '', side, 0, '', 'Missing test page', '', '', '', '']),
  ])
}
