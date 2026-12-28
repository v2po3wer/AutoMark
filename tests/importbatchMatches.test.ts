import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newPaper } from '../src/data/presets'
import { PAGE, plan } from '../src/scan/layout'
import {
  scanMatch,
  overlap,
  agreement,
  evidence,
  MatchIndex,
  flagRepeat,
  compareQuality,
  excludeCopy,
} from '../src/imports/matches'
import { scanMatchSchema } from '../src/imports/ledger'
import type { Script } from '../src/core/types'
import { droppedFiles, displayName, mediaKind, selectFiles } from '../src/imports/sources'
import { rasterDimensions } from '../src/core/render'

function page(id: string, patch: Partial<Script> = {}): Script {
  return {
    id,
    batchId: 'one',
    source: 'Synthetic.pdf',
    page: 1,
    paperId: 'P',
    email: '',
    status: 'ready',
    studentCode: '',
    answers: Array(20).fill('A'),
    fields: {},
    issues: [],
    image: 'jpeg',
    ...patch,
  }
}

test('repeat detection uses original source plus page, image fingerprint, or code on the same paper', () => {
  const sourceDigest = '1'.repeat(64)
  const a = page('a', { studentCode: 'C1', scanMatch: { sourceDigest }, fingerprint: 'abc' })
  const index = new MatchIndex([a])
  const b = page('b', { scanMatch: { sourceDigest }, paperId: 'another', fingerprint: 'def' })
  assert.equal(index.match(b)?.pair.reason, 'source')
  assert.equal(index.match({ ...b, page: 2 }), undefined)
  assert.equal(index.match({ ...b, page: 2, fingerprint: 'abc' })?.pair.reason, 'copy')
  assert.equal(index.match(page('c', { studentCode: 'C1' }))?.pair.reason, 'code')
  assert.equal(index.match(page('d', { studentCode: 'C1', paperId: 'other' })), undefined)
  const later = flagRepeat(b, index)
  assert.equal(later.status, 'pending')
  assert.equal(later.scanMatch?.pair?.id, a.id)
  assert.equal(later.scanMatch?.sourceDigest, sourceDigest)
  assert.equal(later.issues[0].kind, 'duplicate')
  assert.equal(a.status, 'ready')
  assert.equal(new MatchIndex([{ ...a, status: 'excluded' }]).match(b), undefined)
})

test('equal answers alone never identify a person, and raw marks stay independent of corrections', () => {
  const shape = btoa(String.fromCharCode(...Array.from({ length: 144 }, (_, i) => (i % 3 ? 3 : 0))))
  const offset = btoa(String.fromCharCode(...Array.from({ length: 144 }, (_, i) => (i % 3 ? 12 : 0))))
  const a = page('a', { scanMatch: { shape }, rawAnswers: Array(20).fill('C'), answers: Array(20).fill('B') })
  const b = page('b', { scanMatch: { shape }, rawAnswers: ['B', ...Array(19).fill('C')] })
  assert.equal(overlap(shape, shape), 100)
  assert.equal(overlap(shape, offset), 0)
  assert.deepEqual(agreement(a, b), { same: 19, compared: 20 })
  const index = new MatchIndex([a])
  assert.equal(index.match(b)?.pair.reason, 'similar')
  const crowded = new MatchIndex([
    ...Array.from({ length: 150 }, (_, i) => ({ ...a, id: 'row' + i, scanMatch: { shape: offset } })),
    a,
  ])
  assert.equal(crowded.match(b)?.pair.id, a.id)
  assert.equal(index.match({ ...b, scanMatch: undefined }), undefined)
  assert.equal(index.match({ ...b, scanMatch: { shape: offset } }), undefined)
  assert.equal(index.match({ ...b, rawAnswers: b.answers }), undefined)
  assert.equal(evidence({ ...a, studentCode: '111' }, { ...b, studentCode: '222' }), undefined)
  assert.equal(
    evidence({ ...a, rawAnswers: ['A', '', '', 'A'] }, { ...b, rawAnswers: ['A', '', '', 'A'] }),
    undefined
  )
})

test('manual records, held rescans and reviewed work remain intact until an explicit exclusion', () => {
  const manual = page('manual', { manual: true, image: '', studentCode: 'C1' })
  const scan = page('scan', { studentCode: 'C1' })
  const match = flagRepeat(scan, new MatchIndex([manual]))
  assert.equal(match.status, 'pending')
  assert.match(compareQuality(manual, match), /manual/)
  assert.throws(() => excludeCopy([match, manual], manual.id, match.id))
  const hold = page('hold', { status: 'pending', review: { hold: 'rescan' } })
  const both = excludeCopy([match, hold], hold.id, match.id)
  assert.equal(both[0], match)
  assert.equal(both[0].status, 'pending')
  assert.equal(both[1].image, hold.image)
  assert.equal(both[1].status, 'excluded')
  assert.equal(hold.status, 'pending')
  assert.throws(() => excludeCopy(both, match.id, hold.id))
  const optical = { quality: 89, answers: [], aligned: 0, resolution: 140, caution: [] }
  assert.match(
    compareQuality({ ...match, optical }, { ...hold, optical: { ...optical, quality: 65 } }),
    /Page A/
  )
  assert.match(compareQuality({ ...match, optical }, { ...hold, optical }), /similar/)
})

test('blank pages are marked for review and ink evidence is confined to the writable area', () => {
  const paper = newPaper(),
    line = plan(paper).fields[0]
  const width = 1240,
    height = 1754
  const data = new Uint8ClampedArray(4 * width * height).fill(255)
  const scan = { data, width, height }
  assert.deepEqual(scanMatch(scan), { blank: true })
  assert.equal(scanMatch(scan, paper), undefined)
  data.fill(0, 0, 4 * width * 60)
  assert.equal(scanMatch(scan), undefined)
  assert.equal(scanMatch(scan, paper), undefined)
  const start = Math.floor(((line.x + line.labelWidth + 12) * width) / PAGE.width)
  const top = Math.floor(((line.y + 4) * height) / PAGE.height)
  for (let i = 0; i < 15; i++)
    for (let y = top; y < top + 18; y++) {
      const from = 4 * (width * y + start + 13 * i)
      data.fill(0, from, from + 4 * 4)
    }
  const ink = scanMatchSchema.parse(scanMatch(scan, paper))
  assert.equal(ink.shape?.length, 192)
})

test('folder drops exhaust repeated directory reads and disambiguate equal names in subfolders', async () => {
  const asFile = (name: string) => ({
    name,
    isFile: true,
    file: (ok: (file: File) => void) => ok(new File([], name)),
  })
  const folder = (name: string, blocks: unknown[][]) => ({
    name,
    isDirectory: true,
    createReader: () => ({ readEntries: (ok: (entries: unknown[]) => void) => ok(blocks.shift() || []) }),
  })
  const nested = folder('page2', [[asFile('C.pdf')]])
  const root = folder('Batch', [
    [asFile('page10.bmp'), asFile('C.pdf')],
    [nested, asFile('page3.jpg')],
  ])
  const drop = { items: [{ kind: 'file', webkitGetAsEntry: () => root }] } as unknown as DataTransfer
  const chosen = await droppedFiles(drop)
  assert.deepEqual(
    chosen.map((s) => s.path),
    ['Batch/C.pdf', 'Batch/page2/C.pdf', 'Batch/page3.jpg', 'Batch/page10.bmp']
  )
  assert.equal(displayName('..\\Batch\\./x\u202E.jpg'), 'Batch/x_.jpg')
  assert.equal(displayName('x'.repeat(5000)).length, 500)
  assert.equal(mediaKind('z.JpG'), 'image')
  assert.equal(mediaKind('example.tiff'), 'unsupported')
  assert.throws(() => selectFiles(Array(20001).fill(new File([], 'example.pdf'))))
})

test('image dimensions are bounded and multi-frame images are never silently reduced to page one', () => {
  const data = () => new Uint8Array(64)
  const chars = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
  const png = data()
  png.set(chars('\x89PNG\r\n\x1a\n'))
  png.set(chars('IHDR'), 12)
  const v = new DataView(png.buffer)
  v.setUint32(8, 13)
  v.setUint32(16, 1200)
  v.setUint32(20, 1600)
  png.set(chars('IDAT'), 37)
  assert.deepEqual(rasterDimensions(png), { width: 1200, height: 1600, type: 'image/png' })
  v.setUint32(16, 50000)
  assert.throws(() => rasterDimensions(png), /64 megapixels/)
  png.set(chars('acTL'), 37)
  assert.throws(() => rasterDimensions(png), /Animated PNG/)
  const jpeg = data()
  jpeg.set([255, 216, 255, 194, 0, 11, 8, 0, 200, 0, 100])
  assert.deepEqual(rasterDimensions(jpeg), { width: 100, height: 200, type: 'image/jpeg' })
  jpeg.set([255, 226, 0, 8, 77, 80, 70, 0], 2)
  assert.throws(() => rasterDimensions(jpeg), /multi-image/)
  const bmp = data()
  bmp.set(chars('BM'))
  bmp[14] = 40
  bmp[18] = 200
  new DataView(bmp.buffer).setInt32(22, -400, true)
  assert.deepEqual(rasterDimensions(bmp), { width: 200, height: 400, type: 'image/bmp' })
  const webp = data()
  webp.set(chars('RIFF'))
  webp.set(chars('WEBPVP8X'), 8)
  webp[24] = 149
  webp[27] = 249
  assert.deepEqual(rasterDimensions(webp), { width: 150, height: 250, type: 'image/webp' })
  webp[20] = 2
  assert.throws(() => rasterDimensions(webp), /Animated WebP/)
  assert.throws(() => rasterDimensions(Uint8Array.of(255, 216)))
})
