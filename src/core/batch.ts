import { readSheet, type ScanRead, type Sensitivity } from '../scan/read'
import { uid } from '../data/presets'
import type { Paper, Project, RosterEntry, Script } from './types'
import { imagePixels, jpeg, openPDF, scanPixels, rasterPixels } from './render'
import { MatchIndex, flagRepeat, scanMatch } from '../imports/matches'
import { mediaKind, displayName, sha } from '../imports/sources'
import type { FailedPage, ImportSource, ScanMatch } from '../imports/ledger'
import { validEmail } from './io'
import { missingDetail, unmatchedCode } from '../names/nameIssues'

export type ReadResult = Omit<ScanRead, 'upright'> & {
  image: string
  fingerprint?: string
  scanMatch?: ScanMatch
}
export interface Progress {
  source: string
  file: number
  count: number
  page: number
  total: number
  done: number
  flagged: number
}
export function attach(read: Script, paper: Paper | undefined, roster: RosterEntry[]): Script {
  if (!paper) return read
  const fields = { ...read.fields }
  const issues = read.issues.filter((i) => i.kind !== 'identity')
  const person = read.studentCode ? roster.find((r) => r.code === read.studentCode) : undefined
  const valid = person && person.paperId === paper.id
  if (read.studentCode && !valid) {
    const field = paper.fields.find((f) => f.role === 'name' && f.kind === 'text')
    if (person) issues.push({ kind: 'identity', message: 'This candidate is registered for another paper.' })
    else if (field) issues.push(unmatchedCode(read.studentCode, field.id))
    else
      issues.push({
        kind: 'identity',
        message: 'Check the printed pupil code ' + read.studentCode + ' against the scan.',
      })
  }
  let email = read.email
  if (person && valid) {
    email = person.email
    for (const f of paper.fields) {
      const recorded =
        f.role === 'name' ? person.name : f.role === 'email' ? person.email : person.fields[f.id]
      if (f.kind === 'text') fields[f.id] = recorded || fields[f.id] || ''
      if (f.kind === 'choice' && recorded && fields[f.id] !== recorded) {
        issues.push({
          kind: 'identity',
          message: f.label + ' differs from the register (' + recorded + ').',
          fieldId: f.id,
        })
      }
    }
  }
  for (const f of paper.fields) {
    if (
      (f.required || read.writtenFields?.includes(f.id)) &&
      !fields[f.id] &&
      !issues.some((i) => i.fieldId === f.id)
    )
      issues.push({ kind: 'identity', message: missingDetail(f.label), fieldId: f.id })
    if (f.role === 'email' && fields[f.id]) email = fields[f.id]
  }
  if (email && !validEmail(email)) issues.push({ kind: 'identity', message: 'Check the email address.' })
  return {
    ...read,
    registerName: valid ? person.name : undefined,
    email,
    fields,
    issues,
    status: issues.length ? 'pending' : 'ready',
  }
}
export function duplicates(read: Script, prior: Script[]) {
  return flagRepeat(read, new MatchIndex(prior.filter((s) => s.id !== read.id)))
}
export function makeScript(
  read: ReadResult,
  source: string,
  page: number,
  batchId: string,
  project: Project,
  prior: Script[] | MatchIndex
) {
  if (read.scannerTest) throw new Error('Scanner test page. Use Test scanner in the scan inbox.')
  const script: Script = {
    ...read,
    source,
    page,
    batchId,
    id: uid(),
    email: '',
    status: 'pending',
    rawAnswers: [...read.answers],
    rawFields: { ...read.fields },
  }
  const paper = project.preset.papers.find((p) => p.id === read.paperId)
  const matched = attach(script, paper, project.roster)
  if (matched.studentCode && project.retiredCodes?.includes(matched.studentCode)) {
    matched.status = 'pending'
    matched.issues.push({
      kind: 'identity',
      fieldId: paper?.fields.find((f) => f.role === 'name')?.id,
      message:
        'Code ' +
        matched.studentCode +
        ' was previously assigned. Compare the printed name with the register before approving.',
    })
  }
  return prior instanceof MatchIndex ? flagRepeat(matched, prior) : duplicates(matched, prior)
}
export async function readAgain(
  script: Script,
  paper: Paper,
  project: Project,
  turns: number,
  sensitivity: Sensitivity = 'standard'
) {
  const pixels = await imagePixels(script.image, turns)
  const { upright, ...scan } = readSheet(pixels, project.preset.papers, paper.id, sensitivity)
  const r = makeScript(
    {
      ...scan,
      image: jpeg(upright),
      fingerprint: script.fingerprint,
      scanMatch: {
        sourceDigest: script.scanMatch?.sourceDigest,
        ...scanMatch(upright, scan.optical ? paper : undefined),
      },
    },
    script.source,
    script.page,
    script.batchId,
    project,
    project.scripts.filter((s) => s.id !== script.id)
  )
  return { ...r, id: script.id, status: 'pending' as const }
}
export function workerRead(
  worker: Worker,
  pixels: ImageData,
  papers: Paper[],
  sensitivity: Sensitivity,
  acceptStrokes = false
) {
  let timeout: ReturnType<typeof setTimeout>
  return new Promise<ReadResult>((resolve, reject) => {
    timeout = setTimeout(() => reject(new Error('The reader timed out. Try rescanning this page.')), 90000)
    worker.onmessage = ({ data }) => {
      if (data?.error) reject(new Error(data.error))
      else if (data?.read) resolve(data.read as ReadResult)
      else reject(new Error('The scan reader returned no page.'))
    }
    worker.onerror = (e) => {
      e.preventDefault()
      reject(new Error(e.message || 'The scan reader could not start.'))
    }
    worker.onmessageerror = () => reject(new Error('The scan reader returned an unreadable page.'))
    worker.postMessage(
      {
        pixels: { width: pixels.width, height: pixels.height, data: pixels.data },
        papers,
        sensitivity,
        acceptStrokes,
      },
      [pixels.data.buffer]
    )
  }).finally(() => {
    clearTimeout(timeout)
    worker.onmessage = worker.onerror = worker.onmessageerror = null
  })
}

const browserScans = {
  openPDF,
  scanPixels,
  startWorker: () => new Worker(new URL('./reader.worker.ts', import.meta.url), { type: 'module' }),
}

export type ScanBackend = typeof browserScans & { rasterPixels?: typeof rasterPixels }
export type PageRead = { page: number; read: ReadResult } | { page: number; failure: FailedPage }
export type FileEvent =
  | { type: 'open'; total: number; digest: string }
  | { type: 'error'; failure: FailedPage }
  | { type: 'pages'; pages: PageRead[] }

export function workerCount(lowMemory = false) {
  if (lowMemory) return 1
  const cores = typeof navigator === 'undefined' ? 4 : navigator.hardwareConcurrency || 4
  const memory =
    typeof navigator === 'undefined'
      ? undefined
      : (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  return Math.min(memory && memory <= 2 ? 1 : memory && memory <= 4 ? 2 : 3, Math.max(1, cores - 1))
}
const explanation = (e: unknown) =>
  (e instanceof Error && e.message ? e.message : 'Unable to read this scan.').slice(0, 400)

/** Keep a bounded pool of readers across files. Successfully loaded pages
 * yield in physical order. No file is skipped without a warning, including
 * a password-protected PDF, a dropped test page or an unsupported format. */
export class ScanPool {
  private slots: { worker?: Worker }[]
  constructor(
    private readonly scans: ScanBackend = browserScans,
    lowMemory = false
  ) {
    this.slots = Array.from({ length: workerCount(lowMemory) }, () => ({}))
  }
  close() {
    for (const slot of this.slots) {
      slot.worker?.terminate()
      slot.worker = undefined
    }
  }
  async *readFile(
    file: File,
    source: Pick<ImportSource, 'through' | 'total' | 'sha' | 'size'>,
    papers: Paper[],
    sensitivity: Sensitivity,
    acceptStrokes: boolean,
    signal: AbortSignal
  ): AsyncGenerator<FileEvent> {
    if (signal.aborted) return
    let document: Awaited<ReturnType<typeof openPDF>> | undefined
    const type = mediaKind(file.name)
    let bytes: Uint8Array<ArrayBuffer>, digest: string, total: number
    if (type === 'unsupported') {
      if (source.through) throw new Error('Choose the original file to resume.')
      yield {
        type: 'error',
        failure: {
          page: 0,
          kind: 'unsupported',
          message: 'Unsupported file. Choose a PDF, JPEG, PNG, BMP or still WebP image.',
        },
      }
      return
    }
    try {
      if (file.size !== source.size) throw new Error('The file size has changed.')
      if (type === 'image' && file.size > 128 * 1024 * 1024)
        throw new Error('Use an image smaller than 128 MB.')
      if (type === 'pdf' && file.size > 768 * 1024 * 1024)
        throw new Error('Split this PDF into parts smaller than 768 MB.')
      bytes = new Uint8Array(await file.arrayBuffer())
      digest = await sha(bytes)
      if (source.sha && source.sha !== digest) throw new Error('The contents have changed.')
      if (type === 'pdf') {
        document = await this.scans.openPDF(bytes, true)
        bytes = new Uint8Array()
      }
      total = document?.numPages ?? 1
      if (!Number.isInteger(total) || total < 1 || total > 20000)
        throw new Error('Use a file with 1 to 20,000 pages.')
      if (source.total && source.total !== total) throw new Error('The number of pages has changed.')
    } catch (error) {
      if (document) await document.destroy()
      if (source.sha || source.through)
        throw new Error(
          'Cannot resume ' + displayName(file.name) + '. ' + explanation(error) + ' Choose the original file.'
        )
      yield { type: 'error', failure: { page: 0, kind: 'unreadable', message: explanation(error) } }
      return
    }
    try {
      yield { type: 'open', total, digest }
      for (let base = source.through + 1; base <= total && !signal.aborted; base += this.slots.length) {
        const pages = await Promise.all(
          this.slots.slice(0, total - base + 1).map(async (slot, j): Promise<PageRead> => {
            const page = base + j
            try {
              const pixels = document
                ? await this.scans.scanPixels(document, page)
                : await (this.scans.rasterPixels || rasterPixels)(bytes)
              // Register handlers synchronously after worker construction. A
              // failed worker is discarded before processing the next group.
              slot.worker ??= this.scans.startWorker()
              const read = await workerRead(slot.worker, pixels, papers, sensitivity, acceptStrokes)
              if (read.scannerTest)
                return {
                  page,
                  failure: {
                    page,
                    kind: 'test',
                    message: 'Scanner test skipped. Use Test scanner to check it.',
                  },
                }
              return { page, read: { ...read, scanMatch: { ...read.scanMatch, sourceDigest: digest } } }
            } catch (error) {
              slot.worker?.terminate()
              slot.worker = undefined
              return { page, failure: { page, kind: 'unreadable', message: explanation(error) } }
            }
          })
        )
        yield { type: 'pages', pages }
      }
    } finally {
      if (document) await document.destroy()
    }
  }
}

/** Non-interactive import used by batch tests and independent workflows.
 * The inbox uses the same ScanPool but saves bounded groups incrementally. */
export async function ingest(
  files: File[],
  project: Project,
  sensitivity: Sensitivity,
  onProgress: (p: Progress) => void,
  signal: AbortSignal,
  scans: ScanBackend = browserScans
) {
  const pool = new ScanPool(scans)
  const prior = new MatchIndex(project.scripts)
  const added: Script[] = []
  const errors: string[] = []
  let flagged = 0
  try {
    for (const [fileIndex, file] of files.entries()) {
      if (signal.aborted) {
        for (const remaining of files.slice(fileIndex))
          errors.push(remaining.name + ' · Stopped before this file was imported.')
        break
      }
      const source = displayName(file.name)
      const batchId = uid()
      const progress = (page: number, total: number) =>
        onProgress({
          source,
          file: fileIndex + 1,
          count: files.length,
          page,
          total,
          done: added.length,
          flagged,
        })
      progress(0, 0)
      let total = 0,
        through = 0
      for await (const event of pool.readFile(
        file,
        { size: file.size, total, through },
        project.preset.papers,
        sensitivity,
        false,
        signal
      )) {
        if (event.type === 'error') errors.push(source + ' · ' + event.failure.message)
        if (event.type === 'open') total = event.total
        if (event.type === 'pages')
          for (const item of event.pages) {
            if ('failure' in item) errors.push(source + ' · page ' + item.page + ' · ' + item.failure.message)
            else {
              const script = makeScript(item.read, source, item.page, batchId, project, prior)
              added.push(script)
              prior.add(script)
              if (script.status === 'pending') flagged++
            }
            through = item.page
            progress(item.page, total)
          }
      }
      if (signal.aborted && through < total)
        errors.push(source + ' · Stopped before pages ' + (through + 1) + '–' + total + '.')
    }
  } finally {
    pool.close()
  }
  return { added, errors, stopped: signal.aborted }
}
