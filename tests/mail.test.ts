import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { draft, sampleAddress } from '../src/core/mail'
const { smtp, smtpSettings, compose } = createRequire(import.meta.url)('../desktop/mail.cjs')
const settings = {
  host: 'smtp.school.example',
  port: 587,
  from: 'office@school.example.org',
  secure: false,
  auth: 'token',
  secret: 'test-token',
}
const item = {
  subject: 'Results – Year 7',
  text: 'Good effort!',
  to: 'pupil@school.example.org',
  pdf: new TextEncoder().encode('%PDF-sample'),
  filename: 'Report.pdf',
}
test('strict single-recipient SMTP with transport stub, no network', async () => {
  let sends = 0,
    closes = 0,
    checks = 0
  const mock = (opts: any) => {
    assert.equal(opts.requireTLS, true)
    assert.equal(opts.tls.rejectUnauthorized, true)
    assert.equal(opts.auth.type, 'OAuth2')
    assert.ok(opts.disableFileAccess && opts.disableUrlAccess)
    return {
      verify() {
        checks++
      },
      async sendMail(mail: any) {
        sends++
        assert.equal(mail.to, item.to)
        assert.ok(!mail.bcc && !mail.cc)
        assert.equal(mail.attachments.length, 1)
        assert.deepEqual(new Uint8Array(mail.attachments[0].content), item.pdf)
        return { accepted: [item.to], messageId: 'fixture' }
      },
      close() {
        closes++
      },
    }
  }
  await smtp(settings, undefined, mock)
  assert.equal(await smtp(settings, item, mock), 'fixture')
  assert.deepEqual([sends, checks, closes], [1, 1, 2])
  assert.throws(() => smtpSettings({ ...settings, secret: '' }))
  assert.throws(() => compose(settings.from, { ...item, to: 'a@invalid.example, b@invalid.example' }))
  assert.throws(() => compose(settings.from, { ...item, to: 'fake@example.invalid' }))
  assert.throws(() => compose(settings.from, { ...item, subject: 'Hi\r\nCc: other@school.example' }))
  assert.ok(sampleAddress('test@example.invalid'))
})
test('EML is a single unsent draft and accepts no header injection', () => {
  const text = new TextDecoder().decode(draft(settings.from, item))
  assert.match(text, /X-Unsent: 1\r\n/)
  assert.match(text, /Content-Type: application\/pdf/)
  assert.equal(text.match(/^To: /gm)?.length, 1)
  assert.throws(() => draft('foo@example.org\r\nFrom: hacked@example.org', item))
  assert.throws(() => draft('', { ...item, to: 'test@example.com,another@example.com' }))
})

test('draft attachments have a single well formed filename, including long UTF-8 names', () => {
  const text = new TextDecoder().decode(draft(settings.from, item))
  assert.equal(text.match(/ filename\*?=/g)?.length, 1)
  assert.ok(text.includes('filename="Report.pdf"'))
  const name = 'Zoë Łukasz née '.repeat(5) + '.pdf'
  const utf8 = new TextDecoder().decode(draft(settings.from, { ...item, filename: name }))
  const encoded = [...utf8.matchAll(/filename\*\d+\*=([^;\r\n]+)/g)].map((r) => r[1]).join('')
  assert.equal(decodeURIComponent(encoded.slice(7)), name)
})
