import { z } from 'zod'
import { validEmail } from '../core/io'
import type { Paper, Project, Result } from '../core/types'

export const defaultPattern = '{initial}{surname}_{form}{yy}'
const token = /\{(initial|first|surname|form|group|year|yy|code)\}/g
const identifier = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,90}$/)
  .refine((s) => !['__proto__', 'constructor', 'prototype'].includes(s))
const field = z.union([z.literal(''), identifier])
const year = /^(?:\d{2}|[12]\d{3})$/
const domainPart = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i

function validDomain(domain: string) {
  return (
    domain.length <= 253 &&
    domain.includes('.') &&
    domain.split('.').every((s) => domainPart.test(s)) &&
    /\.[a-z]{2,}$/i.test(domain)
  )
}

export function patternProblem(pattern: string) {
  if (!/\{(?:initial|first|surname|code)\}/.test(pattern))
    return 'Include a name tag or {code} to identify each pupil.'
  const sample = pattern.replace(token, 'x')
  if (!/^[a-z0-9_.+-]+$/i.test(sample))
    return 'Use the tags below, letters, digits or . _ + - before the @ sign.'
  if (sample.startsWith('.') || sample.endsWith('.') || sample.includes('..') || sample.length > 64)
    return 'Use at most 64 characters. A dot must separate two parts.'
  return ''
}

export const addressRuleSchema = z.object({
  pattern: z
    .string()
    .max(180)
    .refine((s) => !patternProblem(s)),
  domain: z.string().refine(validDomain),
  surnameFirst: z.boolean(),
  keepHyphens: z.boolean(),
  papers: z
    .array(
      z.object({
        id: identifier,
        formField: field,
        yearField: field,
        joined: z.union([z.literal(''), z.string().regex(year)]),
      })
    )
    .max(100)
    .refine((xs) => new Set(xs.map((x) => x.id)).size === xs.length),
})
export type AddressRule = z.infer<typeof addressRuleSchema>
export type Mapping = AddressRule['papers'][number]
export type Correction = { form?: string; joined?: string; address?: string }
export type Corrections = Map<string, Correction>
export type Proposal = {
  row: Result
  form: string
  joined: string
  address: string
  issue: string
  checkName: boolean
}

export function ruleFor(papers: Paper[], saved?: AddressRule): AddressRule {
  return {
    pattern: saved?.pattern ?? defaultPattern,
    domain: saved?.domain ?? '',
    surnameFirst: saved?.surnameFirst ?? false,
    keepHyphens: saved?.keepHyphens ?? false,
    papers: papers.map((paper) => {
      const current = saved?.papers.find((x) => x.id === paper.id)
      const options = paper.fields.filter((f) => f.role === 'other')
      function mapField(previous: string | undefined, match: RegExp) {
        if (previous !== undefined) return options.some((f) => f.id === previous) ? previous : ''
        const matching = options.filter((f) => match.test(f.label.trim()))
        return matching.length === 1 ? matching[0].id : ''
      }
      return {
        id: paper.id,
        formField: mapField(current?.formField, /^(form( letter| group)?|tutor group|class)$/i),
        yearField: mapField(current?.yearField, /^(year joined|entry year|year of entry|start year)$/i),
        joined: current?.joined ?? '',
      }
    }),
  }
}

// Never silently drop non-Latin letters, digits or uncertain handwriting marks.
function latin(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}
function parts(name: string, rule: AddressRule) {
  const clean = latin(name).replace(/[’']/g, '').replace(/[‐‑]/g, '-')
  const [left, right, excess] = clean.split(',').map((s) => s.trim())
  const flipped = right !== undefined || rule.surnameFirst
  const words = clean.split(/\s+/)
  if (excess !== undefined || (words.length < 2 && right === undefined)) return
  const first = right !== undefined ? right.split(/\s+/)[0] : flipped ? words[1] : words[0]
  const last = right !== undefined ? left : flipped ? words[0] : words.at(-1)!
  if (![left, right ?? 'x'].every((s) => /^[a-z]+(?:[-\s]+[a-z]+)*$/.test(s))) return
  const normal = (s: string) => s.replace(rule.keepHyphens ? /\s/g : /[-\s]/g, '')
  return { first: normal(first), surname: normal(last), checkName: words.length > 2 || right !== undefined }
}

function validMailbox(value: string, domain: string) {
  const [local, host] = value.split('@')
  return (
    validEmail(value) &&
    local.length <= 64 &&
    !local.startsWith('.') &&
    !local.endsWith('.') &&
    host.toLowerCase() === domain.toLowerCase()
  )
}

function propose(row: Result, rule: AddressRule, source?: Mapping, edit?: Correction): Proposal {
  const { script, paper } = row
  const value = (id?: string) => (id ? (script.fields[id] ?? '').trim() : '')
  const form = edit?.form ?? value(source?.formField)
  const joined = edit?.joined ?? (source?.yearField ? value(source.yearField) : source?.joined || '')
  const preview = { row, form, joined, address: '', issue: '', checkName: false }
  if (value(paper.fields.find((f) => f.role === 'email')?.id)) {
    return { ...preview, issue: 'Check the existing email field in Review.' }
  }
  if (edit?.address !== undefined) {
    const address = edit.address.trim()
    const issue = !address
      ? 'Left blank'
      : validMailbox(address, rule.domain)
        ? ''
        : 'Enter a valid address at ' + rule.domain + '.'
    return { ...preview, address, issue }
  }
  // Result.student can be a placeholder when no name was captured.
  const name = value(paper.fields.find((f) => f.role === 'name')?.id) || script.registerName?.trim() || ''
  const names = parts(name, rule)
  const group = latin(form.trim()).replace(/\s+/g, '')
  const code = script.studentCode.trim().toLowerCase()
  const entered = joined.trim()
  const needsName = /\{(initial|first|surname)\}/.test(rule.pattern)
  const tags: Record<string, string> = {
    first: names?.first || '',
    surname: names?.surname || '',
    initial: names?.first[0] || '',
    group: /^[a-z0-9-]+$/.test(group) ? group : '',
    form: /^\d*([a-z])$/.exec(group)?.[1] || '',
    yy: year.test(entered) ? entered.slice(-2) : '',
    year: year.test(entered) && entered.length === 4 ? entered : '',
    code: /^[a-z0-9_-]+$/.test(code) ? code : '',
  }
  const missing = new Set<string>()
  const local = rule.pattern
    .replace(token, (_, key: string) => {
      if (!tags[key]) missing.add(key)
      return tags[key]
    })
    .toLowerCase()
  if (needsName && !names) preview.issue = 'Check the full name or type the complete address.'
  else if (missing.has('form')) preview.issue = 'Enter a form such as 7A or A.'
  else if (missing.has('group')) preview.issue = 'Enter a form code.'
  else if (missing.has('year')) preview.issue = 'Enter a four-digit year.'
  else if (missing.has('yy')) preview.issue = 'Enter a two- or four-digit year.'
  else if (missing.has('code')) preview.issue = 'Check the pupil code.'
  else {
    preview.address = local + '@' + rule.domain.toLowerCase()
    if (!validMailbox(preview.address, rule.domain)) preview.issue = 'Check address length and punctuation.'
    else if (needsName && names?.checkName) {
      preview.issue = 'Check name order and surname.'
      preview.checkName = true
    }
  }
  return preview
}

// Reserve addresses across all papers, even outside the recipient selection.
export function reservedAddresses(p: Project) {
  const reserved = new Set<string>()
  const fields = new Map(
    p.preset.papers.map((paper) => [paper.id, paper.fields.find((f) => f.role === 'email')?.id])
  )
  function reserve(person: Project['scripts'][number] | Project['roster'][number]) {
    const field = fields.get(person.paperId)
    for (const address of [person.email, field && person.fields[field]]) {
      if (address?.trim()) reserved.add(address.trim().toLowerCase())
    }
  }
  p.scripts.forEach(reserve)
  p.roster.forEach(reserve)
  return reserved
}

export function addressPreview(
  results: Result[],
  reserved: Set<string>,
  rule: AddressRule,
  edits: Corrections
) {
  const mappings = new Map(rule.papers.map((x) => [x.id, x]))
  const counts = new Map<string, number>()
  const proposals = results
    .filter((r) => !r.script.email.trim())
    .map((row) => {
      const proposal = propose(row, rule, mappings.get(row.paper.id), edits.get(row.script.id))
      const key = proposal.address.toLowerCase()
      if (key) counts.set(key, (counts.get(key) || 0) + 1)
      return proposal
    })
  const usable = new Map<string, string>()
  const valid = addressRuleSchema.safeParse(rule).success
  for (const item of proposals) {
    const key = item.address.toLowerCase()
    if (!valid) item.issue = 'Check the school email rule.'
    else if (reserved.has(key)) item.issue = 'Already on a script or the register.'
    else if ((counts.get(key) || 0) > 1) item.issue = 'Repeated address. Check both pupils.'
    if (item.checkName && (!valid || reserved.has(key) || (counts.get(key) || 0) > 1)) item.checkName = false
    if (!item.issue && key) usable.set(item.row.script.id, item.address)
  }
  return { proposals, usable }
}

export type ReviewedBatch = {
  results: Result[]
  roster: Project['roster']
  rule: AddressRule
  edits: Corrections
  addresses: Map<string, string>
}

// Immutable project updates replace the relevant references on identity changes.
// A sent-log update preserves them. Nothing here changes a script or the register.
export function currentBatch(project: Project, results: Result[], batch?: ReviewedBatch) {
  if (
    batch &&
    batch.results === results &&
    batch.roster === project.roster &&
    batch.rule === project.addressRule
  )
    return batch
}

export function forDelivery(results: Result[], batch?: ReviewedBatch) {
  if (!batch || results !== batch.results) return results
  return results.map((r) => {
    const email = batch.addresses.get(r.script.id)
    return email && !r.script.email.trim() ? { ...r, script: { ...r.script, email } } : r
  })
}
