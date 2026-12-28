import { z } from 'zod'
import type { Preset, Project } from '../core/types'

const code = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,90}$/)
  .refine((id) => !['__proto__', 'constructor', 'prototype'].includes(id))
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time in hours and minutes.')
const sitting = z.object({
  registration: z.enum(['open', 'register', 'mixed']),
  time: clock.optional(),
  duration: z.number().int().min(1).max(1440).optional(),
})

/** Local wall times for the first sitting. Invitations have their own, separate dates.
 * Keep this on the project so reusing a previous competition drops the old timetable.
 */
export const setupPlanSchema = z.object({
  date: z.iso
    .date()
    .refine((value) => !value.startsWith('0'), 'Use a four-digit year from 1000.')
    .optional(),
  time: clock.optional(),
  venue: z.string().trim().max(120).optional(),
  // Validate the input keys first. The record reader otherwise drops __proto__.
  papers: z.preprocess(
    (value, ctx) => {
      if (value && typeof value === 'object') {
        if (Object.hasOwn(value, '__proto__'))
          ctx.addIssue({ code: 'custom', message: 'Reserved paper identifier.' })
        if (Object.keys(value).length > 100) ctx.addIssue({ code: 'custom', message: 'At most 100 papers.' })
      }
      return value
    },
    z.record(code, sitting)
  ),
})

export type SetupPlan = z.infer<typeof setupPlanSchema>
export type Sitting = z.infer<typeof sitting>

export const registrationLabel = {
  open: 'Blank sheets',
  register: 'Personalised sheets',
  mixed: 'Both types',
}

export function activeSetup(preset: Pick<Preset, 'papers'>, setup?: SetupPlan): SetupPlan | undefined {
  if (!setup) return
  const ids = new Set(preset.papers.map((paper) => paper.id))
  if (Object.keys(setup.papers).every((id) => ids.has(id))) return setup
  return { ...setup, papers: Object.fromEntries(Object.entries(setup.papers).filter(([id]) => ids.has(id))) }
}

export function eventWhen(plan?: SetupPlan) {
  if (!plan) return ''
  const date =
    plan.date && /^\d{4}-\d\d-\d\d$/.test(plan.date) ? new Date(plan.date + 'T00:00:00Z') : undefined
  const day =
    date && Number.isFinite(date.getTime())
      ? date.toLocaleDateString('en-GB', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        })
      : ''
  return [day, plan.time].filter(Boolean).join(' · ')
}

export function endTime(start?: string, minutes?: number) {
  if (!start || !minutes) return ''
  const [hr, min] = start.split(':').map(Number)
  const end = hr * 60 + min + minutes
  return (
    String(Math.floor(end / 60) % 24).padStart(2, '0') +
    ':' +
    String(end % 60).padStart(2, '0') +
    (end >= 1440 ? ' (+1 day)' : '')
  )
}

export function sittingFor(project: Pick<Project, 'setup' | 'roster'>, paperId: string): Sitting {
  if (project.setup && Object.hasOwn(project.setup.papers, paperId)) return project.setup.papers[paperId]
  return { registration: project.roster.some((r) => r.paperId === paperId) ? 'register' : 'open' }
}
