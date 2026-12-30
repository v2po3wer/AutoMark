import { learningSchema, scansSchema } from '../learning/schema'
import { opticalSchema } from '../scan/evidence'
import { reviewStateSchema } from '../review/decisions'
import { scanMatchSchema, importLedgerSchema, ongoing, marker } from '../imports/ledger'
import { sheetDesignSchema } from '../sheets/design'
import { awardPolicySchema, unresolvedAwards } from '../awards/policy'
import { progressionSchema, roundLinkSchema } from '../rounds/model'
import { scenariosSchema } from '../scenarios/model'
import { verificationSchema } from '../verification/model'
import { communicationsSchema } from '../delivery/preferences'
import { setupPlanSchema } from '../setup/plan'
import { z } from 'zod'
import { houseSettingsSchema } from '../houses/standings'
import { addressRuleSchema } from '../address/rule'
import { printableImage } from '../print/images'
import { readPortableZip, manifestMax, fileMax, jpegMax } from './portableZip'
import { zipSync, strFromU8, strToU8, type Zippable } from 'fflate'
import type { Preset, Project, Script } from './types'
import { dataUrlBytes, toBase64, validEmail } from './io'
import { designsSchema } from '../print/design'
import { countedDuplicate } from './integrity'
import { layout } from '../scan/layout'
import { divided, paperTag, singleLine } from '../scan/routing'
import { savedReadingSchema, pruneReadings } from '../handwriting/saved'
import { rankProject } from './scoring'
import { validResponse, validKey } from './response'
import { verificationAdvice } from '../verification/advice'

const id = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,90}$/)
  .refine((v) => !['__proto__', 'prototype', 'constructor'].includes(v), 'Reserved identifier')
const option = z.string().trim().min(1).max(64)
const title = z.string().trim().min(1).max(120)
const points = z
  .number()
  .gte(-10000)
  .lte(10000)
  .refine((n) => Math.abs(n * 10000 - Math.round(n * 10000)) < 1e-6, 'Use up to 4 decimal places.')
// Type-specific checks run once the owning paper is known, never sort numeric strings.
const answer = z
  .string()
  .max(10)
  .regex(/^(?:[A-J]{0,10}|-?\d{1,9}|\d{1,5}\.\d{1,4})$/)
function distinct(values: string[]) {
  return new Set(values.map((x) => x.toLowerCase().trim())).size === values.length
}
const field = z
  .object({
    id,
    label: option,
    kind: z.enum(['text', 'choice']),
    options: z.array(option).max(20),
    role: z.enum(['name', 'email', 'other']),
    required: z.boolean(),
    blockCapitals: z.boolean().optional(),
    splitName: z.boolean().optional(),
  })
  .refine(
    (f) => f.kind === 'text' || (f.role === 'other' && distinct(f.options) && f.options.length >= 2),
    'Use at least two unique choices.'
  )
const question = z.object({
  voided: z.enum(['drop', 'credit']).optional(),
  partial: z.enum(['subset', 'balanced']).optional(),
  mode: z.enum(['one', 'all', 'integer', 'written']),
  integerDigits: z.int().min(1).max(9).optional(),
  integerGrid: z.boolean().optional(),
  integerSigned: z.boolean().optional(),
  correct: answer,
  right: points,
  wrong: points,
  blank: points,
})
const customScoring = z
  .object({
    start: points,
    floor: points.nullable(),
    ceiling: points.nullable(),
    best: z.number().int().min(1).max(100).nullable(),
    scale: z.number().positive().max(1000),
    rounding: z.enum(['none', 'up', 'down', 'nearest']),
    step: z.number().min(0.0001).max(10000),
  })
  .refine(
    (s) => s.floor == null || s.ceiling == null || s.floor <= s.ceiling,
    'The minimum total cannot exceed the maximum.'
  )
const paper = z
  .object({
    sheet: sheetDesignSchema.optional(),
    scoring: customScoring.optional(),
    id,
    title,
    code: z.string().trim().min(1).max(18),
    year: z.string().max(40),
    options: z.number().int().min(2).max(10),
    questions: z.array(question).min(1).max(100),
    fields: z.array(field).max(12),
    instructions: z.string().max(400),
  })
  .refine(
    (p) => !p.scoring?.best || p.scoring.best <= p.questions.length,
    'Best N cannot be greater than the paper length.'
  )
  .refine(
    (p) => p.questions.every((q) => validKey(q, p.options)),
    'Check the answer letters, integer range or maximum written mark against the question settings.'
  )
  .refine(
    (p) => distinct(p.fields.map((f) => f.id)) && distinct(p.fields.map((f) => f.label)),
    'Give each field a different label.'
  )
  .refine(
    (p) =>
      p.fields.filter((f) => f.role === 'name').length <= 1 &&
      p.fields.filter((f) => f.role === 'email').length <= 1,
    'Only one name and email field per paper.'
  )
  .refine(
    (p) =>
      !p.fields.some(
        (f) => f.role === 'other' && ['name', 'email', 'code', 'paper'].includes(f.label.toLowerCase())
      ),
    'Name, Email, Code and Paper are reserved register headings.'
  )
const rule = z
  .object({
    policy: awardPolicySchema.optional(),
    id,
    label: title,
    by: z.enum(['rank', 'score', 'percentile']),
    min: z.number(),
    max: z.number().nullable(),
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    paperIds: z.array(id).max(100),
    details: z.string().max(600).optional(),
  })
  .refine((r) => r.max == null || r.max >= r.min, 'The upper bound must be at least the lower bound.')
  .refine(
    (r) =>
      r.by !== 'rank' ||
      (r.min >= 1 && Number.isInteger(r.min) && (r.max === null || Number.isInteger(r.max))),
    'Ranks start at one and must be whole numbers.'
  )
  .refine(
    (r) => r.by !== 'percentile' || (r.min >= 0 && r.min <= 100 && (r.max === null || r.max <= 100)),
    'Percentiles range from 0 to 100.'
  )
const index = z.number().int().min(1).max(100)
const tiebreak = z
  .object({
    kind: z.enum([
      'last',
      'highest',
      'rarest',
      'range',
      'correct',
      'errors',
      'countback',
      'order',
      'rangeMarks',
    ]),
    from: index,
    to: index,
    paperId: id.optional(),
    order: z.array(index).min(1).max(100).optional(),
  })
  .refine((t) => !['range', 'rangeMarks'].includes(t.kind) || t.from <= t.to, 'Check your tiebreak range.')
  .refine(
    (t) => t.kind !== 'order' || (!!t.order?.length && new Set(t.order).size === t.order.length),
    'Give the question priority once per number.'
  )
export const presetSchema = z
  .object({
    name: title,
    organisation: z.string().max(120),
    season: z.string().max(32),
    logo: z
      .string()
      .max(4_000_000)
      .regex(/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/=]+$/)
      .refine(printableImage, 'Invalid or oversized logo.')
      .optional(),
    papers: z.array(paper).min(1).max(100),
    awards: z.array(rule).max(200),
    rounds: z.array(rule).max(200),
    ties: z.enum(['share', 'first', 'all']),
    tieBreaks: z.array(tiebreak).max(20).optional(),
    designs: designsSchema,
  })
  .refine(
    (p) => distinct(p.papers.map((v) => v.code)) && distinct(p.papers.map((v) => v.id)),
    'Give each paper a different code.'
  )
  .superRefine((p, ctx) => {
    const routes = new Set<number>()
    for (const [index, paper] of p.papers.entries()) {
      try {
        for (const candidate of paper.fields.some(divided) ? [paper, singleLine(paper)] : [paper]) {
          const route = paperTag(candidate)
          if (routes.has(route)) throw new Error('Two paper codes are indistinguishable. Change one code.')
          routes.add(route)
        }
        layout(paper)
      } catch (error) {
        ctx.addIssue({
          code: 'custom',
          path: ['papers', index],
          message: error instanceof Error ? error.message : 'Check the printed layout.',
        })
      }
    }
  })
  .refine(
    (p) => distinct([...p.rounds, ...p.awards].map((v) => v.id)),
    'Duplicate award or invitation identifier.'
  )
  .refine(
    (p) =>
      [...p.rounds, ...p.awards].every((r) =>
        r.paperIds.every((v) => p.papers.some((item) => item.id === v))
      ),
    'A rule uses an unknown paper.'
  )
  .refine((p) => p.ties === 'share' || !!p.tieBreaks?.length, 'Add at least one tiebreak or share ranks.')
  .refine(
    (p) => !p.tieBreaks?.some((r) => r.paperId && !p.papers.some((paper) => paper.id === r.paperId)),
    'A tiebreak uses an unknown paper.'
  )

const fields = z.record(id, z.string().max(500))
const code = z.string().regex(/^(?:[1-9]\d{0,5})?$/)
const person = z.object({ paperId: id, code: code.min(1), name: title, email: z.string().max(254), fields })
const issue = z.object({
  kind: z.enum(['answer', 'field', 'registration', 'paper', 'duplicate', 'identity', 'quality']),
  message: z.string().max(1000),
  question: z.number().int().min(0).max(99).optional(),
  fieldId: id.optional(),
})
const script = z.object({
  nameLayout: z.enum(['single', 'split']).optional(),
  optical: opticalSchema.optional(),
  autoName: z.enum(['clear', 'uncertain']).optional(),
  review: reviewStateSchema.optional(),
  scanMatch: scanMatchSchema.optional(),
  manual: z.boolean().optional(),
  absent: z.boolean().optional(),
  unmarked: z.array(z.int().min(0).max(99)).max(100).optional(),
  id,
  paperId: z.union([id, z.literal('')]),
  source: z.string().max(500),
  page: z.number().int().positive(),
  answers: z.array(answer).max(100),
  fields,
  studentCode: code,
  email: z.string().max(254),
  registerName: z.string().max(120).optional(),
  issues: z.array(issue).max(500),
  status: z.enum(['pending', 'ready', 'reviewed', 'excluded']),
  rawAnswers: z.array(answer).max(100).optional(),
  rawFields: fields.optional(),
  notes: z.string().max(1000).optional(),
  batchId: id,
  ink: z
    .array(z.array(z.number().min(0).max(1)).max(10))
    .max(100)
    .optional(),
  fingerprint: z.string().max(120).optional(),
  writtenFields: z.array(id).max(12).optional(),
})
const manifest = z.object({
  format: z.literal('AutoMark'),
  version: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  kind: z.literal('project'),
  project: z.object({
    nameReadings: z
      .record(id, savedReadingSchema)
      .refine((rows) => Object.keys(rows).length <= 20000)
      .optional(),
    imports: importLedgerSchema.optional(),
    learning: learningSchema.optional(),
    bookletScans: scansSchema.optional(),
    progression: progressionSchema.optional(),
    roundLink: roundLinkSchema.optional(),
    scenarios: scenariosSchema.optional(),
    verification: verificationSchema.optional(),
    communications: communicationsSchema.optional(),
    setup: setupPlanSchema.optional(),
    issuedSheets: z.record(id, z.int().min(0).max(4294967295)).optional(),
    id,
    name: title,
    preset: presetSchema,
    scripts: z.array(script).max(20000),
    roster: z.array(person).max(999999),
    houseSettings: houseSettingsSchema.optional(),
    addressRule: addressRuleSchema.optional(),
    expectedScripts: z
      .record(id, z.number().int().min(0).max(20000))
      .refine(
        (v) => Object.keys(v).length <= 100 && Object.values(v).reduce((sum, n) => sum + n, 0) <= 20000,
        'Too many expected scripts'
      )
      .optional(),
    retiredCodes: z.array(code.min(1)).max(999999).optional(),
    importWarnings: z.array(z.string().max(1200)).max(50000).optional(),
    created: z.iso.datetime(),
    updated: z.iso.datetime(),
    confirmed: z.boolean(),
    log: z.array(z.object({ at: z.iso.datetime(), message: z.string().max(2000) })).max(50000),
    sent: z.record(id, z.string().max(100)),
    sample: z.boolean().optional(),
  }),
})
const presetFormat = z.object({
  format: z.literal('AutoMark'),
  kind: z.literal('preset'),
  version: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  preset: presetSchema,
})
function explained(err: z.ZodError) {
  const x = err.issues[0]
  return new Error('Check ' + (x.path.join(' › ') || 'the file format') + '. ' + x.message)
}
export function checkPreset(value: unknown): Preset {
  const result = presetSchema.safeParse(value)
  if (!result.success) throw explained(result.error)
  return result.data
}
function parse(bytes: Uint8Array) {
  if (bytes.byteLength > manifestMax) throw new Error('Project settings exceed 128 MB. Use smaller artwork.')
  try {
    return JSON.parse(strFromU8(bytes))
  } catch {
    throw new Error('Invalid AutoMark file. Check that you selected the right file.')
  }
}
export function packPreset(preset: Preset) {
  const raw = strToU8(
    JSON.stringify(
      {
        format: 'AutoMark',
        kind: 'preset',
        version: preset.papers.some((p) => p.fields.some(divided)) ? 5 : 2,
        preset: checkPreset(preset),
      },
      null,
      2
    )
  )
  if (raw.length > manifestMax) throw new Error('Use smaller artwork to keep your preset below 128 MB.')
  return raw
}
export function unpackPreset(bytes: Uint8Array) {
  const row = presetFormat.safeParse(parse(bytes))
  if (!row.success) throw explained(row.error)
  return row.data.preset
}
export const compact = (project: Project) => ({
  ...project,
  scripts: project.scripts.map(({ image, rawImage, ...rest }) => rest),
})
function parseManifest(raw: unknown) {
  const check = manifest.safeParse(raw)
  if (!check.success) throw explained(check.error)
  const p = check.data.project
  if (p.bookletScans || p.progression?.rounds.some((r) => r.proof)) {
    const scans = new Map(p.bookletScans?.map((b) => [b.id, b.pages.length]))
    if (scans.size !== (p.bookletScans?.length ?? 0)) throw Error('Duplicate booklets.')
    for (const round of p.progression?.rounds ?? []) {
      const members = new Set(round.entries.map((e) => e.scriptId))
      for (const [sid, b] of Object.entries(round.proof?.books ?? {})) {
        if (
          !members.has(sid) ||
          (b.scan &&
            (scans.get(b.scan) !== b.routes.length ||
              b.routes.some((a) => a.some((n) => n !== 101 && n > round.questions.length))))
        )
          throw Error('Check booklet assignments.')
        if (b.scan) scans.delete(b.scan)
      }
    }
    if (scans.size) throw Error('Unassigned booklet scans.')
  }
  const lastImport = p.imports?.[0]
  if (lastImport && ongoing(lastImport) && !p.importWarnings?.includes(marker(lastImport))) {
    p.importWarnings = [marker(lastImport), ...(p.importWarnings || [])].slice(0, 50000)
  }
  if (!distinct(p.scripts.map((v) => v.id)) || !distinct(p.roster.map((v) => v.code)))
    throw new Error('Project has duplicate identifiers.')
  const papers = new Map(p.preset.papers.map((v) => [v.id, v]))
  if (Object.keys(p.expectedScripts ?? {}).some((key) => !papers.has(key)))
    throw new Error('An expected script count refers to an unknown paper.')
  if (Object.keys(p.setup?.papers ?? {}).some((key) => !papers.has(key)))
    throw new Error('The timetable refers to an unknown paper.')
  if (p.roster.some((s) => !papers.has(s.paperId)))
    throw new Error('A register entry refers to an unknown paper.')
  for (const [pid, tag] of Object.entries(p.issuedSheets || {})) {
    const paper = papers.get(pid)
    if (!paper || paperTag(paper) !== tag)
      throw new Error('An issued sheet no longer matches the saved paper layout.')
  }
  for (const s of p.scripts) {
    if (
      s.manual &&
      (s.nameLayout ||
        s.ink ||
        s.optical ||
        s.fingerprint ||
        s.scanMatch ||
        s.writtenFields ||
        s.rawAnswers ||
        s.rawFields)
    )
      throw new Error('A manually entered record contains scan data.')
    if (s.absent && (!s.manual || s.status !== 'excluded' || s.answers.some(Boolean)))
      throw new Error('An absence cannot contain marks or count in results.')
    if (
      s.unmarked &&
      (!s.manual ||
        new Set(s.unmarked).size !== s.unmarked.length ||
        s.unmarked.some((i) => s.answers[i] !== '') ||
        (s.unmarked.length && s.status !== 'pending' && s.status !== 'excluded'))
    )
      throw new Error('An unmarked question cannot be scored. Reopen Mark entry.')
    if (s.review?.hold && s.status !== 'excluded') s.status = 'pending'
    const paper = papers.get(s.paperId)
    if (s.status === 'excluded') continue
    if (s.status === 'pending' && !s.paperId) continue
    if (!paper || paper.questions.length !== s.answers.length)
      throw new Error('Answer count does not match the paper on ' + s.source + ', page ' + s.page + '.')
    if (s.answers.some((a, i) => !validResponse(paper.questions[i], a, paper.options)))
      throw new Error('A response contains an invalid letter, integer or written mark.')
    const incomplete = paper.fields.find(
      (f) =>
        (f.required && !s.fields[f.id]?.trim()) ||
        (f.kind === 'choice' && s.fields[f.id] && !f.options.includes(s.fields[f.id]))
    )
    if (
      s.status !== 'pending' &&
      (incomplete || (s.email && !validEmail(s.email)) || (s.status === 'ready' && s.issues.length))
    ) {
      s.status = 'pending'
      s.issues.push({
        kind: 'identity',
        fieldId: incomplete?.id,
        message: 'Check the imported pupil details or unresolved flags before confirming.',
      })
    }
  }
  if (
    p.importWarnings?.length ||
    countedDuplicate(p.scripts) ||
    p.scripts.some((s) => s.status === 'pending')
  )
    p.confirmed = false
  if (p.confirmed) {
    const project: Project = { ...p, scripts: p.scripts.map((s) => ({ ...s, image: '' })) }
    if (
      verificationAdvice(project).block ||
      ([...p.preset.awards, ...p.preset.rounds].some((r) => r.policy?.boundary === 'review') &&
        unresolvedAwards(p.preset, rankProject(project)) > 0)
    )
      p.confirmed = false
  }
  return p
}
/** Validate the compact part of a saved project without requiring a ZIP or duplicating scans. */
export function checkCompactProject(project: unknown) {
  return parseManifest({ format: 'AutoMark', version: 2, kind: 'project', project })
}
export function packProject(project: Project) {
  project = pruneReadings(project)
  const payload = {
    format: 'AutoMark',
    version:
      project.nameReadings || project.preset.papers.some((p) => p.fields.some(divided))
        ? 5
        : project.learning || project.bookletScans || project.progression?.rounds.some((r) => r.proof)
          ? 4
          : 2,
    kind: 'project',
    project: checkCompactProject(compact(project)),
  }
  const books = payload.project.bookletScans
  const json = strToU8(
    JSON.stringify({
      ...payload,
      project: { ...payload.project, bookletScans: books?.map((b) => ({ id: b.id, count: b.pages.length })) },
    })
  )
  if (json.length > manifestMax) throw new Error('Use smaller artwork to keep your settings below 128 MB.')
  const entries: Zippable = { 'manifest.json': [json, { level: 5 }] }
  let size = json.length
  for (const book of books ?? [])
    book.pages.forEach((page, i) => {
      const img = dataUrlBytes(page)
      if (img.at(-2) !== 255 || img.at(-1) !== 217) throw Error('Invalid booklet page.')
      size += img.length
      if (size > fileMax) throw Error('This portable project exceeds the 768 MB limit.')
      entries['proofs/' + book.id + '_' + i + '.jpg'] = [img, { level: 0 }]
    })
  for (const script of project.scripts) {
    if (script.manual) {
      if (script.image) throw new Error('Manual entries cannot silently discard a scan.')
      continue
    }
    const img = dataUrlBytes(script.image)
    if (img.length > jpegMax || img[0] !== 255 || img[1] !== 216 || img.at(-2) !== 255 || img.at(-1) !== 217)
      throw new Error('Missing or invalid scan for ' + script.source + ' on page ' + script.page + '.')
    size += img.length
    if (size > fileMax) throw new Error('This portable project exceeds the 768 MB limit.')
    entries['scans/' + script.id + '.jpg'] = [img, { level: 0 }]
  }
  const bytes = zipSync(entries)
  if (bytes.length > fileMax) throw new Error('This portable project exceeds the 768 MB limit.')
  return bytes
}
export function unpackProject(bytes: Uint8Array): Project {
  const files = readPortableZip(bytes)
  const raw = parse(files['manifest.json'])
  let pages = 0
  if (
    raw &&
    typeof raw === 'object' &&
    'project' in raw &&
    raw.project &&
    typeof raw.project === 'object' &&
    'bookletScans' in raw.project
  ) {
    const specs = z
      .array(z.object({ id, count: z.number().int().min(1).max(200) }))
      .max(20000)
      .parse(raw.project.bookletScans)
    if (!distinct(specs.map((s) => s.id))) throw Error('Duplicate booklet.')
    raw.project.bookletScans = specs.map((b) => ({
      id: b.id,
      pages: Array.from({ length: b.count }, (_, i) => {
        const data = files['proofs/' + b.id + '_' + i + '.jpg']
        if (!data || data.at(-2) !== 255 || data.at(-1) !== 217)
          throw Error('Missing or damaged booklet page.')
        pages++
        return 'data:image/jpeg;base64,' + toBase64(data)
      }),
    }))
  }
  const p = parseManifest(raw)
  const scripts: Script[] = p.scripts.map((s) => {
    const scan = files['scans/' + s.id + '.jpg']
    if (s.manual) {
      if (scan) throw new Error('A manual entry has an unexpected scan attached.')
      return { ...s, image: '' }
    }
    if (
      !scan ||
      scan[0] !== 255 ||
      scan[1] !== 216 ||
      scan[scan.length - 2] !== 255 ||
      scan[scan.length - 1] !== 217
    )
      throw new Error('The saved scan on page ' + s.page + ' is missing or damaged.')
    return { ...s, image: 'data:image/jpeg;base64,' + toBase64(scan) }
  })
  if (Object.keys(files).length !== 1 + pages + scripts.filter((s) => !s.manual).length)
    throw new Error('The project contains unassigned scan files.')
  return { ...p, scripts }
}
