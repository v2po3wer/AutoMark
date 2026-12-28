import { z } from 'zod'
import type { Preset, Result, Rule } from '../core/types'
import { numberText } from '../core/scoring'
import { printableImage } from './images'
import { selectDesign, studioSchema } from '../studio/model'

export type Kind = 'report' | 'certificate' | 'invitation' | 'script'
export type FormKind = 'certificate' | 'invitation'
export const templateLimit = 8_000_000
const colour = z.string().regex(/^#[0-9a-f]{6}$/i)
const short = z.string().max(120)
const style = z.enum(['facets', 'classic'])
const signer = z.object({ name: short, role: short })
const scope = z.string().max(180)
export const eventSchema = z.object({
  title: short,
  date: short,
  time: short,
  venue: short,
  replyTo: short,
  replyBy: short,
  message: z.string().max(280),
  instructions: z.string().max(600),
  host: short,
})
const layerSchema = z.object({
  text: z.string().max(280),
  x: z.number().min(0).max(96),
  y: z.number().min(0).max(100),
  width: z.number().min(4).max(100),
  size: z.number().min(6).max(88),
  font: z.enum(['serif', 'serifBold', 'sans', 'sansBold', 'italic']),
  colour,
  align: z.enum(['left', 'center', 'right']),
})
export const templateSchema = z.object({
  kind: z.enum(['certificate', 'invitation']),
  scope,
  paperId: scope.optional(),
  filename: z.string().max(280),
  image: z
    .string()
    .max(templateLimit)
    .startsWith('data:image/')
    .refine(
      (v) => printableImage(v) && !/[^0-9a-z/+=]/i.test(v.slice(v.indexOf(',') + 1)),
      'Expected a PNG or JPEG background.'
    ),
  landscape: z.boolean(),
  layers: z.array(layerSchema).min(1).max(32),
})
export const designsSchema = z.object({
  studio: studioSchema.optional(),
  report: z.object({ colour, top: z.number().int().min(0).max(100), note: z.string().max(220) }),
  certificate: z.object({
    style,
    colour,
    ruleColour: z.boolean(),
    date: short,
    title: short,
    lead: short,
    line: z.string().max(220),
    signers: z.tuple([signer, signer]),
  }),
  invitation: z.object({
    style,
    colour,
    event: eventSchema,
    overrides: z.array(z.object({ scope, paperId: scope.optional(), event: eventSchema })).max(500),
  }),
  templates: z.array(templateSchema).max(500),
})
export type Designs = z.infer<typeof designsSchema>
export type EventDetails = z.infer<typeof eventSchema>
export type Template = z.infer<typeof templateSchema>
export type Layer = z.infer<typeof layerSchema>

export function defaultDesigns(): Designs {
  return {
    report: { colour: '#106653', top: 100, note: '' },
    certificate: {
      style: 'classic',
      colour: '#106653',
      ruleColour: true,
      date: '',
      title: '{{competition}} {{season}}',
      lead: 'This certificate is presented to',
      line: '',
      signers: [
        { name: '', role: 'Organiser' },
        { name: '', role: '' },
      ],
    },
    invitation: {
      style: 'classic',
      colour: '#106653',
      event: {
        title: '{{round}} {{season}}',
        date: '',
        time: '',
        venue: '',
        replyTo: '',
        replyBy: '',
        message:
          'Congratulations on your result in {{competition}}. You have earned a place in {{round}}. We hope you can join us.',
        instructions: '{{details}}',
        host: 'The {{competition}} team',
      },
      overrides: [],
    },
    templates: [],
  }
}

export function yearText(year: string): string {
  const part = year.trim()
  return /^\d+$/.test(part) ? 'Year ' + part : part
}

type Scoped = { scope: string; paperId?: string }
export function appliesTo(item: Scoped, id: string, paperId = '') {
  return item.scope === id && (item.paperId || '') === paperId
}

/** Prefer a precise match, then an award/round override, then the paper default. */
function resolveScope<T extends Scoped>(items: T[], id: string, paperId: string) {
  return (
    items.find((t) => appliesTo(t, id, paperId)) ??
    items.find((t) => appliesTo(t, id)) ??
    items.find((t) => appliesTo(t, '', paperId)) ??
    items.find((t) => appliesTo(t, ''))
  )
}

export function eventFor(d: Designs, id: string, paperId = '') {
  return resolveScope(d.invitation.overrides, id, paperId)?.event ?? d.invitation.event
}

export function findTemplate(d: Designs, kind: FormKind, id: string, paperId = '') {
  return resolveScope(
    d.templates.filter((t) => t.kind === kind),
    id,
    paperId
  )
}

export function showChart(r: Result, top: number) {
  return top > 0 && r.rank > 0 && r.rank <= Math.ceil((r.size * top) / 100)
}

/** The merge is single-pass. Text in a pupil field is never interpreted as a template. */
export function mergeValues(p: Preset, r: Result, round?: Rule): Record<string, string> {
  const event = eventFor(p.designs, round?.id ?? '', r.paper.id)
  const extra = Object.fromEntries(
    r.paper.fields
      .filter((f) => f.role === 'other')
      .map((f) => ['field.' + f.label, r.script.fields[f.id] || ''])
  )
  return {
    ...extra,
    name: r.student,
    code: r.script.studentCode,
    competition: p.name,
    season: p.season,
    organisation: p.organisation,
    paper: r.paper.code,
    title: r.paper.title,
    year: yearText(r.paper.year),
    score: numberText(r.score),
    maximum: numberText(r.maximum),
    rank: String(r.rank),
    cohort: String(r.size),
    percentile: numberText(Number(r.percentile.toFixed(2))),
    award: r.certificate?.label ?? '',
    round: round?.label ?? '',
    details: round?.details ?? '',
    date: round ? event.date : p.designs.certificate.date,
    time: event.time,
    venue: event.venue,
    replyTo: event.replyTo,
    replyBy: event.replyBy,
  }
}

export function missingTag(texts: string[], values: Record<string, string>) {
  for (const s of texts) {
    for (const m of s.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) {
      if (!Object.hasOwn(values, m[1])) return m[0]
    }
  }
  return ''
}

export function merge(s: string, values: Record<string, string>) {
  return s.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, token: string) =>
    Object.hasOwn(values, token) ? values[token] : ''
  )
}

export function getPrintWarnings(
  preset: Preset,
  kinds: readonly Kind[],
  results?: readonly Result[]
): string[] {
  const warnings: string[] = []
  if (kinds.includes('invitation')) {
    for (const round of preset.rounds) {
      const byMessage = new Map<string, string[]>()
      for (const paper of preset.papers) {
        if (round.paperIds.length && !round.paperIds.includes(paper.id)) continue
        if (
          results &&
          !results.some((row) => row.paper.id === paper.id && row.invites.some((v) => v.id === round.id))
        )
          continue
        const event = eventFor(preset.designs, round.id, paper.id)
        const template = findTemplate(preset.designs, 'invitation', round.id, paper.id)
        const active = selectDesign(preset.designs.studio, 'invitation', paper.id, round.id)
        const keys = ['date', 'time', 'venue', 'replyTo', 'replyBy'] as const
        const labels = ['date', 'time', 'venue', 'reply contact', 'reply deadline']
        const missing = keys.flatMap((key, i) => {
          if (event[key].trim()) return []
          const uses = (text: string) => text.replace(/\s/g, '').includes('{{' + key + '}}')
          if (active) {
            if (
              !active.blocks.some(
                (b) => b.type === 'text' && uses(b.text) && !(b.when?.token === key && b.when.op === 'exists')
              )
            )
              return []
          } else if (template && !template.layers.some((layer) => uses(layer.text))) return []
          return [labels[i]]
        })
        if (!missing.length) continue
        const message = missing.join(', ')
        byMessage.set(message, [...(byMessage.get(message) ?? []), paper.code])
      }
      for (const [text, codes] of byMessage) {
        const note = codes.length === preset.papers.length ? '' : ' (' + codes.join(', ') + ')'
        warnings.push(
          round.label + note + ' is missing ' + text + '. Check the invitation before sharing it.'
        )
      }
    }
  }
  return warnings
}
