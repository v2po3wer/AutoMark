import { PDFDocument, PDFHexString, PDFName } from 'pdf-lib'

// A fresh page marker for each packet. It is only meaningful during this
// application session and reveals no names, addresses or internal identifiers.
// The marker detects accidental page swaps and mismatched exports. It is not
// an enduring signature and cannot verify an address supplied by a person.
const markerKey = PDFName.of('AutoMarkPacket')
let sessionKey: Promise<CryptoKey> | undefined
async function ownerTag(id: string, nonce: string) {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new Error('The secure PDF checks are unavailable. Open the desktop application.')
  sessionKey ??= subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const bytes = await subtle.sign(
    'HMAC',
    await sessionKey,
    new TextEncoder().encode(JSON.stringify([id, nonce]))
  )
  return nonce + '-' + Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function markPacketPages(pdf: PDFDocument, firstPage: number, scriptId: string) {
  const end = pdf.getPageCount()
  if (!Number.isInteger(firstPage) || firstPage < 0 || firstPage > end || !scriptId)
    throw new Error('Missing PDF owner.')
  if (firstPage === end) return
  const token = await ownerTag(scriptId, crypto.randomUUID())
  for (let n = firstPage; n < end; n++) {
    const page = pdf.getPage(n)
    if (page.node.has(markerKey)) throw new Error('A page has more than one owner.')
    page.node.set(markerKey, PDFHexString.fromText([token, n - firstPage, end - firstPage].join('/')))
  }
}

export const mismatch =
  'A document does not match its recipient. No further messages will be prepared. Check the selection and regenerate the documents.'

// Always check the PDF bytes that will actually be attached. One report may
// span several pages and invitations can add more.
export async function readPackets(bytes: Uint8Array, expected: readonly string[]) {
  if (!expected.length || new Set(expected).size !== expected.length) throw new Error(mismatch)
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false })
  const pages = pdf.getPages()
  const starts: number[] = []
  let previous = ''
  let remaining = 0
  for (const [i, page] of pages.entries()) {
    const tag = page.node.get(markerKey)
    if (!(tag instanceof PDFHexString)) throw new Error(mismatch)
    const [token, offset, length, ...extra] = tag.decodeText().split('/')
    const start = starts.at(-1) ?? 0
    if (extra.length || !/^[1-9][0-9]{0,6}$/.test(length) || !/^(?:0|[1-9][0-9]{0,6})$/.test(offset))
      throw new Error(mismatch)
    if (token && token === previous) {
      if (remaining < 1 || Number(offset) !== i - start || Number(length) !== remaining + i - start)
        throw new Error(mismatch)
      remaining--
      continue
    }
    if (remaining || offset !== '0') throw new Error(mismatch)
    remaining = Number(length) - 1
    const id = expected[starts.length]
    if (!id || token.length !== 101 || token !== (await ownerTag(id, token.slice(0, 36))))
      throw new Error(mismatch)
    starts.push(i)
    previous = token
  }
  if (remaining || starts.length !== expected.length) throw new Error(mismatch)
  return { pdf, starts, pages: pages.length }
}
