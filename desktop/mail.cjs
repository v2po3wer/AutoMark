'use strict'
const nodemailer = require('nodemailer')
const address = (v) =>
  typeof v === 'string' &&
  v.length < 255 &&
  !v.includes('..') &&
  !v.startsWith('.') &&
  !v.includes('.@') &&
  v.indexOf('@') <= 64 &&
  v
    .slice(v.lastIndexOf('@') + 1)
    .split('.')
    .every((part) => part.length <= 63 && !part.startsWith('-') && !part.endsWith('-')) &&
  /^[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(v)

const exampleAddress = (v) =>
  /\.(invalid|example|test|localhost)$/i.test(v) || /@example\.(?:org|net|com)$/i.test(v)
function smtpSettings(s) {
  if (!s || !address(s.from) || exampleAddress(s.from))
    throw new Error('Enter the sender’s school email address.')
  if (
    typeof s.host !== 'string' ||
    !/^[a-z0-9.-]{1,253}$/i.test(s.host) ||
    !s.host.includes('.') ||
    s.host.includes('..')
  )
    throw new Error('Enter the SMTP server name supplied by IT.')
  if (!Number.isInteger(s.port) || s.port < 1 || s.port > 65535) throw new Error('Invalid SMTP port.')
  if (!['password', 'token', 'relay'].includes(s.auth)) throw new Error('Select an authentication method.')
  const user = s.user || s.from
  if (typeof user !== 'string' || /[\r\n\x00]/.test(user)) throw new Error('Invalid SMTP username.')
  if (s.auth !== 'relay' && (typeof s.secret !== 'string' || !s.secret))
    throw new Error('Provide an app password or a current access token.')
  return {
    host: s.host,
    port: s.port,
    secure: s.secure === true,
    requireTLS: true,
    auth:
      s.auth === 'relay'
        ? undefined
        : s.auth === 'token'
          ? { type: 'OAuth2', user, accessToken: s.secret }
          : { user, pass: s.secret },
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 40000,
    disableFileAccess: true,
    disableUrlAccess: true,
  }
}
function compose(from, item) {
  if (!address(from) || !address(item.to))
    throw new Error('Use exactly one valid recipient for each message.')
  if (exampleAddress(item.to) || exampleAddress(from))
    throw new Error('Sample addresses cannot receive messages.')
  if (
    typeof item.subject !== 'string' ||
    !item.subject.trim() ||
    /[\x00-\x1f\x7f]/.test(item.subject) ||
    item.subject.length > 500
  )
    throw new Error('Use a one-line email subject.')
  if (
    typeof item.text !== 'string' ||
    !item.text.trim() ||
    item.text.length > 50000 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(item.text)
  )
    throw new Error('Use a nonempty plain-text message.')
  if (
    !(item.pdf instanceof Uint8Array) ||
    item.pdf.length > 20000000 ||
    Buffer.from(item.pdf.slice(0, 5)).toString() !== '%PDF-'
  )
    throw new Error('Check the attached PDF. Email attachments are limited to 20 MB.')
  if (typeof item.filename !== 'string' || !/^[^\\/:\x00-\x1f\x7f]{1,160}\.pdf$/i.test(item.filename))
    throw new Error('Invalid PDF filename.')
  return {
    from,
    to: item.to,
    subject: item.subject,
    text: item.text,
    attachments: [
      {
        filename: item.filename,
        content: Buffer.from(item.pdf),
        contentType: 'application/pdf',
      },
    ],
  }
}
async function smtp(s, item, create = nodemailer.createTransport) {
  const options = smtpSettings(s)
  const message = item ? compose(s.from, item) : null
  const transport = create(options)
  try {
    if (!message) {
      await transport.verify()
      return
    }
    const result = await transport.sendMail(message)
    if (
      !Array.isArray(result.accepted) ||
      result.accepted.length !== 1 ||
      typeof result.accepted[0] !== 'string' ||
      result.accepted[0].toLowerCase() !== message.to.toLowerCase() ||
      result.rejected?.length ||
      result.pending?.length
    )
      throw new Error('Server did not confirm delivery.')
    return String(result.messageId || 'accepted')
  } catch (error) {
    const reason =
      error.code === 'EAUTH'
        ? 'School sign-in was refused. Check SMTP access with IT.'
        : error.code === 'ENOTFOUND'
          ? 'Server not found. Check the hostname and network.'
          : error.code === 'ETIMEDOUT'
            ? 'Server timed out. Check the port and encryption.'
            : error.code === 'EENVELOPE'
              ? 'Server refused a sender or recipient.'
              : 'The SMTP operation failed. Check the account and TLS settings.'
    throw new Error(
      reason +
        (Number.isInteger(error.responseCode) && error.responseCode >= 100 && error.responseCode <= 599
          ? ' SMTP ' + error.responseCode + '.'
          : '')
    )
  } finally {
    transport.close()
  }
}
module.exports = { smtp, compose, smtpSettings }
