import { numberText, total } from '../core/scoring'
import type { Project, Result } from '../core/types'
import { houseSettings, standings } from '../houses/standings'
export type Projection = { summary: boolean; houses: boolean; awards: boolean; names: boolean; paper: string }
export const privateStart: Projection = {
  summary: true,
  houses: false,
  awards: true,
  names: false,
  paper: '',
}
export type Slide = {
  type: 'start' | 'paper' | 'house' | 'award' | 'candidate' | 'end'
  caption: string
  title: string
  detail: string
  small?: string
}
export type Show = { slides: Slide[]; warnings: string[]; count: number; named: number }
/** Make a new, tiny view of the approved data. The presentation renderer
 * never receives scripts, email addresses, IDs, answer keys or rank records. */
export function buildShow(project: Project, results: Result[], selection: Projection): Show {
  const { preset } = project
  const scores = results.filter(
    (r) =>
      (!selection.paper || r.paper.id === selection.paper) &&
      (r.script.status === 'reviewed' || r.script.status === 'ready')
  )
  const slides: Slide[] = []
  const warnings: string[] = []
  const title = [preset.name, preset.season].filter(Boolean).join(' ')
  const size = (n: number) => n + (n === 1 ? ' entry' : ' entries')
  if (!project.confirmed || !scores.length) return { slides, warnings, count: scores.length, named: 0 }
  slides.push({ type: 'start', caption: preset.organisation, title, detail: 'Results and awards' })
  if (selection.summary) {
    for (const p of preset.papers) {
      const rows = scores.filter((v) => v.paper.id === p.id)
      if (!rows.length) continue
      const mean = total(rows.map((r) => r.score)) / rows.length
      // Suppress a tiny group's mean. Top and bottom scores are never projected.
      slides.push({
        type: 'paper',
        caption: p.title,
        title: size(rows.length),
        detail:
          rows.length >= 5
            ? 'Mean score ' + numberText(Number(mean.toFixed(2)))
            : 'Thank you for taking part.',
      })
    }
  }
  if (selection.houses) {
    const { rows, missing, skipped } = standings(
      scores,
      houseSettings(preset, project.houseSettings),
      selection.paper
    )
    if (!rows.length) warnings.push('There are no configured standings for this selection.')
    if (missing.length + skipped)
      warnings.push(size(missing.length + skipped) + ' outside these standings. Check the house settings.')
    for (const row of rows.toReversed()) {
      slides.push({
        type: 'house',
        caption: 'House standings',
        title: row.house,
        detail: 'Rank ' + row.rank + '  ·  ' + numberText(row.points) + ' points',
        small: size(row.entries),
      })
    }
  }
  let named = 0
  if (selection.awards) {
    const byAward = new Map<string, Result[]>()
    for (const row of scores) {
      if (!row.certificate) continue
      const rows = byAward.get(row.certificate.id) ?? []
      rows.push(row)
      byAward.set(row.certificate.id, rows)
    }
    if (!byAward.size) warnings.push('There are no awarded certificates for this selection.')
    for (const rule of preset.awards.toReversed()) {
      const recipients = byAward.get(rule.id)
      if (!recipients?.length) continue
      slides.push({
        type: 'award',
        caption: 'Award',
        title: rule.label,
        detail: recipients.length + (recipients.length === 1 ? ' recipient' : ' recipients'),
      })
      if (selection.names)
        for (const r of recipients) {
          const f = r.paper.fields.find((f) => f.role === 'name')
          const name = (f ? r.script.fields[f.id]?.trim() : '') || r.script.registerName?.trim()
          if (!name || name !== r.student || name.includes('@')) continue
          slides.push({ type: 'candidate', caption: rule.label, title: name, detail: r.paper.title })
          named++
        }
    }
    if (selection.names) {
      const missing = scores.filter((r) => r.certificate).length - named
      if (missing) warnings.push(size(missing) + ' omitted from named slides. Check the recorded names.')
    }
  }
  slides.push({
    type: 'end',
    caption: title,
    title: 'Congratulations',
    detail: 'Thank you to everyone who took part.',
  })
  return { slides, warnings, count: scores.length, named }
}
