/** Offline test of the actual SMTP client, its TLS negotiation and PDF packaging.
 * Binds only a random loopback port. The test server has no forwarding capability.
 * It knows no account credentials and accepts only our synthetic envelope.
 */
import net from 'node:net'
import tls from 'node:tls'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import nodemailer from 'nodemailer'
import api from '../desktop/mail.cjs'

const work = mkdtempSync(join(tmpdir(), 'automark-tls-'))
try {
  const keyFile = join(work, 'key.pem'),
    certFile = join(work, 'certificate.pem')
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-days',
      '1',
      '-nodes',
      '-keyout',
      keyFile,
      '-out',
      certFile,
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1,DNS:localhost',
    ],
    { stdio: 'pipe' }
  )
  const identity = { key: readFileSync(keyFile), cert: readFileSync(certFile) }
  const context = tls.createSecureContext(identity)
  const fake = await PDFDocument.create()
  fake.addPage().drawText('Local-only test. No pupil data.')
  const sender = 'fixture@school.example.org'
  const item = {
    to: 'sample@school.example.org',
    subject: 'Practice results',
    text: 'Fictional data',
    filename: 'Example.pdf',
    pdf: await fake.save(),
  }
  for (const [secure, auth] of [
    [false, 'relay'],
    [true, 'password'],
    [false, 'token'],
  ]) {
    const sockets = new Set()
    const received = []
    let secureConnections = 0,
      signIns = 0
    function accept(s, encrypted = false, greet = true) {
      sockets.add(s)
      s.on('close', () => sockets.delete(s))
      s.on('error', () => s.destroy())
      s.setTimeout(8000, () => s.destroy())
      let input = '',
        data = null,
        recipient = false
      const reply = (msg) => s.write(msg + '\r\n')
      if (greet) reply('220 localhost ESMTP AutoMark test')
      if (encrypted) secureConnections++
      function receive(bytes) {
        input += bytes.toString('utf8')
        while (input.includes('\r\n')) {
          const cut = input.indexOf('\r\n')
          const line = input.slice(0, cut)
          input = input.slice(cut + 2)
          if (data !== null) {
            if (line === '.') {
              received.push(data.join('\r\n'))
              data = null
              reply('250 simulated')
            } else data.push(line)
            continue
          }
          if (line.startsWith('EHLO '))
            reply(encrypted ? '250-localhost\r\n250 AUTH PLAIN XOAUTH2' : '250-localhost\r\n250 STARTTLS')
          else if (line === 'STARTTLS' && !encrypted) {
            reply('220 TLS ready')
            s.off('data', receive)
            const secured = new tls.TLSSocket(s, { isServer: true, secureContext: context })
            accept(secured, true, false)
            return
          } else if (line === 'QUIT') {
            s.end('221 bye\r\n')
            return
          } else if (!encrypted) reply('530 TLS required')
          else if (line.startsWith('AUTH PLAIN ') || line.startsWith('AUTH XOAUTH2 ')) {
            signIns++
            reply('235 simulated')
          } else if (line.startsWith('MAIL FROM:<' + sender + '>')) reply('250 ok')
          else if (line === 'RCPT TO:<' + item.to + '>' && !recipient) {
            recipient = true
            reply('250 ok')
          } else if (line === 'DATA' && recipient) {
            data = []
            reply('354 go ahead')
          } else reply('550 test does not accept this request')
        }
      }
      s.on('data', receive)
    }
    const server = secure
      ? tls.createServer(identity, (s) => accept(s, true))
      : net.createServer((s) => accept(s))
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const settings = {
      from: sender,
      host: '127.0.0.1',
      port: server.address().port,
      secure,
      auth,
      secret: auth === 'relay' ? '' : 'simulated-value',
    }
    const transport = (o) => {
      assert.equal(o.tls.rejectUnauthorized, true)
      assert.equal(o.requireTLS, true)
      assert.equal(o.host, '127.0.0.1')
      return nodemailer.createTransport({
        ...o,
        tls: { ...o.tls, ca: [identity.cert], servername: 'localhost' },
      })
    }
    try {
      await api.smtp(settings, undefined, transport)
      assert.equal(received.length, 0)
      await api.smtp(settings, item, transport)
      assert.equal(secureConnections, 2)
      assert.equal(signIns, auth === 'relay' ? 0 : 2)
      assert.equal(received.length, 1)
      const msg = received[0]
      assert.equal(msg.match(/^To: /gm).length, 1)
      assert.ok(msg.includes('To: ' + item.to))
      assert.ok(!/^(?:Bcc|Cc):/im.test(msg))
      const part = msg
        .split(/Content-Type: application\/pdf/i)[1]
        .split('\r\n\r\n')[1]
        .split('\r\n--')[0]
      assert.deepEqual(Buffer.from(part, 'base64'), Buffer.from(item.pdf))
      console.log(
        secure ? 'TLS' : 'STARTTLS',
        auth,
        'verified. Exactly one message to one synthetic recipient with one intact PDF.'
      )
    } finally {
      for (const s of sockets) s.destroy()
      server.close()
    }
  }
} finally {
  rmSync(work, { force: true, recursive: true })
}
