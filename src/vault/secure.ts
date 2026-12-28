import { fileMax } from '../core/portableZip'

/**
 * Version 1 .amsecure records wrap standard portable AutoMark archives.
 * Multibyte integers are big-endian. The complete header is AES-GCM AAD.
 *  0..7   "AMSECURE"    8 version    9 kind (1 archive, 2 unlock check)
 * 10..11  header size  12..15 PBKDF2 rounds    16..19 payload size
 * 20..35  random salt  36..47 random IV        48.. ciphertext + 16-byte tag
 *
 * Use Web Crypto throughout. Neither the passphrase nor the derived key is
 * serialised. Folder settings can keep a separate unlock check encrypted
 * under the passphrase to prevent accidental rotation of retained copies.
 */
const magic = new TextEncoder().encode('AMSECURE')
const iterations = 600_000
const header = 48
const tag = 16
const archive = 1
const unlock = 2
export const encryptedMax = fileMax + header + tag

function webCrypto() {
  if (!globalThis.crypto?.subtle)
    throw new Error('Encrypted copies require the desktop app or a secure browser.')
  return globalThis.crypto
}

export function passwordError(text: string) {
  if (Array.from(text).length < 12 || !text.trim()) return 'Use a passphrase of at least 12 characters.'
  if (text.length > 512 || /[\uD800-\uDFFF]/u.test(text)) return 'Check the passphrase length and characters.'
  return ''
}

export async function sessionKey(password: string): Promise<CryptoKey> {
  const problem = passwordError(password)
  if (problem) throw new Error(problem)
  const secret = new TextEncoder().encode(password)
  try {
    return await webCrypto().subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveKey'])
  } finally {
    secret.fill(0)
  }
}

async function derive(secret: CryptoKey, salt: Uint8Array<ArrayBuffer>) {
  return webCrypto().subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    secret,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

function payloadSize(kind: number, length: number) {
  return kind === archive ? length > 0 && length <= fileMax : kind === unlock && length === 16
}

async function seal(payload: Uint8Array<ArrayBuffer>, secret: CryptoKey, kind: number) {
  if (!payloadSize(kind, payload.length)) throw new Error('The project is empty or exceeds 768 MB.')
  const crypto = webCrypto()
  const result = new Uint8Array(header + payload.length + tag)
  const fields = new DataView(result.buffer)
  result.set(magic)
  fields.setUint8(8, 1)
  fields.setUint8(9, kind)
  fields.setUint16(10, header)
  fields.setUint32(12, iterations)
  fields.setUint32(16, payload.length)
  const salt = crypto.getRandomValues(result.subarray(20, 36))
  const iv = crypto.getRandomValues(result.subarray(36, 48))
  const key = await derive(secret, salt)
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: result.subarray(0, header), tagLength: 128 },
    key,
    payload
  )
  result.set(new Uint8Array(encrypted), header)
  return result
}

async function unseal(record: Uint8Array<ArrayBuffer>, secret: CryptoKey, kind: number) {
  const size = record.length - header - tag
  const fields = new DataView(record.buffer, record.byteOffset, record.byteLength)
  if (
    !payloadSize(kind, size) ||
    !magic.every((b, i) => b === record[i]) ||
    fields.getUint8(8) !== 1 ||
    fields.getUint8(9) !== kind ||
    fields.getUint16(10) !== header ||
    fields.getUint32(12) !== iterations ||
    fields.getUint32(16) !== size
  ) {
    throw new Error('This encrypted copy is incomplete or uses an unsupported format.')
  }
  const key = await derive(secret, record.slice(20, 36))
  try {
    const data = await webCrypto().subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: record.subarray(36, 48),
        additionalData: record.subarray(0, header),
        tagLength: 128,
      },
      key,
      record.subarray(header)
    )
    return new Uint8Array(data)
  } catch {
    throw new Error('Check the passphrase and the integrity of this copy.')
  }
}

export function encryptProject(bytes: Uint8Array<ArrayBuffer>, secret: CryptoKey) {
  return seal(bytes, secret, archive)
}

export function decryptProject(bytes: Uint8Array<ArrayBuffer>, secret: CryptoKey) {
  return unseal(bytes, secret, archive)
}

export function makeUnlockCheck(secret: CryptoKey) {
  return seal(webCrypto().getRandomValues(new Uint8Array(16)), secret, unlock)
}

export async function unlockFolder(check: Uint8Array<ArrayBuffer>, secret: CryptoKey) {
  await unseal(check, secret, unlock)
}
