import assert from 'node:assert/strict'
import test from 'node:test'
import { PDFDocument, PDFHexString, PDFName } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createProject, customPreset, rankRule } from '../src/data/presets'
import { rankProject } from '../src/core/scoring'
import { renderBundle } from '../src/print'
import { directory } from '../src/delivery/directory'
import { markPacketPages, readPackets } from '../src/delivery/provenance'
import { prepareDraft, prepareDirect, verifyPrepared, type Campaign } from '../src/delivery/mailRun'
import { plainPrint, preparePrintRun, coverPages } from '../src/delivery/printRun'
import { sections } from '../src/delivery/dispatch'

function fixture(count = 3): Campaign {
  const preset = customPreset()
  const paper = preset.papers[0]
  paper.year = '8'
  paper.fields.push({ id: 'form', label: 'Form', role: 'other', kind: 'text', options: [], required: false })
  preset.awards.push(rankRule('medal', 'Special Prize', 1, 1, '#b0baae'))
  const p = createProject(preset)
  p.confirmed = true
  for (let i = 0; i < count; i++) {
    const name = ['Amy West', 'Flo Chase', 'Zoe Avery'][i] || 'Pupil ' + (i + 1)
    p.scripts.push({
      manual: true,
      id: 'local-script-' + i,
      paperId: paper.id,
      status: 'reviewed',
      issues: [],
      source: 'Manual',
      batchId: 'fixture',
      page: i + 1,
      image: '',
      answers: paper.questions.map((_, j) => (j < 20 - i ? 'A' : '')),
      studentCode: String(70001 + i),
      fields: { name, form: i > 1 ? 'Y' : 'X' },
      email: 'person' + i + '@school.example.org',
    })
  }
  const all = rankProject(p)
  return {
    project: p,
    contacts: directory(p, all),
    all,
    kinds: ['report', 'certificate'],
    subject: 'Personal report for {{name}}',
    body: '{{name}} scored {{score}}.',
  }
}
async function pdfText(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), isEvalSupported: false }).promise
  try {
    const pages: string[] = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      pages.push(
        content.items
          .map((x) => ('str' in x ? x.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
      )
      const v = page.getViewport({ scale: 1 })
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue
        const [, , , , x, y] = item.transform
        assert.ok(
          x >= -1 && x + item.width <= v.width + 1 && y >= 0 && y <= v.height,
          'Off-page text on page ' + i
        )
      }
    }
    return pages
  } finally {
    await doc.destroy()
  }
}
test('Ownership follows every page, detects swaps, truncation, duplicates and removed metadata', async () => {
  const pdf = await PDFDocument.create()
  pdf.addPage()
  pdf.addPage()
  await markPacketPages(pdf, 0, 'private-internal-id')
  pdf.addPage()
  await markPacketPages(pdf, 2, 'another-private-id')
  const ids = ['private-internal-id', 'another-private-id']
  const bytes = await pdf.save()
  const result = await readPackets(bytes, ids)
  assert.deepEqual(result.starts, [0, 2])
  assert.equal(result.pages, 3)
  const key = PDFName.of('AutoMarkPacket')
  const marker = pdf.getPage(0).node.get(key)
  assert.ok(marker instanceof PDFHexString)
  assert.doesNotMatch(marker.decodeText(), /private-internal-id|another-private-id/)
  await assert.rejects(() => markPacketPages(pdf, 2, ids[0]), /more than one owner/)
  await assert.rejects(() => readPackets(bytes, [ids[1], ids[0]]), /match its recipient/)
  await assert.rejects(() => readPackets(bytes, [ids[0], ids[0]]))
  for (const indices of [
    [0, 2],
    [1, 0, 2],
    [1, 2],
    [0, 1, 1, 2],
    [2, 0, 1],
    [0, 1],
  ]) {
    const copy = await PDFDocument.create()
    for (const page of await copy.copyPages(pdf, indices)) copy.addPage(page)
    await assert.rejects(readPackets(await copy.save(), ids), /match its recipient/)
  }
  pdf.getPage(2).node.delete(key)
  await assert.rejects(readPackets(await pdf.save(), ids), /match its recipient/)
})

test('Combined printing preserves personal order with isolated staff dividers, checklist and duplex starts', async () => {
  const { project: p, all: rows, kinds } = fixture()
  const bytes = await renderBundle(p.preset, rows, rows, kinds)
  const ids = rows.map((r) => r.script.id)
  assert.deepEqual((await readPackets(bytes, ids)).starts, [0, 2, 3])
  assert.equal(await preparePrintRun(bytes, p.preset, rows, kinds, 'year-form', plainPrint), bytes)
  const regular = await pdfText(bytes)
  assert.equal(regular.length, 4)
  assert.match(regular[0], /Amy West/)
  assert.match(regular[1], /Special Prize/i)
  assert.match(regular[2], /Flo Chase/)
  assert.match(regular[3], /Zoe Avery/)
  const run = (cover: 'none' | 'checklist' | 'divider', duplex: boolean) =>
    preparePrintRun(bytes, p.preset, rows, kinds, 'year-form', { cover, duplex })
  const duplex = await pdfText(await run('none', true))
  assert.deepEqual(duplex, [regular[0], regular[1], regular[2], '', regular[3]])
  const covers = await pdfText(await run('divider', false))
  assert.equal(covers.length, 6)
  assert.match(covers[0], /Year 8 \/ X/)
  assert.match(covers[4], /Year 8 \/ Y/)
  assert.doesNotMatch(covers[0] + covers[4], /@|Amy West|Special Prize|70001/i)
  const pages = await pdfText(await run('checklist', true))
  assert.equal(pages.length, 9)
  assert.deepEqual([pages[2], pages[3], pages[4], pages[8]], regular)
  assert.deepEqual([pages[1], pages[5], pages[7]], ['', '', ''])
  assert.match(pages[0], /STAFF COPY.*Year 8 \/ X.*Amy West.*Flo Chase/)
  assert.match(pages[6], /STAFF COPY.*Year 8 \/ Y.*Zoe Avery/)
  assert.doesNotMatch(pages[0] + pages[6], /@|Special Prize|70001|rank|score/i)
  assert.equal(coverPages(sections(rows, 'year-form'), 'checklist'), 2)
  assert.equal(coverPages(sections(fixture(22).all, 'name'), 'checklist'), 2)
  assert.equal(coverPages(sections(fixture(45).all, 'name'), 'checklist'), 3)
  await assert.rejects(
    preparePrintRun(bytes, p.preset, rows.slice(1), kinds, 'rank', plainPrint),
    /match its recipient/
  )
})

test('Each approved PDF has one recipient and any changed message, bytes or recipient stops the run', async () => {
  const plan = fixture(2)
  const progress: number[] = []
  const prepared = await prepareDirect(
    plan,
    plan.all,
    (n) => progress.push(n),
    () => plan.project
  )
  assert.deepEqual(progress, [1, 2])
  await verifyPrepared(plan, plan.all, prepared)
  const [a, b] = prepared
  assert.equal(a.item.to, plan.all[0].script.email)
  assert.match(a.item.subject, /Amy West/)
  assert.match(b.item.text, /Flo Chase/)
  assert.equal(a.pages, 2)
  assert.equal(b.pages, 1)
  assert.doesNotMatch((await pdfText(a.item.pdf)).join(' '), /Flo Chase/)
  assert.doesNotMatch((await pdfText(b.item.pdf)).join(' '), /Amy West/)
  const bad = async (changed: typeof a) =>
    assert.rejects(verifyPrepared(plan, plan.all, [changed, b]), /match its recipient/)
  await bad({ ...a, row: b.row })
  await bad({ ...a, item: { ...a.item, to: b.item.to } })
  await bad({ ...a, item: { ...a.item, subject: 'Edited' } })
  await bad({ ...a, item: { ...a.item, text: 'Edited' } })
  await bad({ ...a, item: { ...a.item, filename: b.item.filename } })
  await bad({ ...a, item: { ...a.item, pdf: b.item.pdf }, pages: b.pages, digest: b.digest })
  await bad({ ...a, item: { ...a.item, pdf: Uint8Array.from([...a.item.pdf, 32]) } })
  await assert.rejects(verifyPrepared(plan, plan.all, [a]))
  await assert.rejects(
    prepareDirect(
      plan,
      plan.all,
      () => {},
      () => ({ ...plan.project })
    ),
    /changed/
  )
})

test('A repeated family mailbox produces separate unaddressed unsent drafts with exact personal PDFs', async () => {
  const plan = fixture(2)
  const [one, two] = plan.all
  two.script.email = one.script.email
  plan.contacts = directory(plan.project, plan.all)
  for (const [row, other] of [
    [one, two],
    [two, one],
  ]) {
    const source = new TextDecoder().decode(await prepareDraft(plan, row, ''))
    assert.match(source, /^X-Unsent: 1/)
    assert.doesNotMatch(source, /^(?:To|From|Cc|Bcc):/im)
    const attachment = source
      .split('Content-Type: application/pdf')[1]
      .split('\r\n\r\n')[1]
      .split('\r\n--')[0]
    const pdf = new Uint8Array(Buffer.from(attachment, 'base64'))
    assert.ok((await readPackets(pdf, [row.script.id])).pages > 0)
    const text = (await pdfText(pdf)).join(' ')
    assert.ok(text.includes(row.student))
    assert.ok(!text.includes(other.student))
    assert.ok(!text.includes('STAFF COPY'))
  }
  plan.project.confirmed = false
  await assert.rejects(prepareDraft(plan, one, ''), /Confirm results/)
})
