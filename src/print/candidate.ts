import { type Sheet, tint } from './page'
import type { Question } from '../core/types'
import { numberText } from '../core/scoring'
export const navy = '#1B2B4C',
  wine = '#AD1832',
  gold = '#B5770C',
  slate = '#304361',
  wash = '#EAF0F6',
  fog = '#CFDAE6'
export function masthead(s: Sheet, section: string, title: string, detail: string, season: string) {
  const left = s.job.logo ? 113 : 38
  s.crest(37, 24, 61)
  s.text(section.toUpperCase(), left, 36, { font: 'sansBold', size: 9.3, colour: wine, width: 338 })
  s.text(season, 557, 36, { align: 'right', font: 'sansBold', size: 10, colour: wine, width: 96 })
  s.text(title, left, 63, { font: 'serifBold', size: 24, colour: navy, width: 557 - left })
  s.text(detail, left, 82, { size: 10.7, colour: slate, width: 557 - left })
  s.line(38, 99, 557, 99, navy, 1.2)
  s.line(38, 99, 97, 99, gold, 2.7)
}
export function runningFoot(s: Sheet, label: string, n: number) {
  s.line(38, 797, 557, 797, fog, 0.85)
  s.text(label, 38, 815, { size: 9, colour: slate, width: 418 })
  s.text('PRIVATE     /     ' + String(n).padStart(2, '0'), 557, 815, {
    size: 9,
    align: 'right',
    font: 'sansBold',
    colour: wine,
    width: 94,
  })
}
type Entry = { q: Question; m: number; a: string; i: number }
export function strip(s: Sheet, rows: Entry[], y: number) {
  const key = ['Full marks', 'Partial', 'Incorrect', 'Blank', 'Voided'],
    colours = [navy, gold, wine, '#D9E2EB', '#F0EFED']
  const w = 519 / rows.length
  const counts = [0, 0, 0, 0, 0]
  rows.forEach(({ q, m, a, i }, j) => {
    const k = q.voided ? 4 : !a ? 3 : m === q.right ? 0 : m > 0 ? 1 : 2
    counts[k]++
    const left = 38 + w * j
    s.box(left, y, w - 1.6, 19, colours[k])
    s.text(String(i + 1), left + (w - 1.6) / 2, y + 12.8, {
      font: 'sansBold',
      size: 9,
      align: 'center',
      width: w - 4,
      colour: k < 3 ? '#FFFFFF' : navy,
    })
  })
  let x = 38
  key.forEach((name, i) => {
    if (!counts[i]) return
    s.box(x, y + 28, 7, 7, colours[i])
    const text = name + '  ' + counts[i]
    s.text(text, x + 11, y + 35, { font: 'sansBold', size: 9, colour: slate })
    x += s.job.width(text, 'sansBold', 9) + 30
  })
}
export function marksChart(s: Sheet, items: Entry[], means: number[] | undefined, y: number, pass?: number) {
  const w = 515 / items.length
  const max = Math.max(...items.map((a) => a.q.right), 1)
  const baseline = y + 88
  for (const val of [0, max / 2, max]) {
    const h = baseline - (72 * val) / max
    s.line(63, h, 554, h, fog, 0.55)
    s.text(numberText(val), 55, h + 3, { align: 'right', size: 8, colour: slate, width: 18 })
  }
  items.forEach(({ q, m, i }, j) => {
    const cx = 62 + (491 * (j + 0.5)) / items.length
    const width = Math.min(43, w * 0.56)
    if (!q.voided) {
      const h = (Math.max(0, m) * 72) / max
      if (h) s.box(cx - width / 2, baseline - h, width, h, pass && m >= pass ? navy : pass ? gold : navy)
      s.text(numberText(m), cx, baseline - h - 4, {
        size: 9,
        font: 'sansBold',
        align: 'center',
        width: w * 0.7,
        colour: navy,
      })
      if (means) {
        const middle = baseline - (Math.max(0, means[j]) * 72) / max
        s.line(cx - width * 0.55, middle, cx + width * 0.55, middle, wine, 2)
      }
    }
    s.text('Q' + (i + 1), cx, baseline + 14, {
      align: 'center',
      size: 9,
      colour: slate,
      font: 'sansBold',
      width: w * 0.8,
    })
  })
  if (pass && pass <= max) {
    const h = baseline - (72 * pass) / max
    for (let x = 63; x < 552; x += 6) s.line(x, h, x + 3, h, '#9D7A36', 0.7)
  }
  s.text(
    (pass
      ? 'Navy bars show solved problems. The dotted line marks ' + pass + ' out of ' + max + '. '
      : 'Bars show your marks. ') + (means ? 'Red lines show the group mean.' : ''),
    38,
    y + 119,
    { size: 9.4, colour: slate, width: 519 }
  )
}
export function distribution(s: Sheet, values: number[], score: number, max: number, y: number) {
  const low = Math.min(0, ...values),
    high = Math.max(max, ...values)
  const step = Math.max(1, Math.ceil((high - low) / 10))
  const count = Math.max(1, Math.ceil((high - low) / step))
  const slot = (v: number) => Math.max(0, Math.min(count - 1, Math.floor((v - low) / step)))
  const counts = Array<number>(count).fill(0)
  values.forEach((v) => counts[slot(v)]++)
  const top = Math.max(1, ...counts),
    w = 475 / count
  s.text('Number of pupils', 38, y, { font: 'sansBold', size: 9, colour: slate })
  s.box(398, y - 8, 9, 8, wine)
  s.text('Your score   ' + numberText(score) + ' / ' + numberText(max), 414, y, {
    font: 'sansBold',
    size: 9,
    colour: wine,
    width: 140,
  })
  for (const v of [0, Math.ceil(top / 2), top]) {
    const h = y + 75 - (56 * v) / top
    s.line(64, h, 539, h, fog)
    s.text(String(v), 56, h + 3, { align: 'right', size: 8, colour: slate, width: 22 })
  }
  counts.forEach((n, i) => {
    const h = (56 * n) / top,
      left = 64 + i * w
    if (n) s.box(left + 2, y + 75 - h, w - 4, h, i === slot(score) ? wine : tint(navy, 0.53))
    s.text(String(n), left + w / 2, y + 71 - h, { align: 'center', size: 8, font: 'sansBold', colour: navy })
    s.text(numberText(low + step * i), left, y + 88, { size: 8.5, align: 'center', colour: slate, width: 32 })
  })
  s.text(numberText(high), 539, y + 88, { size: 8.5, align: 'center', colour: slate, width: 34 })
  s.text('Marks', 300, y + 101, { size: 9, align: 'center', colour: slate, font: 'sansBold' })
}
export function slope(s: Sheet, rows: { label: string; value: number }[], y: number) {
  for (const v of [0, 25, 50, 75, 100]) {
    const h = y + 103 - 0.9 * v
    s.text(String(v), 56, h + 3, { align: 'right', size: 8, colour: slate })
    s.line(66, h, 553, h, fog, 0.55)
  }
  const stride = 430 / Math.max(1, rows.length - 1)
  rows.forEach((r, i) => {
    const x = 95 + i * stride,
      top = y + 103 - 0.9 * r.value
    if (i) s.line(x - stride, y + 103 - 0.9 * rows[i - 1].value, x, top, navy, 2)
    s.circle(x, top, 4, wine)
    if (i % Math.ceil(rows.length / 7) === 0 || i === rows.length - 1) {
      s.text(numberText(Number(r.value.toFixed(1))), x, top - 7, {
        size: 9,
        font: 'sansBold',
        colour: navy,
        align: 'center',
      })
      s.text(r.label, x, y + 119, { size: 9.4, align: 'center', colour: slate, width: 57 })
    }
  })
}
