import { z } from 'zod'
import { csv } from '../core/io'
import type { Project, Result } from '../core/types'

// Exclusions stay in the project when a script is withdrawn and reimported.
// A register code also protects a replacement script for the same pupil.
const id = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,90}$/)
  .refine((v) => !['__proto__', 'prototype', 'constructor'].includes(v))
const exclusion = z
  .object({
    script: id,
    code: z
      .string()
      .regex(/^[1-9][0-9]{0,5}$/)
      .optional(),
  })
  .strict()
const record = z
  .object({
    at: z.iso.datetime(),
    kind: z.enum(['print', 'files', 'drafts']),
    count: z.number().int().min(1).max(20000),
    documents: z.number().int().positive().max(5_000_000),
    bytes: z.number().int().positive().max(4_294_967_295),
    ids: z.array(id).min(1).max(20000).optional(),
  })
  .strict()
  .refine(
    (r) => !r.ids || (r.ids.length === r.count && new Set(r.ids).size === r.count),
    'Check the script references in the preparation log.'
  )

// No account details, sender, server, generated address, recipient address or
// attachments are written here. Subject and body are the unmerged templates.
export const communicationsSchema = z
  .object({
    exclusions: z
      .array(exclusion)
      .max(50000)
      .refine((xs) => new Set(xs.map((x) => x.script)).size === xs.length),
    template: z
      .object({ subject: z.string().max(400), body: z.string().max(5000) })
      .strict()
      .optional(),
    jobs: z
      .array(record)
      .max(250)
      .refine((xs) => xs.reduce((n, x) => n + (x.ids?.length || 0), 0) <= 50000),
  })
  .strict()
export type Communications = z.infer<typeof communicationsSchema>
export type Exclusion = Communications['exclusions'][number]
export type Job = Communications['jobs'][number]
export const emptyCommunications: Communications = { exclusions: [], jobs: [] }

export function blocks(exclusions: Exclusion[]) {
  const ids = new Set(exclusions.map((x) => x.script))
  const codes = new Set(exclusions.map((x) => x.code).filter(Boolean))
  return (r: Result) => ids.has(r.script.id) || (!!r.script.studentCode && codes.has(r.script.studentCode))
}

export function excludeFromMail(state: Communications, rows: readonly Result[]): Communications {
  const existing = blocks(state.exclusions)
  const add: Exclusion[] = []
  const ids = new Set<string>()
  for (const row of rows) {
    if (existing(row) || ids.has(row.script.id)) continue
    const item: Exclusion = { script: row.script.id }
    if (row.script.studentCode) item.code = row.script.studentCode
    add.push(item)
    ids.add(item.script)
  }
  return communicationsSchema.parse({ ...state, exclusions: [...state.exclusions, ...add] })
}

export function includeInMail(state: Communications, scriptId: string): Communications {
  return { ...state, exclusions: state.exclusions.filter((r) => r.script !== scriptId) }
}

// Retain the latest 250 batch summaries and the most recent complete lists of
// packets that fit within the record budget. Never keep a partial list.
export function recordJob(state: Communications, job: Job): Communications {
  let budget = 50000
  const jobs = [job, ...state.jobs].slice(0, 250).map((entry) => {
    if (!entry.ids) return entry
    if (entry.ids.length > budget) {
      budget = 0
      const { ids, ...summary } = entry
      return summary
    }
    budget -= entry.ids.length
    return entry
  })
  return communicationsSchema.parse({ ...state, jobs })
}
export const jobTitle: Record<Job['kind'], string> = {
  print: 'Combined PDF',
  files: 'Individual PDFs',
  drafts: 'Email drafts',
}

export function recordCSV(project: Pick<Project, 'communications' | 'sent'>) {
  return csv([
    ['Record', 'Time (UTC)', 'Stage', 'Pupil count', 'Documents', 'File bytes', 'Script reference', 'Status'],
    ...(project.communications?.jobs ?? []).flatMap((job, i) =>
      (job.ids || ['']).map((id) => [
        'Batch ' + (i + 1),
        job.at,
        jobTitle[job.kind],
        job.count,
        job.documents,
        job.bytes,
        id,
        id ? 'Prepared only' : 'Prepared only (summary retained)',
      ])
    ),
    ...Object.entries(project.sent)
      .filter(([, when]) => !!when)
      .map(([id, when]) => ['Latest server acceptance', when, 'Email', 1, '', '', id, 'Accepted by server']),
  ])
}
