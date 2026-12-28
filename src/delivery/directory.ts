import type { Project, Result } from '../core/types'
import { mailFor, sampleAddress, validMailbox } from '../core/mail'
import { blocks } from './preferences'
import { mismatch } from './provenance'

const normal = (v: string) => v.normalize().trim().replace(/\s+/g, ' ').toLowerCase()
export type ContactState = 'usable' | 'missing' | 'invalid' | 'shared' | 'conflict' | 'fictional'
export const contactLabels: Record<ContactState, string> = {
  usable: 'Address checked',
  missing: 'Missing address',
  invalid: 'Invalid address',
  shared: 'Repeated address',
  conflict: 'Check identity',
  fictional: 'Fictional address',
}
export type Contact = {
  row: Result
  state: ContactState
  detail: string
  draftTo: string
  excluded: boolean
  stale: boolean
}
export type Directory = Map<string, Contact>

// Check the scored list against every source address. Unscored, excluded and
// off-screen people still reserve an address, even with different field IDs.
export function directory(
  p: Project,
  recipients: Result[],
  generated?: ReadonlyMap<string, string>
): Directory {
  const held = blocks(p.communications?.exclusions || [])
  const sources = new Map(p.scripts.map((s) => [s.id, s]))
  const papers = new Map(p.preset.papers.map((paper) => [paper.id, paper]))
  const codes = new Set(recipients.map(({ script }) => script.studentCode).filter(Boolean))
  const people = new Map<string, Project['roster'][number]>()
  const retired = new Set(p.retiredCodes?.filter((code) => codes.has(code)))
  const fields = new Map(
    p.preset.papers.map((paper) => [paper.id, paper.fields.find((f) => f.role === 'email')?.id])
  )
  const names = new Map(
    p.preset.papers.map((paper) => [paper.id, paper.fields.find((f) => f.role === 'name')?.id])
  )
  // The same email on a register and its matching script counts as one owner.
  // Two scored scripts sharing it are always held for separate review.
  const owners = new Map<string, string | null>()
  const scored = new Map<string, string | null>()
  const account = (paperId: string, code: string, scriptId: string) =>
    code ? 'c/' + paperId + '/' + code : 's/' + scriptId
  function reserve(dst: Map<string, string | null>, value: string | undefined, owner: string) {
    if (!value?.trim()) return
    const key = normal(value)
    if (dst === owners && !scored.has(key)) return
    const existing = dst.get(key)
    dst.set(key, existing === undefined || existing === owner ? owner : null)
  }
  function reserveOwner(s: Project['scripts'][number] | Project['roster'][number]) {
    const owner =
      'studentCode' in s ? account(s.paperId, s.studentCode, s.id) : account(s.paperId, s.code, '')
    const field = fields.get(s.paperId)
    reserve(owners, s.email, owner)
    if (field) reserve(owners, s.fields[field], owner)
  }
  // A register can be much larger than the delivery list. Scan it in full,
  // retaining only the codes and mailboxes relevant to this run.
  for (const { script } of recipients) {
    reserve(scored, script.email, script.id)
    reserve(owners, script.email, account(script.paperId, script.studentCode, script.id))
  }
  p.scripts.forEach(reserveOwner)
  for (const person of p.roster) {
    reserveOwner(person)
    if (codes.has(person.code)) people.set(person.code, person)
  }

  const review: Directory = new Map()
  for (const row of recipients) {
    const script = row.script
    if (review.has(script.id)) throw new Error(mismatch)
    const source = sources.get(script.id)
    const email = script.email.trim()
    const addr = normal(email)
    const person = people.get(script.studentCode)
    const excluded = held(row)
    const field = fields.get(script.paperId)
    const nameId = names.get(script.paperId)
    const name = normal((nameId && script.fields[nameId]?.trim()) || script.registerName || '')
    const own = account(script.paperId, script.studentCode, script.id)
    const shared = !!addr && (owners.get(addr) !== own || scored.get(addr) !== script.id)
    let problem = ''
    // Generated addresses copy the script with a new mailbox. The paper,
    // answers and pupil fields must still belong to the current project.
    const stale =
      !source ||
      source.paperId !== row.paper.id ||
      script.paperId !== row.paper.id ||
      papers.get(script.paperId) !== row.paper ||
      source.fields !== script.fields ||
      source.answers !== script.answers ||
      source.registerName !== script.registerName ||
      source.studentCode !== script.studentCode ||
      source.status === 'excluded' ||
      source.status === 'pending' ||
      normal(source.email.trim() || generated?.get(script.id) || '') !== addr
    if (stale) problem = 'Results or addresses changed. Check the source before continuing.'
    else if (!name || name !== normal(row.student)) problem = 'Check the name on this script.'
    else if (retired.has(script.studentCode))
      problem = 'The register code was previously retired. Check the match.'
    else if (person && (person.paperId !== script.paperId || normal(person.name) !== name))
      problem = 'The paper or name differs from the register.'
    else if (script.studentCode && !person && (script.registerName || p.roster.length))
      problem = 'This code is missing from the register.'
    else if (
      [field && script.fields[field], person?.email, field && person?.fields[field]].some(
        (v) => v?.trim() && normal(v) !== addr
      )
    )
      problem = 'Check the address against the register and the original script.'
    const state: ContactState = !addr
      ? 'missing'
      : !validMailbox(email)
        ? 'invalid'
        : shared
          ? 'shared'
          : problem
            ? 'conflict'
            : sampleAddress(email)
              ? 'fictional'
              : 'usable'
    const detail =
      state === 'shared'
        ? 'This mailbox also belongs to another record. Check the family contact separately.'
        : problem || contactLabels[state]
    // No pre-addressed drafts for family mailboxes or unresolved links.
    const draftTo = excluded || !['usable', 'fictional'].includes(state) ? '' : email
    review.set(script.id, { row, state, detail, draftTo, excluded, stale })
  }
  return review
}

export function recipientMessage(
  p: Project,
  row: Result,
  contacts: Directory,
  subject: string,
  body: string,
  direct = false
) {
  const c = contacts.get(row.script.id)
  if (c?.stale) throw new Error(mismatch)
  if (
    !c ||
    c.row !== row ||
    c.excluded ||
    c.state === 'invalid' ||
    (direct && (p.sample || !p.confirmed || c.state !== 'usable'))
  )
    throw new Error('Check the selected recipients and excluded pupils before continuing.')
  const message = mailFor(p.preset, row, subject, body)
  if ((direct || c.draftTo) && message.to !== c.draftTo) throw new Error(mismatch)
  return { ...message, to: c.draftTo }
}
