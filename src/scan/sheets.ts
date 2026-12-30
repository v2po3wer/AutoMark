import { pageFrame } from '../sheets/geometry'
import type { SheetItem } from '../sheets/design'
import type { PDFEmbeddedPage, PDFImage } from 'pdf-lib'
import { PrintJob, Sheet, colour, lineText } from '../print/page'
import { maxScore, numberText, scoringSummary } from '../core/scoring'
import type { Paper, Preset, Question, RosterEntry } from '../core/types'
import {
  ANCHOR,
  BODY,
  BOTTOM,
  MARGIN,
  PAGE,
  STRIP,
  plan,
  stripLeft,
  stripY,
  type Block,
  type Bubble,
  type PagePlan,
  type AnswerRow,
} from './layout'
import { nameBoxes } from './nameBoxes'
import { encode, divided, singleLine, type TestPattern } from './routing'

export type SheetCopy = {
  paper: Paper
  student?: RosterEntry
  /** Optional synthetic pen marks. Ordinary student copies leave these unset. */
  marks?: string[]
  faint?: number[]
  scannerTest?: TestPattern
}

const black = '#000000'
const textInk = '#111111'
const faintRule = '#ABB0B5'
const centre = PAGE.width / 2
const right = PAGE.width - MARGIN
const serif = { font: 'serif' as const, colour: textInk }
const bold = { font: 'serifBold' as const, colour: textInk }
const note = { font: 'sans' as const, colour: '#242424' }

function circle(sheet: Sheet, b: Bubble) {
  sheet.page.drawCircle({
    x: b.x,
    y: sheet.h - b.y,
    size: b.radius,
    borderWidth: b.radius < 5 ? 0.72 : 0.83,
    borderColor: colour('#383838'),
    color: colour('#FFFFFF'),
  })
}

const tones = { ink: textInk, teal: '#005B51', blue: '#193A67', plum: '#55234C' }
function theme(paper: Paper) {
  const sans = paper.sheet?.font === 'sans'
  const colour = tones[paper.sheet?.colour ?? 'ink']
  return {
    normal: sans ? note : serif,
    strong: { font: sans ? ('sansBold' as const) : ('serifBold' as const), colour },
    colour,
  }
}
function heading(sheet: Sheet, paper: Paper, image?: PDFImage) {
  const d = paper.sheet
  const { normal, strong, colour } = theme(paper)
  const { name, season } = sheet.job.preset
  const side = ANCHOR.side
  for (const x of [ANCHOR.inset, PAGE.width - ANCHOR.inset])
    for (const y of stripY) sheet.box(x - side / 2, y - side / 2, side, side, black)
  if (image && d?.logo !== 'none')
    sheet.image(image, d?.logo === 'right' ? right - 61 : MARGIN - 3, 36, 64, 64)
  const codeX = d?.logo === 'right' ? MARGIN + 30 : right - 30
  const title = d?.heading?.trim() || [name, season].filter(Boolean).join(' ')
  const titleWidth = BODY - 154
  const align = d?.headingAlign ?? 'center'
  const titleX = centre + (align === 'center' ? 0 : ((align === 'left' ? -1 : 1) * titleWidth) / 2)
  if (sheet.job.width(title, strong.font, 16) <= titleWidth) {
    sheet.text(title, titleX, 65, { ...strong, size: d?.headingSize ?? 25, align, width: titleWidth })
  } else {
    let size = 15,
      lines = sheet.wrap(title, strong.font, size, titleWidth)
    while (lines.length > 2 && size > 8) {
      size -= 0.5
      lines = sheet.wrap(title, strong.font, size, titleWidth)
    }
    const leading = Math.min(17, 30 / Math.max(1, lines.length - 1))
    lines.forEach((value, i) =>
      sheet.text(value, titleX, 60 + (i - (lines.length - 1) / 2) * leading, {
        ...strong,
        size: Math.min(size, d?.headingSize ?? 25),
        align,
        width: titleWidth,
      })
    )
  }
  const subtitle = d?.subtitle?.trim() || [paper.title, 'Answer sheet'].filter(Boolean).join('   ·   ')
  sheet.text(subtitle, titleX, 90, { ...normal, size: 17, align, width: BODY - 154 })
  sheet.text(paper.code, codeX, 68, { ...strong, size: 18, align: 'center', width: 68 })
  const maximum = maxScore(paper)
  sheet.text(numberText(maximum) + (maximum === 1 ? ' mark' : ' marks'), codeX, 84, {
    ...note,
    size: 9.6,
    align: 'center',
    width: 68,
  })
  sheet.line(MARGIN, 106, right, 106, d?.colour ? colour : black, 0.8)
}

function fields(sheet: Sheet, view: PagePlan, paper: Paper) {
  const { strong } = theme(paper)
  if (!view.fields.length) return
  sheet.text(paper.sheet?.fieldHeading || 'Your details', MARGIN, view.detailsTop - 9, {
    ...strong,
    size: 15,
    width: 107,
  })
  for (const { x, y, w, field, labelWidth, bubbles, optionsWidth } of view.fields) {
    const mid = y + view.fieldHeight / 2
    if (divided(field)) {
      for (const box of nameBoxes({ x, y, w, h: view.fieldHeight })) {
        sheet.text(box.title, box.labelX, mid + 4, { ...strong, size: 12, width: box.labelWidth - 6 })
        const { x: left, y: top, w: width, h: height } = box
        const right = left + width,
          bottom = top + height
        const rule = '#81878B'
        sheet.line(left, top, right, top, rule, 0.6)
        sheet.line(right, top, right, bottom, rule, 0.6)
        sheet.line(left, bottom, right, bottom, rule, 0.6)
        sheet.line(left, top, left, bottom, rule, 0.6)
      }
      continue
    }
    sheet.text(field.label, x, mid + 4, { ...strong, size: 12.4, width: labelWidth - 7 })
    if (field.kind === 'text') {
      const underline = mid + Math.min(11, view.fieldHeight / 2 - 0.8)
      sheet.line(x + labelWidth, underline, x + w, underline, '#626262', 0.57)
    } else {
      for (const [i, b] of bubbles.entries()) {
        circle(sheet, b)
        sheet.text(b.value, b.x + 10.2, b.y + 3.8, { ...note, size: 10.7, width: optionsWidth[i] })
      }
    }
  }
}

function directions(sheet: Sheet, paper: Paper, view: PagePlan) {
  const { instructionTop: top, instructionBottom: bottom } = view
  const anyAll = paper.questions.some((q) => q.mode === 'all')
  const mixed = anyAll && paper.questions.some((q) => q.mode === 'one')
  const multiple = mixed
    ? '* Shade all correct letters for starred questions. For other letter questions, shade one.'
    : anyAll
      ? 'For questions with letter choices, shade all correct letters.'
      : ''
  const grid = paper.questions.some((q) => q.mode === 'integer' && q.integerGrid)
  const signed = paper.questions.some((q) => q.mode === 'integer' && q.integerGrid && q.integerSigned)
  const manual = paper.questions.some((q) => q.mode === 'integer' && !q.integerGrid)
  const writing = paper.questions.some((q) => q.mode === 'written')
  const choices = paper.questions.some((q) => q.mode === 'all' || q.mode === 'one')
  const reminder = grid
    ? 'Digit grids · Shade one per row, top to bottom, including leading zeroes' +
      (signed ? ' and the sign where shown.' : '.')
    : multiple
  let instructions = lineText(paper.instructions)
  const stock =
    !instructions ||
    /^Use a dark pencil\. Fill (each circle completely|one circle completely for each answer)\. Rub out changes fully\.$/.test(
      instructions
    )
  if (stock && (manual || writing || !choices))
    instructions = [
      choices || grid ? 'Use a dark pencil. Fill circles fully.' : '',
      manual ? 'Write integers in the boxes.' : '',
      writing ? 'Leave mark boxes to staff.' : '',
    ]
      .filter(Boolean)
      .join(' ')
  if (!instructions)
    instructions = 'Fill each selected circle completely with a dark pencil. Rub out changes fully.'
  if (grid && multiple) instructions += ' ' + multiple
  if (anyAll)
    instructions = instructions.replace(
      'Fill one circle completely for each answer.',
      'Fill each selected circle completely.'
    )
  sheet.line(MARGIN, top, right, top, '#747474', 0.6)
  sheet.line(MARGIN, bottom, right, bottom, '#747474', 0.6)
  const h = (top + bottom) / 2
  if (grid || choices) sheet.circle(MARGIN + 9, h, 6.2, '#191919')
  const width = BODY - 28
  let size = 11
  let lines = sheet.wrap(instructions, 'sans', size, width)
  if (reminder) lines.push(reminder)
  while (lines.length > 3 && size > 8) {
    size -= 0.5
    lines = sheet.wrap(instructions, 'sans', size, width)
    if (reminder) lines.push(reminder)
  }
  if (lines.length > 3) throw new Error('Shorten the answer sheet instructions to fit three lines.')
  const leading = Math.min(13, size * 1.25)
  lines.forEach((value, i) =>
    sheet.text(value, MARGIN + 24, h + size * 0.34 + (i - (lines.length - 1) / 2) * leading, {
      ...note,
      size,
      width,
      font: reminder && i === lines.length - 1 ? 'sansBold' : 'sans',
    })
  )
}

function numericRow(sheet: Sheet, row: AnswerRow, paper: Paper, numberWidth: number) {
  const q = paper.questions[row.index]
  const { x, y, w, h, grid } = row
  const { strong } = theme(paper)
  const middle = y + h / 2
  if (grid) {
    const pitch = h / (grid.length + 1)
    const digits = grid[grid.length - 1]
    const size = Math.min(12, pitch * 0.72, (digits[1].x - digits[0].x) * 0.85)
    const start = digits[0].x - (digits[1].x - digits[0].x) / 2
    const left = (x + start) / 2
    sheet.text('Q' + (row.index + 1), left, y + 0.5 * pitch + size * 0.33, {
      ...strong,
      size,
      align: 'center',
      width: start - x - 4,
    })
    for (const b of digits)
      sheet.text(b.value, b.x, y + 0.5 * pitch + size * 0.33, { ...strong, size, align: 'center' })
    for (const [i, choices] of grid.entries()) {
      const sign = choices.length === 2
      const digit = i + 1 - Number(!!q.integerSigned)
      const label = sign ? 'Sign' : digit + (['', 'st', 'nd', 'rd'][digit] ?? 'th')
      sheet.text(label, left, choices[0].y + size * 0.33, {
        ...note,
        size: size * 0.91,
        width: start - x - 4,
        align: 'center',
      })
      for (const b of choices) {
        circle(sheet, b)
        if (sign)
          sheet.text(b.value === '-' ? '−' : '+', b.x - b.radius - 6, b.y + size * 0.34, {
            ...strong,
            size,
            align: 'right',
          })
      }
    }
    sheet.line(x, y + h, x + w, y + h, '#93989C', 0.5)
    return
  }
  const innerHeight = Math.min(23, h - 4)
  const textSize = Math.min(12, h * 0.5)
  const signed = q.mode === 'integer' && !!q.integerSigned
  const writing = q.mode === 'written'
  const cells = writing ? 1 : (q.integerDigits ?? 3) + Number(signed)
  const hint = writing ? 'Mark' : signed ? '±' : ''
  const tail = writing ? ' / ' + numberText(q.right) : ''
  const available = w - numberWidth - 4
  const hintWidth = hint ? Math.min(available * 0.24, writing ? 34 : 14) : 0
  const tailWidth = tail ? Math.min(available * 0.27, 46) : 0
  const cellWidth = Math.min(writing ? 90 : 23, (available - hintWidth - tailWidth) / cells)
  const left = x + numberWidth + (available - hintWidth - tailWidth - cellWidth * cells) / 2
  if (hint)
    sheet.text(hint, left, middle + textSize * 0.35, { ...note, size: textSize, width: hintWidth - 2 })
  if (tail)
    sheet.text(tail, left + hintWidth + cellWidth * cells + 3, middle + textSize * 0.35, {
      ...note,
      size: textSize,
      width: tailWidth - 3,
    })
  const top = middle - innerHeight / 2
  const start = left + hintWidth
  const end = start + cellWidth * cells
  sheet.box(start, top, end - start, innerHeight, '#FFFFFF')
  sheet.line(start, top, end, top, '#595E64')
  sheet.line(start, top + innerHeight, end, top + innerHeight, '#595E64')
  for (let i = 0; i <= cells; i++)
    sheet.line(
      start + i * cellWidth,
      top,
      start + i * cellWidth,
      top + innerHeight,
      i === 0 || i === cells || (signed && i === 1) ? '#595E64' : '#A3ACAE'
    )
}

function grid(sheet: Sheet, paper: Paper, view: PagePlan) {
  const mixed = paper.questions.some((q) => q.mode === 'all') && paper.questions.some((q) => q.mode === 'one')
  const compact = view.blocks.length >= 3
  const { strong } = theme(paper)
  const d = paper.sheet
  const large = d?.density === 'large'
  for (const { x, width, numberWidth, rows, step } of view.blocks) {
    const first = rows[0],
      last = rows[rows.length - 1]
    const top = first.y
    const range =
      first === last
        ? 'Question ' + (first.index + 1)
        : 'Questions ' + (first.index + 1) + '–' + (last.index + 1)
    sheet.text(range, x, top - 29, { ...strong, size: compact ? 12 : 14.5, width })
    sheet.line(x, top - 22, x + width, top - 22, textInk, 0.64)
    const letters = rows.find((r) => r.bubbles.length > 0)
    if (letters) {
      sheet.text('Q', x + numberWidth / 2, top - 7, {
        ...strong,
        size: compact ? 10.6 : 12.5,
        align: 'center',
      })
      for (const b of letters.bubbles)
        sheet.text(b.value, b.x, top - 7, {
          ...strong,
          size: Math.min(large ? 14 : 12.5, step * 0.83),
          align: 'center',
        })
    } else {
      const labels = new Set(
        rows.map((r) =>
          r.grid ? 'Digit grid' : paper.questions[r.index].mode === 'written' ? 'Examiner only' : 'Integer'
        )
      )
      sheet.text([...labels].join('   /   '), x, top - 7, { ...strong, size: 11, width })
    }
    sheet.line(x, top - 1, x + width, top - 1, '#515151', 0.56)
    for (const [n, row] of rows.entries()) {
      const style = d?.style ?? 'stripe'
      if (style === 'stripe' && n % 2 === 1) sheet.box(x, row.y, width, row.h, '#F2F3F4')
      if (n > 0 && (style === 'lines' || n % 5 === 0)) {
        const previous = rows[n - 1]
        const y = (row.y + previous.y + previous.h) / 2
        sheet.line(x, y, x + width, y, faintRule, 0.56)
      }
      const star = mixed && paper.questions[row.index].mode === 'all' ? '*' : ''
      const size = Math.min(large ? 15 : 12.6, row.h * 0.76)
      if (!row.grid)
        sheet.text(row.index + 1 + star, x + numberWidth / 2, row.y + row.h / 2 + size * 0.335, {
          ...strong,
          size,
          align: 'center',
          width: numberWidth - 3,
        })
      if (row.bubbles.length) row.bubbles.forEach((b) => circle(sheet, b))
      else numericRow(sheet, row, paper, numberWidth)
    }
    const end = last.y + last.h + 1
    sheet.line(x, end, x + width, end, '#515151', 0.56)
  }
}

function bands(questions: Question[]) {
  const groups: { first: number; last: number; q: Question }[] = []
  questions.forEach((q, i) => {
    if (q.voided) {
      const credit = q.voided === 'drop' ? 0 : q.right
      q = { ...q, right: credit, wrong: credit, blank: credit }
    }
    const g = groups[groups.length - 1]
    if (g && g.q.right === q.right && g.q.wrong === q.wrong && g.q.blank === q.blank) g.last = i + 1
    else groups.push({ first: i + 1, last: i + 1, q })
  })
  return groups
}

function scoring(sheet: Sheet, paper: Paper, block: Block) {
  const { x, width, rows } = block
  const last = rows[rows.length - 1]
  const available = BOTTOM - last.y - last.h - 18
  if (
    paper.sheet?.scheme === false ||
    paper.questions.some((q) => q.mode === 'written') ||
    paper.sheet?.items?.some(
      (item) => item.x < x + width + 4 && item.x + item.w + 4 > x && item.y + item.h >= last.y + last.h
    )
  )
    return
  const groups = bands(paper.questions)
  if (width < 198 || available < 47 + groups.length * 15) return
  const format = (n: number) => (n < 0 ? '−' + numberText(-n) : n > 0 ? '+' + numberText(n) : '0')
  const height = Math.min(available, 55 + groups.length * 23)
  const top = last.y + last.h + Math.min(28, available - height + 18)
  sheet.text('Marking scheme', x, top + 11, { ...bold, size: 14.5 })
  sheet.line(x, top + 17, x + width, top + 17, textInk, 0.64)
  const centres = [0.166, 0.46, 0.69, 0.896].map((frac) => x + width * frac)
  ;['Questions', 'Correct', 'Wrong', 'Blank'].forEach((value, i) =>
    sheet.text(value, centres[i], top + 32, { ...bold, size: 11.4, align: 'center' })
  )
  sheet.line(x, top + 38, x + width, top + 38, '#515151', 0.56)
  const rowHeight = (height - 39) / groups.length
  groups.forEach(({ first, last, q }, index) => {
    const range = first === last ? String(first) : first + '–' + last
    const y = top + 39 + index * rowHeight
    if (index % 2) sheet.box(x, y, width, rowHeight, '#F2F3F4')
    ;[range, format(q.right), format(q.wrong), format(q.blank)].forEach((value, i) =>
      sheet.text(value, centres[i], y + rowHeight / 2 + 3.8, {
        ...serif,
        size: 12,
        align: 'center',
        width: width * 0.21,
      })
    )
  })
  sheet.line(x, top + height + 0.5, x + width, top + height + 0.5, '#515151', 0.56)
}

function extraItem(sheet: Sheet, item: SheetItem, paper: Paper) {
  const { x, y, w, h, size, text, align } = item
  const { normal, strong, colour } = theme(paper)
  if (item.kind === 'line') {
    sheet.line(x, y + h / 2, x + w, y + h / 2, colour, item.bold ? 1.6 : 0.7)
    return
  }
  const settings = item.bold ? strong : normal
  const lines = sheet.wrap(text, settings.font, size, w)
  const step = size * 1.22
  if (
    text.trim() &&
    (lines.length * step > h + 0.01 || lines.some((s) => sheet.job.width(s, settings.font, size) > w + 0.01))
  )
    throw new Error('The note does not fit. Increase its box size, reduce the type size or shorten the text.')
  for (const [i, l] of lines.entries())
    sheet.text(l, x + (align === 'left' ? 0 : align === 'right' ? w : w / 2), y + size + i * step, {
      ...settings,
      size,
      align,
      width: w,
    })
}

function background(sheet: Sheet, paper: Paper, view: PagePlan, image?: PDFImage) {
  heading(sheet, paper, image)
  fields(sheet, view, paper)
  directions(sheet, paper, view)
  grid(sheet, paper, view)
  scoring(sheet, paper, view.blocks[view.blocks.length - 1])
  for (const item of paper.sheet?.items ?? []) extraItem(sheet, item, paper)
  sheet.text(scoringSummary(paper), centre, 774, { ...note, size: 9.1, width: BODY, align: 'center' })
  sheet.line(MARGIN, 779, right, 779, textInk, 0.62)
  sheet.text(sheet.job.preset.organisation || paper.code, MARGIN, 795, {
    font: 'italic',
    size: 10.6,
    width: BODY * 0.5,
  })
  sheet.text('Keep both codes and the four corner squares clear.', right, 795, {
    ...note,
    size: 9.6,
    align: 'right',
    width: BODY * 0.48,
  })
}

function routing(sheet: Sheet, paper: Paper, code?: string, scannerTest?: TestPattern) {
  for (const [position, y] of stripY.entries()) {
    const bits = encode(paper, code, position === 1, scannerTest)
    for (let i = 0; i < bits.length; i++) {
      if (!bits[i]) continue
      const start = i
      while (bits[i + 1]) i++
      sheet.box(
        stripLeft + start * STRIP.step,
        y - STRIP.height / 2,
        (i - start + 1) * STRIP.step,
        STRIP.height,
        black
      )
    }
  }
}

function personalise(sheet: Sheet, student: RosterEntry, view: PagePlan) {
  const printedName = view.fields.some(({ field }) => field.role === 'name')
  const code = student.code ? 'Candidate ' + student.code : ''
  if (view.fields.length) {
    const details = [printedName ? '' : student.name, code].filter(Boolean).join(' · ')
    sheet.text(details, right, view.detailsTop - 9, { ...note, size: 10, align: 'right', width: BODY - 112 })
  } else {
    sheet.text(student.name, MARGIN, 115.5, { ...bold, size: 10.4, width: BODY - 134 })
    sheet.text(code, right, 115.5, { ...note, size: 9.2, align: 'right', width: 130 })
  }
  for (const { field, x, y, labelWidth, w, bubbles } of view.fields) {
    const value =
      field.role === 'name' ? student.name : field.role === 'email' ? student.email : student.fields[field.id]
    if (!value) continue
    if (field.kind === 'text') {
      sheet.text(value, x + labelWidth + 5, y + view.fieldHeight / 2 + 4, {
        ...serif,
        size: 15,
        width: w - labelWidth - 10,
      })
    } else {
      const match = bubbles.find((b) => b.value === value)
      if (match) sheet.circle(match.x, match.y, match.radius - 0.18, '#181818')
    }
  }
}

function sampleMarks(sheet: Sheet, copy: SheetCopy, view: PagePlan) {
  if (!copy.marks) return
  const id = Number(copy.student?.code || 0)
  for (const { index, bubbles, grid } of view.answers) {
    const choices = copy.marks[index]
    if (!choices) continue
    const faint = copy.faint?.includes(index)
    const selected = bubbles.filter((b) => choices.includes(b.value))
    if (grid) {
      const q = copy.paper.questions[index]
      const digits = q.integerDigits ?? 3
      if (
        !(q.integerSigned ? /^[+-]?\d+$/ : /^\d+$/).test(choices) ||
        choices.replace(/^[+-]/, '').length > digits
      )
        throw new Error('Invalid sample for the integer grid on question ' + (index + 1) + '.')
      const symbols =
        (q.integerSigned ? (Number(choices) < 0 ? '-' : '+') : '') +
        choices.replace(/^[+-]/, '').padStart(digits, '0')
      grid.forEach((digit, i) => selected.push(digit.find((b) => b.value === symbols[i])!))
    }
    for (const b of selected) {
      // Slight variation in density, shape and centring so the test pages
      // exercise the same optical path as real pencil marks.
      const offset = Math.sin(id * 23 + index * 7 + b.x)
      const tone = faint ? 154 : Math.round(47 + offset * 21)
      const byte = tone.toString(16).padStart(2, '0')
      sheet.page.drawEllipse({
        x: b.x + b.radius * 0.096 * offset,
        y: sheet.h - b.y + b.radius * 0.08 * Math.cos(index + id),
        xScale: b.radius * (0.89 + 0.063 * offset),
        yScale: b.radius * (0.88 - 0.052 * offset),
        color: colour('#' + byte.repeat(3)),
      })
    }
  }
}

/** Each copy is an independent single-sided sheet, including mixed batches. */
export async function makeSheets(preset: Preset, copies: SheetCopy[]): Promise<Uint8Array> {
  if (!copies.length) throw new Error('Choose at least one paper to print.')
  const job = await PrintJob.create(preset)
  job.pdf.setTitle([preset.name, preset.season, 'Answer sheets'].filter(Boolean).join(' '))
  const pages = new Map<Paper, { template: PDFEmbeddedPage; view: PagePlan }>()
  const personalised = new Map<Paper, Paper>()
  for (const copy of copies) {
    const { student } = copy
    let paper = copy.paper
    if (student?.name.trim() && paper.fields.some(divided)) {
      // Preserve the registered spelling, including mononyms and multi-part names.
      if (!personalised.has(paper)) personalised.set(paper, singleLine(paper))
      paper = personalised.get(paper)!
    }
    if (student?.paperId && student.paperId !== paper.id)
      throw new Error('The student and answer sheet belong to different papers.')
    let base = pages.get(paper)
    if (!base) {
      const view = plan(paper)
      const page = job.page()
      const logo = paper.sheet?.artwork ? await job.image(paper.sheet.artwork, true) : job.logo
      background(page, paper, view, logo)
      // Reuse a vector form across a register instead of redrawing 1,000
      // circles, all labels and the crest for every personalised page.
      await job.flushText()
      const template = await job.pdf.embedPage(page.page)
      job.pdf.removePage(job.pdf.getPageCount() - 1)
      base = { template, view }
      pages.set(paper, base)
    }
    const sheet = job.page()
    sheet.page.drawPage(base.template)
    routing(sheet, paper, student?.code, copy.scannerTest)
    // Keep the prompt in the details heading, outside every handwriting crop.
    // The same background can serve blank and pre-filled copies in a single run.
    if (
      !copy.scannerTest &&
      !student?.name.trim() &&
      paper.fields.some((f) => f.role === 'name' && f.kind === 'text' && f.blockCapitals !== false)
    ) {
      sheet.text('Write your full name in BLOCK CAPITALS.', MARGIN + 112, base.view.detailsTop - 9, {
        ...note,
        font: 'sansBold',
        size: 12,
        width: BODY - 232, // Leave space for the heading on the left and a candidate code on the right.
      })
    }
    if (copy.scannerTest) {
      // Only replace the title and the directions. Keep the actual geometry,
      // code positions, question numbers and bubbles of the organiser's paper.
      const { instructionTop: top, instructionBottom: bottom } = base.view
      sheet.box(MARGIN + 75, 38, BODY - 150, 61, '#FFFFFF')
      sheet.text('SCANNER TEST  ' + copy.scannerTest, centre, 62, {
        ...bold,
        size: 22,
        align: 'center',
        width: BODY - 154,
      })
      sheet.text('Staff only   ·   Keep out of pupil packs', centre, 87, {
        ...note,
        size: 13,
        align: 'center',
        width: BODY - 154,
      })
      sheet.box(MARGIN, top + 1, BODY, bottom - top - 2, '#FFFFFF')
      const mode = copy.marks
        ? 'Pre-filled pattern   ·   Leave the marks as printed.'
        : 'Hand test   ·   Follow the pattern in Test scanner.'
      sheet.text(mode, centre, (top + bottom) / 2 + 4, {
        ...note,
        font: 'sansBold',
        size: 12,
        align: 'center',
        width: BODY - 12,
      })
    }
    if (student) personalise(sheet, student, base.view)
    sampleMarks(sheet, copy, base.view)
    if (paper.sheet?.size && paper.sheet.size !== 'a4') {
      // Complete any system-font image runs before sizing the whole page.
      await job.flushText()
      const frame = pageFrame(paper.sheet)
      sheet.page.scaleContent(frame.scale, frame.scale)
      sheet.page.translateContent(frame.x, frame.y)
      sheet.page.setSize(frame.width, frame.height)
    }
  }
  return job.finish()
}
