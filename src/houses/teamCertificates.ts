import type { Preset } from '../core/types'
import { numberText } from '../core/scoring'
import { PrintJob } from '../print/page'
import { honoursSchema, type Honours, type Standing } from './standings'

const navy = '#122D40',
  teal = '#13695F',
  gold = '#99661D'
const medal = (rank: number) => (rank === 1 ? gold : rank === 2 ? '#627F93' : rank === 3 ? '#95542D' : teal)

/** This certificate is awarded to a group as a whole. It contains neither
 * individual recipients nor a breakdown of their marks. */
export async function teamCertificates(
  preset: Preset,
  standings: Standing[],
  selection: Honours,
  scope: string,
  confirmed: boolean
) {
  const honours = honoursSchema.parse(selection)
  const winners = standings.filter((r) => r.rank <= honours.places)
  if (!winners.length) throw new Error('No groups qualified for these certificates.')
  if (winners.length > 200)
    throw new Error('More than 200 teams qualify. Check the group field and number of places.')
  const job = await PrintJob.create(preset)
  for (const row of winners) {
    if (row.house.length > 100)
      throw new Error('One of the team labels exceeds 100 characters. Check the group field before printing.')
    const p = job.page(true),
      cx = p.w / 2,
      width = p.w - 184
    const accent = medal(row.rank)
    const tied = winners.some((other) => other !== row && other.rank === row.rank)
    const place =
      (tied ? 'Joint ' : '') +
      (row.rank === 1
        ? 'first place'
        : row.rank === 2
          ? 'second place'
          : row.rank === 3
            ? 'third place'
            : 'rank ' + row.rank)
    const title = place[0].toUpperCase() + place.slice(1)
    p.box(25, 25, p.w - 50, p.h - 50, navy)
    p.box(30, 30, p.w - 60, p.h - 60, '#FFFFFF')
    p.box(42, 42, p.w - 84, 78, navy)
    p.box(42, 120, p.w - 84, 3, accent)
    if (job.logo) {
      p.box(58, 50, 61, 61, '#FFFFFF')
      p.crest(63, 55, 51)
    }
    p.text(preset.organisation || 'Team achievements', cx, 71, {
      align: 'center',
      font: 'sansBold',
      size: 12,
      width: p.w - 275,
      colour: '#BDE1DB',
    })
    p.text([preset.name, preset.season].filter(Boolean).join(' '), cx, 100, {
      align: 'center',
      font: 'serifBold',
      size: 23,
      width: p.w - 275,
      colour: '#FFFFFF',
    })
    p.text(honours.title, cx, 177, { align: 'center', font: 'serifBold', size: 34, width, colour: navy })
    p.text('Presented to', cx, 214, { align: 'center', font: 'italic', size: 18, width, colour: teal })
    // Preserve word boundaries for long school names while keeping both
    // lines the same size and clear of the presentation text and rule.
    const words = row.house.split(/\s+/)
    if (words.length > 1 && job.width(row.house, 'serifBold', 23) > width) {
      const lengths = words.map((w) => job.width(w, 'serifBold', 1))
      const gap = job.width(' ', 'serifBold', 1)
      let cut = 1,
        widest = Infinity,
        used = 0
      const total = lengths.reduce((a, b) => a + b, 0) + gap * (words.length - 1)
      for (let i = 1; i < words.length; i++) {
        used += lengths[i - 1] + (i === 1 ? 0 : gap)
        const pair = Math.max(used, total - used - gap)
        if (pair < widest) {
          widest = pair
          cut = i
        }
      }
      const size = Math.min(31, width / widest)
      p.text(words.slice(0, cut).join(' '), cx, 263, {
        font: 'serifBold',
        size,
        width,
        align: 'center',
        colour: navy,
      })
      p.text(words.slice(cut).join(' '), cx, 299, {
        font: 'serifBold',
        size,
        width,
        align: 'center',
        colour: navy,
      })
    } else p.personName(row.house, cx, 291, { font: 'serifBold', size: 46, width, align: 'center' })
    p.line(149, 320, p.w - 149, 320, accent, 1.4)
    p.text(title, cx, 366, { font: 'sansBold', align: 'center', size: 22, width, colour: accent })
    p.text(
      numberText(row.points) + ' ' + (Math.abs(row.points) === 1 ? 'point' : 'points') + '   ·   ' + scope,
      cx,
      397,
      { align: 'center', font: 'sans', size: 16, width, colour: navy }
    )
    p.line(88, 489, 300, 489, navy)
    p.line(p.w - 300, 489, p.w - 88, 489, navy)
    p.text('Signed', 194, 508, { align: 'center', font: 'sans', size: 11, colour: navy })
    p.text('Date', p.w - 194, 508, { align: 'center', font: 'sans', size: 11, colour: navy })
    p.circle(cx, 478, 44, accent)
    p.circle(cx, 478, 39, '#FFFFFF')
    p.circle(cx, 478, 36, accent)
    p.text(String(row.rank), cx, 489, {
      align: 'center',
      font: 'serifBold',
      size: 32,
      width: 60,
      colour: '#FFFFFF',
    })
    if (!confirmed) {
      p.box(42, p.h - 66, p.w - 84, 24, '#FAE6CE')
      p.text('PROVISIONAL   ·   Check results before distribution', cx, p.h - 50, {
        align: 'center',
        font: 'sansBold',
        size: 11,
        width,
        colour: '#76400C',
      })
    }
  }
  return job.finish()
}
