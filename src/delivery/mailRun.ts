import { draft, mailFor, personalName } from '../core/mail'
import type { MailItem } from '../core/io'
import type { Project, Result } from '../core/types'
import { renderBundle, type Kind } from '../print'
import { recipientMessage, type Directory } from './directory'
import { mismatch, readPackets } from './provenance'
import { blocks } from './preferences'

export type Campaign = {
  project: Project
  contacts: Directory
  all: Result[]
  kinds: Kind[]
  subject: string
  body: string
}
export type Prepared = { row: Result; item: MailItem; pages: number; digest: string }
export const attachmentMax = 20_000_000
export const previewMax = 250_000_000

export function sizeText(bytes: number) {
  return bytes < 1000
    ? bytes + ' B'
    : bytes < 1_000_000
      ? (bytes / 1000).toFixed(1) + ' KB'
      : (bytes / 1_000_000).toFixed(2) + ' MB'
}

export function assertCurrent(snapshot: Project, now: Project) {
  if (!now.confirmed || snapshot !== now)
    throw new Error('The project changed. Check the current results and recipients, then try again.')
}

export function checkAudience(plan: Campaign, rows: Result[], direct: boolean) {
  const seen = new Set<string>()
  const address = new Set<string>()
  const hold = blocks(plan.project.communications?.exclusions || [])
  if (!plan.project.confirmed || !rows.length) throw new Error('Confirm results and choose recipients first.')
  for (const row of rows) {
    if (hold(row) || seen.has(row.script.id))
      throw new Error('Check for excluded or repeated pupils before preparing messages.')
    seen.add(row.script.id)
    const { to } = recipientMessage(plan.project, row, plan.contacts, plan.subject, plan.body, direct)
    if (direct && (!to || address.has(to.toLowerCase())))
      throw new Error('Check repeated addresses before sending.')
    address.add(to.toLowerCase())
  }
}

export async function singlePacket(plan: Campaign, row: Result) {
  const pdf = await renderBundle(plan.project.preset, [row], plan.all, plan.kinds)
  const { pages } = await readPackets(pdf, [row.script.id])
  return { pdf, pages }
}

export async function prepareDraft(plan: Campaign, row: Result, from: string) {
  if (!plan.project.confirmed) throw new Error('Confirm results before preparing drafts.')
  const message = recipientMessage(plan.project, row, plan.contacts, plan.subject, plan.body)
  const { pdf } = await singlePacket(plan, row)
  return draft(from, { ...message, pdf })
}

async function fingerprint(pdf: Uint8Array) {
  const bytes = await crypto.subtle.digest('SHA-256', new Uint8Array(pdf))
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function prepareDirect(
  plan: Campaign,
  rows: Result[],
  progress: (n: number) => void,
  read: () => Project
) {
  assertCurrent(plan.project, read())
  checkAudience(plan, rows, true)
  const prepared: Prepared[] = []
  let total = 0
  for (const [i, row] of rows.entries()) {
    progress(i + 1)
    assertCurrent(plan.project, read())
    const message = recipientMessage(plan.project, row, plan.contacts, plan.subject, plan.body, true)
    const { pdf, pages } = await singlePacket(plan, row)
    if (pdf.byteLength > attachmentMax)
      throw new Error('The attachment for ' + row.student + ' exceeds 20 MB. Choose fewer documents.')
    total += pdf.byteLength
    if (total > previewMax)
      throw new Error(
        'These PDFs exceed 250 MB together. Filter by paper or group and prepare a smaller selection.'
      )
    prepared.push({ row, item: { ...message, pdf }, pages, digest: await fingerprint(pdf) })
    if (i % 3 === 2) await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
  assertCurrent(plan.project, read())
  return prepared
}

// Re-derive each recipient and merge independently after final approval. Never
// put a regenerated PDF, switched row or edited message on the wire.
export async function verifyPrepared(plan: Campaign, rows: Result[], prepared: Prepared[]) {
  if (prepared.length !== rows.length) throw new Error(mismatch)
  checkAudience(plan, rows, true)
  for (const [i, expected] of rows.entries()) {
    const packet = prepared[i]
    if (!packet || packet.row !== expected) throw new Error(mismatch)
    const { item, pages } = packet
    const check = mailFor(plan.project.preset, expected, plan.subject, plan.body)
    if (
      check.to !== item.to ||
      check.subject !== item.subject ||
      check.text !== item.text ||
      personalName(expected) !== item.filename ||
      item.pdf.byteLength > attachmentMax ||
      (await fingerprint(item.pdf)) !== packet.digest ||
      (await readPackets(item.pdf, [expected.script.id])).pages !== pages
    )
      throw new Error(mismatch)
  }
}
