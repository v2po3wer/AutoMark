import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  ArrowRight,
  Award,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileCheck2,
  FileText,
  LockKeyhole,
  MessageSquareText,
  MailOpen,
  Printer,
  Send,
  ShieldCheck,
  TicketCheck,
} from 'lucide-react'
import { zipSync } from 'fflate'
import { markMilestone } from '../core/library'
import { verificationAdvice } from '../verification/advice'
import { directory, type Contact } from '../delivery/directory'
import { readPackets } from '../delivery/provenance'
import { Communications, ContactFlag, Pager, Records } from '../delivery/Communications'
import { TemplateEditor, defaultTemplate } from '../delivery/TemplateEditor'
import { RunOptions, AttachmentAudit, FinalMailCheck } from '../delivery/RunOptions'
import { plainPrint, preparePrintRun } from '../delivery/printRun'
import {
  type Campaign,
  type Prepared,
  assertCurrent,
  checkAudience,
  prepareDirect,
  prepareDraft,
  singlePacket,
  sizeText,
  verifyPrepared,
} from '../delivery/mailRun'
import { jobTitle, recordJob, emptyCommunications, type Job } from '../delivery/preferences'
import { Generator } from '../address/Generator'
import { currentBatch, forDelivery, type ReviewedBatch } from '../address/rule'
import { DispatchPanel } from '../delivery/DispatchPanel'
import {
  messageErrors,
  packetContents,
  packets,
  pendingMessages,
  releaseChecks,
  schoolGroup,
  wasAccepted,
} from '../delivery/dispatch'
import { filename, type MailSettings } from '../core/io'
import { pdfPreview } from '../core/render'
import type { Project, Result } from '../core/types'
import { documentCount, validMailbox, personalName, sampleAddress } from '../core/mail'
import { getPrintWarnings, renderBundle, type Kind } from '../print'
import {
  Empty,
  Header,
  Labeled,
  Modal,
  NoticeBox,
  Numeric,
  PaperTabs,
  SearchBox,
  Tabs,
  errorText,
  useDesk,
  useDirty,
  type Workspace,
} from './common'
import './delivery.css'

const acceptedCount = (n: number) => n + (n === 1 ? ' accepted message' : ' accepted messages')
const documents = [
  { id: 'report', label: 'Score report', icon: FileText },
  { id: 'script', label: 'Marked script', icon: FileCheck2 },
  { id: 'certificate', label: 'Certificate', icon: Award },
  { id: 'invitation', label: 'Invitation', icon: TicketCheck },
] as const
const stages = [
  ['print', 'Print & save'],
  ['email', 'Email'],
] as const
const blank: MailSettings = {
  from: '',
  host: '',
  port: 587,
  secure: false,
  user: '',
  auth: 'password',
  secret: '',
}
function SMTP({
  settings,
  set,
  check,
  checked,
}: {
  settings: MailSettings
  set: (s: MailSettings) => void
  check: () => void
  checked: boolean
}) {
  const patch = (change: Partial<MailSettings>) => set({ ...settings, ...change })
  return (
    <div className="card padded stack">
      <div>
        <h2>School email connection</h2>
        <p>
          Use an approved SMTP server. Ask IT for the host, TLS port, sign-in method and permission to send
          from this address.
        </p>
      </div>
      <div className="two">
        <Labeled label="SMTP host">
          <input
            value={settings.host}
            autoComplete="off"
            className="input"
            placeholder="smtp.example.org"
            onChange={(e) => patch({ host: e.target.value.trim() })}
          />
        </Labeled>
        <Labeled label="Encryption">
          <select
            className="input"
            value={settings.secure ? 'tls' : 'starttls'}
            onChange={(e) =>
              patch({ secure: e.target.value === 'tls', port: e.target.value === 'tls' ? 465 : 587 })
            }
          >
            <option value="starttls">STARTTLS required</option>
            <option value="tls">TLS on connect</option>
          </select>
        </Labeled>
      </div>
      <div className="two">
        <Labeled label="Port">
          <Numeric value={settings.port} min={1} max={65535} step={1} onNumber={(port) => patch({ port })} />
        </Labeled>
        <Labeled label="Sign-in method">
          <select
            className="input"
            value={settings.auth}
            onChange={(e) => patch({ auth: e.target.value as MailSettings['auth'], secret: '' })}
          >
            <option value="password">App password</option>
            <option value="token">OAuth access token</option>
            <option value="relay">School-managed relay</option>
          </select>
        </Labeled>
      </div>
      {settings.auth !== 'relay' && (
        <div className="two">
          <Labeled label="Username">
            <input
              className="input"
              placeholder="Same as sender"
              autoComplete="off"
              value={settings.user}
              onChange={(e) => patch({ user: e.target.value })}
            />
          </Labeled>
          <Labeled label={settings.auth === 'password' ? 'App password' : 'Current SMTP OAuth token'}>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={settings.secret}
              onChange={(e) => patch({ secret: e.target.value })}
            />
          </Labeled>
        </div>
      )}
      <div className="split wrap">
        <small>
          <LockKeyhole size={13} /> Credentials are cleared when you leave this page.
        </small>
        <button
          className="btn small"
          disabled={
            !settings.host ||
            !validMailbox(settings.from) ||
            sampleAddress(settings.from) ||
            (settings.auth !== 'relay' && !settings.secret)
          }
          onClick={check}
        >
          <ShieldCheck />
          {checked ? 'Connection verified' : 'Check connection'}
        </button>
      </div>
    </div>
  )
}
async function savePrepared(
  desk: Workspace,
  name: string,
  bytes: Uint8Array,
  kind: Job['kind'],
  rows: Result[],
  documents: number
) {
  const { current, project, save, update, flush } = desk
  assertCurrent(project, current())
  if (!(await save(name, bytes))) return
  const latest = current()
  if (latest.id !== project.id)
    throw new Error('The file was saved but its preparation record could not be added.')
  const job: Job = {
    at: new Date().toISOString(),
    kind,
    count: rows.length,
    documents,
    bytes: bytes.length,
    ids: rows.map((r) => r.script.id),
  }
  const communications = recordJob(latest.communications || emptyCommunications, job)
  update(
    { communications },
    'Prepared ' +
      rows.length +
      (rows.length === 1 ? ' personal packet · ' : ' personal packets · ') +
      jobTitle[kind] +
      '.',
    false
  )
  if (current().communications !== communications)
    throw new Error('The file was saved but its preparation record could not be added.')
  await flush()
}

function RecipientPreview({
  row,
  plan,
  close,
  supplied,
}: {
  row: Result
  plan: Campaign
  close: () => void
  supplied?: Prepared
}) {
  const desk = useDesk()
  const { project, run, flush, current, saveFailed } = desk
  const [page, setPage] = useState(0),
    [error, setError] = useState('')
  const [document, setDocument] = useState<{ pdf: Uint8Array; pages: number }>()
  const [image, show] = useState<{ page: number; url: string }>()
  const advice = verificationAdvice(project)
  useEffect(() => {
    let live = true
    const operation = supplied
      ? readPackets(supplied.item.pdf, [row.script.id]).then(({ pages }) => ({
          pdf: supplied.item.pdf,
          pages,
        }))
      : singlePacket(plan, row)
    void operation
      .then((result) => {
        if (live) setDocument(result)
      })
      .catch((e) => {
        if (live) setError(errorText(e))
      })
    return () => {
      live = false
    }
  }, [plan, row, supplied])
  useEffect(() => {
    if (!document) return
    let live = true
    void pdfPreview(document.pdf, page + 1, 1050)
      .then((url) => {
        if (live) show({ page, url })
      })
      .catch((e) => {
        if (live) setError(errorText(e))
      })
    return () => {
      live = false
    }
  }, [page, document])
  return (
    <Modal
      title={row.student + ' · Document preview'}
      width={820}
      onClose={close}
      actions={
        <>
          <div className="grow row gap8">
            <button
              className="icon-btn"
              disabled={!page}
              title="Previous page"
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft />
            </button>
            {document ? page + 1 + ' / ' + document.pages : '…'}
            <button
              className="icon-btn"
              disabled={!document || page + 1 >= document.pages}
              title="Next page"
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight />
            </button>
            {document && <small>{sizeText(document.pdf.byteLength)} · Owner checked</small>}
          </div>
          {!supplied &&
            project.confirmed &&
            document &&
            !advice.block &&
            !saveFailed &&
            !error &&
            plan.project === project && (
              <button
                className="btn primary"
                onClick={() => {
                  close()
                  void run('Saving document', async () => {
                    await flush()
                    assertCurrent(plan.project, current())
                    await markMilestone(
                      project,
                      plan.kinds.includes('certificate')
                        ? 'Before regenerating certificates'
                        : 'Before exporting a personal document'
                    )
                    assertCurrent(plan.project, current())
                    await savePrepared(
                      desk,
                      personalName(row),
                      document.pdf,
                      'files',
                      [row],
                      documentCount(row, plan.kinds)
                    )
                  })
                }}
              >
                <Download /> Save PDF
              </button>
            )}
        </>
      }
    >
      {supplied && (
        <div className="email-proof stack tight">
          <small>To {supplied.item.to}</small>
          <b>{supplied.item.subject}</b>
          <p>{supplied.item.text}</p>
        </div>
      )}
      {error ? (
        <NoticeBox type="warn">{error}</NoticeBox>
      ) : image?.page === page ? (
        <img src={image.url} alt={'Preview page ' + (page + 1)} className="full-sheet" />
      ) : (
        <p>Preparing preview…</p>
      )}
    </Modal>
  )
}

export default function Delivery() {
  const desk = useDesk()
  const { project: p, results, go, run, notify, update, flush, current, saveFailed } = desk
  const [tab, setTab] = useState<'print' | 'email'>('print')
  const [paper, choose] = useState('')
  const [search, query] = useState(''),
    [group, filter] = useState('')
  const [kinds, include] = useState<Kind[]>(['report', 'certificate', 'invitation'])
  const [omit, omitIds] = useState(new Set<string>())
  const [order, sort] = useState('rank')
  const [recipientIndex, selectPage] = useState(0)
  const [options, setOptions] = useState(plainPrint)
  const [preview, show] = useState<{ row: Result; plan: Campaign; supplied?: Prepared }>()
  const [settings, configure] = useState<MailSettings>(blank)
  const [direct, setDirect] = useState(false)
  const [verified, verify] = useState(false)
  const savedTemplate = p.communications?.template || defaultTemplate
  const [template, edit] = useState(savedTemplate)
  const { subject, body } = template
  const changed = subject !== savedTemplate.subject || body !== savedTemplate.body
  useDirty(changed)
  const [resend, again] = useState(false)
  const [confirm, ask] = useState<{
    project: Project
    items: Prepared[]
    rows: Result[]
    plan: Campaign
    account: MailSettings
  }>()
  const releaseLock = useRef(false)
  const [failure, setFailure] = useState('')
  const [selectedSample, personalise] = useState('')
  const [checkedSelection, acknowledge] = useState('')
  const preset = p.preset
  const email = tab === 'email'
  const advice = useMemo(() => verificationAdvice(p), [p])
  const [reviewed, setReviewed] = useState<ReviewedBatch>()
  const batch = currentBatch(p, results, reviewed)
  const recipients = useMemo(() => forDelivery(results, email ? batch : undefined), [results, email, batch])
  const contacts = useMemo(
    () => (email ? directory(p, recipients, batch?.addresses) : new Map<string, Contact>()),
    [p, recipients, email, batch]
  )
  const available = useMemo(
    () => (email ? recipients.filter((r) => !contacts.get(r.script.id)?.excluded) : recipients),
    [email, recipients, contacts]
  )
  const campaign = useMemo(
    () => ({ project: p, contacts, all: results, kinds, subject, body }),
    [p, contacts, results, kinds, subject, body]
  )
  const plan = useMemo(
    () =>
      packets(available, {
        paper,
        group,
        search,
        kinds,
        omit,
        order,
        awardOrder: preset.awards.map((a) => a.id),
      }),
    [available, paper, group, search, kinds, omit, order, preset.awards]
  )
  const { rows, applicable, chosen } = plan
  const recipientPage = Math.max(0, Math.min(recipientIndex, Math.ceil(applicable.length / 50) - 1))
  useEffect(() => {
    selectPage(0)
  }, [search, group, paper, order, kinds, email])
  const checks = useMemo(
    () => releaseChecks(preset, chosen, recipients, kinds, email, p.roster, contacts),
    [preset, chosen, recipients, kinds, email, p.roster, contacts]
  )
  const checking = useDeferredValue(template)
  const editing = checking !== template
  const errors = useMemo(
    () =>
      email ? messageErrors(preset, chosen, checking.subject, checking.body) : new Map<string, string>(),
    [email, preset, chosen, checking]
  )
  const { live, skipped, problems, liveError } = useMemo(
    () => pendingMessages(chosen, checks.problems, errors, p.sent, resend),
    [chosen, checks.problems, errors, p.sent, resend]
  )
  const warnings = useMemo(
    () => (live.length === chosen.length ? checks.warnings : getPrintWarnings(preset, kinds, live)),
    [live, chosen, checks.warnings, preset, kinds]
  )
  const filtered = !!(search.trim() || paper || group)
  function clearFilters() {
    choose('')
    filter('')
    query('')
  }
  function toggleAll(selected: boolean) {
    const next = new Set(omit)
    for (const r of applicable)
      if (selected) next.delete(r.script.id)
      else next.add(r.script.id)
    omitIds(next)
  }
  function recover() {
    if (plan.empty === 'filters') clearFilters()
    else if (plan.empty === 'omitted') toggleAll(true)
    else if (!kinds.includes('report')) include(['report', ...kinds])
  }
  // Acknowledgement covers only this set of pupils and missing event details.
  const warningKey = warnings.length ? JSON.stringify([warnings, live.map((r) => r.script.id), kinds]) : ''
  const accepted = !!warningKey && checkedSelection === warningKey
  const noDestination = chosen.filter((r) => !contacts.get(r.script.id)?.draftTo).length
  const allowRelease = p.confirmed && !advice.block && !saveFailed
  const sendReady =
    email &&
    direct &&
    !!window.desktop &&
    !p.sample &&
    verified &&
    !editing &&
    !problems.length &&
    !liveError &&
    validMailbox(settings.from) &&
    !sampleAddress(settings.from) &&
    live.length > 0 &&
    allowRelease &&
    (!warnings.length || accepted)
  const draftsReady =
    allowRelease &&
    !!chosen.length &&
    !editing &&
    !errors.size &&
    !checks.invalid &&
    (!settings.from || validMailbox(settings.from))
  const canConfirm =
    !!confirm &&
    sendReady &&
    confirm.project === p &&
    confirm.plan === campaign &&
    confirm.rows === live &&
    confirm.account === settings

  function setSettings(s: MailSettings) {
    verify(false)
    configure(s)
  }
  function clearCredentials() {
    setDirect(false)
    verify(false)
    configure({ ...blank, from: settings.from })
    ask(undefined)
    again(false)
    acknowledge('')
  }
  function testConnection() {
    if (!direct || p.sample || !window.desktop) return
    void run('Checking school SMTP settings', async () => {
      await window.desktop!.verify(settings)
      verify(true)
      notify('Connection verified. No message was sent.')
    })
  }
  async function beforeExport(label: string) {
    await flush()
    assertCurrent(p, current())
    if (advice.block) throw new Error(advice.block)
    await markMilestone(p, label)
    assertCurrent(p, current())
  }
  function checkSend() {
    if (!sendReady || releaseLock.current) return
    setFailure('')
    void run('Checking documents before sending', async (progress) => {
      await beforeExport(
        kinds.includes('certificate')
          ? 'Before regenerating certificates'
          : 'Before preparing personal email attachments'
      )
      const items = await prepareDirect(
        campaign,
        live,
        (n) => progress('Checking recipient ' + n + ' of ' + live.length),
        current
      )
      ask({ project: p, items, rows: live, plan: campaign, account: settings })
    })
  }
  function send() {
    if (!confirm || !canConfirm || !window.desktop || releaseLock.current) return
    releaseLock.current = true
    ask(undefined)
    setFailure('')
    void run('Sending individual messages', async (progress) => {
      try {
        await flush()
        assertCurrent(p, current())
        await verifyPrepared(campaign, live, confirm.items)
        let expected = p
        for (const [i, { row, item }] of confirm.items.entries()) {
          progress(i + 1 + ' of ' + live.length + ' · ' + row.student)
          assertCurrent(expected, current())
          try {
            await window.desktop!.deliver(settings, item)
          } catch (e) {
            setFailure(
              'Stopped at ' +
                row.student +
                ' after ' +
                acceptedCount(i) +
                '. ' +
                errorText(e) +
                ' Check the server’s sent log before retrying.'
            )
            return
          }
          const latest = current()
          const changed = latest !== expected
          try {
            if (latest.id !== p.id) throw new Error('The project changed.')
            const sent = { ...latest.sent, [row.script.id]: new Date().toISOString() }
            update({ sent }, 'SMTP accepted the message for script ' + row.script.id + '.', false)
            expected = current()
            if (expected.sent !== sent) throw new Error('Record could not be added.')
            await flush()
          } catch {
            setFailure(
              'Stopped after ' +
                acceptedCount(i + 1) +
                '. The server accepted the message for ' +
                row.student +
                ' but the local record could not be saved. Export a project backup and check the server log before retrying.'
            )
            return
          }
          if (changed) {
            setFailure(
              'The project changed after ' +
                acceptedCount(i + 1) +
                '. Check results and the delivery record before continuing.'
            )
            return
          }
        }
        notify(
          'School server accepted ' +
            live.length +
            (live.length === 1 ? ' individual message.' : ' individual messages.')
        )
      } finally {
        releaseLock.current = false
        again(false)
      }
    })
  }
  function exportBatch(mode: 'combined' | 'separate' | 'drafts') {
    if (!allowRelease || !chosen.length || (mode === 'drafts' && !draftsReady)) return
    void run(mode === 'drafts' ? 'Preparing offline drafts' : 'Preparing PDF documents', async (progress) => {
      await beforeExport(
        kinds.includes('certificate')
          ? 'Before regenerating certificates'
          : 'Before preparing personal documents'
      )
      const label = filename(
        [p.name, preset.papers.find((r) => r.id === paper)?.code].filter(Boolean).join(' ')
      ).slice(0, 83)
      const tick = (i: number, n: number) => progress('Pupil ' + i + ' of ' + n)
      const saveJob = (file: string, bytes: Uint8Array, kind: Job['kind']) =>
        savePrepared(desk, file, bytes, kind, chosen, plan.total)
      if (mode === 'combined') {
        const data = await renderBundle(preset, chosen, results, kinds, tick)
        progress('Checking page order and preparing the print run…')
        await saveJob(
          label + ' print run.pdf',
          await preparePrintRun(data, preset, chosen, kinds, order, options),
          'print'
        )
        return
      }
      if (mode === 'drafts') checkAudience(campaign, chosen, false)
      const entries: Record<string, Uint8Array> = {}
      let size = 0
      for (const [i, r] of chosen.entries()) {
        assertCurrent(p, current())
        tick(i + 1, chosen.length)
        const item =
          mode === 'drafts'
            ? await prepareDraft(campaign, r, settings.from)
            : (await singlePacket(campaign, r)).pdf
        const base = personalName(r)
        const file = mode === 'drafts' ? base.replace(/\.pdf$/, '.eml') : base
        entries[String(i + 1).padStart(Math.max(3, String(chosen.length).length), '0') + ' ' + file] = item
        size += item.length
        if (size > 600_000_000)
          throw new Error('This selection exceeds 600 MB. Export each paper separately.')
        if (i % 2 === 0) await new Promise((r) => setTimeout(r, 0))
      }
      progress('Building ZIP file…')
      await saveJob(
        label + (mode === 'drafts' ? ' drafts.zip' : ' pupil PDFs.zip'),
        zipSync(entries, { level: mode === 'drafts' ? 2 : 0 }),
        mode === 'drafts' ? 'drafts' : 'files'
      )
    })
  }
  if (!results.length)
    return (
      <>
        <Header />
        <Empty
          icon={<Printer />}
          heading="No scored scripts yet"
          text="Import scans or enter marks, then approve flagged responses to prepare personal documents."
        >
          <button className="btn" onClick={() => go('marking')}>
            Enter marks
          </button>
          <button className="btn primary" onClick={() => go(p.scripts.length ? 'review' : 'scan')}>
            Start marking
          </button>
        </Empty>
      </>
    )
  const panel = (
    <DispatchPanel
      plan={plan}
      checks={checks}
      email={email}
      allHeld={email && !available.length}
      paused={!allowRelease}
      checkMessage={email && (errors.size > 0 || (!!settings.from && !validMailbox(settings.from)))}
      kinds={kinds}
      order={order}
      sort={sort}
      exclude={(id) => omitIds(new Set(omit).add(id))}
      recover={recover}
    >
      {!email ? (
        <>
          <small>
            Each pupil’s documents stay together.{' '}
            {options.duplex
              ? 'Check your printer is set to print on both sides.'
              : 'Print single-sided to keep each pupil’s results private.'}{' '}
            Use actual size.
          </small>
          <RunOptions chosen={chosen} order={order} options={options} change={setOptions} />
          <button
            className="btn primary"
            disabled={!allowRelease || !chosen.length}
            onClick={() => exportBatch('combined')}
          >
            <Download /> Save combined PDF
          </button>
          <button
            className="btn"
            disabled={!allowRelease || !chosen.length}
            onClick={() => exportBatch('separate')}
          >
            <Archive /> Separate PDFs in ZIP
          </button>
        </>
      ) : (
        !!chosen.length && (
          <small>
            Each draft includes one PDF.{' '}
            {skipped > 0 && (
              <>
                Direct sending skips {skipped} previously accepted {skipped === 1 ? 'message' : 'messages'}.
                The draft ZIP includes all {chosen.length} selected {chosen.length === 1 ? 'pupil' : 'pupils'}
                .
              </>
            )}
          </small>
        )
      )}
    </DispatchPanel>
  )
  return (
    <div className="delivery">
      <Header sub="Choose documents, check the recipients and prepare one packet per pupil.">
        <button className="btn" onClick={() => go('studio')}>
          Design studio
        </button>
        <button className="btn" onClick={() => go('designs')}>
          Document designs <ArrowRight />
        </button>
      </Header>
      {!p.confirmed && (
        <NoticeBox
          type="warn"
          action={
            <button className="link" onClick={() => go('awards')}>
              Check awards
            </button>
          }
        >
          You can preview now. Confirm results in Awards &amp; rounds to enable export and sending.
        </NoticeBox>
      )}
      {(advice.block || advice.warn) && (
        <NoticeBox
          type={advice.block ? 'warn' : 'info'}
          action={
            <button className="link" onClick={() => go('verification', undefined, advice.tab)}>
              Verification
            </button>
          }
        >
          {advice.block || advice.warn}
          {advice.block && ' Exports and sending are paused.'}
        </NoticeBox>
      )}
      <div className="split wrap delivery-nav">
        <Tabs
          value={tab}
          onChange={(v) => {
            if (v !== tab) clearCredentials()
            setTab(v)
          }}
          list={stages}
        />
        <PaperTabs papers={preset.papers} value={paper} onChange={choose} />
      </div>
      {email && (
        <Communications
          contacts={contacts}
          onChange={() => {
            acknowledge('')
            again(false)
          }}
        />
      )}
      {email && (
        <Generator
          batch={batch}
          change={(next) => {
            setReviewed(next)
            acknowledge('')
            again(false)
          }}
        />
      )}
      <div className={email ? 'delivery-grid email-delivery' : 'delivery-grid'}>
        <div className="stack">
          <div className="card padded stack">
            <h2>Documents to include</h2>
            <div className="doc-checks">
              {documents.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  className={kinds.includes(id) ? 'active' : ''}
                  aria-pressed={kinds.includes(id)}
                  onClick={() => {
                    acknowledge('')
                    include(kinds.includes(id) ? kinds.filter((k) => k !== id) : [...kinds, id])
                  }}
                >
                  <Icon size={19} />
                  <span className="grow">{label}</span>
                  <b>{plan.counts[id]}</b>
                </button>
              ))}
            </div>
            <small>
              Counts follow your filters and ticked pupils. Certificates and invitations go only to
              qualifiers. Marked scripts include the scan or a manual transcript.
            </small>
          </div>
          <div className="card delivery-recipients">
            <div className="card-top wrap">
              <h2>Recipients</h2>
              <b>
                {chosen.length} of {applicable.length} selected
              </b>
            </div>
            <div className="release-filters">
              <SearchBox value={search} onChange={query} placeholder="Name, code or group" />
              <select
                className="input compact"
                aria-label="Filter by award or round"
                value={group}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">All recipients</option>
                {[...preset.awards, ...preset.rounds].map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            {(filtered || rows.length !== applicable.length) && (
              <div className="split wrap release-scope">
                <small>
                  {rows.length} of {results.length} match
                  {rows.length !== applicable.length &&
                    ' · ' + (rows.length - applicable.length) + ' without selected documents'}
                </small>
                {filtered && plan.empty !== 'filters' && (
                  <button className="link" onClick={clearFilters}>
                    Clear filters
                  </button>
                )}
              </div>
            )}
            {email && available.length < results.length && (
              <div className="release-scope">
                <small>
                  {results.length - available.length} excluded from email across this project. Use Manage
                  exclusions above to restore them.
                </small>
              </div>
            )}
            <div className="delivery-rows">
              <div className="split row-all">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!!applicable.length && chosen.length === applicable.length}
                    disabled={!applicable.length}
                    ref={(node) => {
                      if (node) node.indeterminate = chosen.length > 0 && chosen.length < applicable.length
                    }}
                    onChange={(e) => toggleAll(e.target.checked)}
                  />{' '}
                  All matching pupils
                </label>
                <small>Documents · Preview</small>
              </div>
              {applicable.slice(recipientPage * 50, (recipientPage + 1) * 50).map((r) => (
                <div key={r.script.id} className="delivery-person">
                  <label className="check grow">
                    <input
                      type="checkbox"
                      aria-label={r.student}
                      checked={!omit.has(r.script.id)}
                      onChange={(e) => {
                        const next = new Set(omit)
                        if (e.target.checked) next.delete(r.script.id)
                        else next.add(r.script.id)
                        omitIds(next)
                      }}
                    />
                    <span className="grow">
                      <b className="truncate">{r.student}</b>
                      <small className="truncate">
                        {[
                          r.paper.code,
                          checks.checks.get(r.script.id)?.identity && 'Ref ' + r.script.id.slice(0, 8),
                          schoolGroup(r, order),
                          email ? r.script.email || 'No address' : packetContents(r, kinds),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                      {email && <ContactFlag contact={contacts.get(r.script.id)} />}
                    </span>
                  </label>
                  {email && !omit.has(r.script.id) && (
                    <button
                      className="icon-btn"
                      title="Show personal message"
                      aria-label={'Show message for ' + r.student}
                      onClick={() => {
                        personalise(r.script.id)
                        document.querySelector('.delivery .email-proof')?.scrollIntoView({ block: 'center' })
                      }}
                    >
                      <MessageSquareText />
                    </button>
                  )}
                  <span className="packet-size" title={packetContents(r, kinds)}>
                    {documentCount(r, kinds)}
                  </span>
                  {email && wasAccepted(p.sent, r.script.id) && (
                    <span className="pill reviewed" title={p.sent[r.script.id]}>
                      Accepted
                    </span>
                  )}
                  <button
                    className="icon-btn"
                    title="Preview PDF"
                    aria-label={'Preview ' + r.student}
                    onClick={() => show({ row: r, plan: campaign })}
                  >
                    <Eye />
                  </button>
                </div>
              ))}
              {!applicable.length && (
                <div className="padded muted">No matching pupils with these documents.</div>
              )}
            </div>
            {applicable.length > 50 && (
              <div className="card-bottom">
                <small>Selections include every matching page.</small>
                <Pager count={applicable.length} page={recipientPage} change={selectPage} />
              </div>
            )}
          </div>
        </div>
        {!email ? (
          <div className="stack release-actions">
            {panel}
            <Records />
          </div>
        ) : (
          <div className="stack">
            {panel}
            <div className="card padded stack">
              <TemplateEditor
                campaign={campaign}
                chosen={chosen}
                errors={errors}
                from={settings.from}
                selected={selectedSample}
                select={personalise}
                preview={(row) => show({ row, plan: campaign })}
                setFrom={(from) => setSettings({ ...settings, from })}
                edit={edit}
                changed={changed}
                pending={editing}
              />
              {!!checks.invalid && (
                <small className="error">Correct or deselect invalid addresses before saving drafts.</small>
              )}
              {!!noDestination && (
                <small className="gold">
                  {noDestination} {noDestination === 1 ? 'draft has' : 'drafts have'} a blank recipient. Check
                  each missing, shared or conflicting address individually before sharing.
                </small>
              )}
              <AttachmentAudit plan={campaign} chosen={chosen} />
              <button className="btn" disabled={!draftsReady} onClick={() => exportBatch('drafts')}>
                <MailOpen /> Save {chosen.length} {chosen.length === 1 ? 'draft' : 'drafts'} in ZIP
              </button>
              <small>
                Drafts are .eml files. Review each one before sending in a compatible school mail client.
              </small>
            </div>
            {p.sample || !window.desktop ? (
              <NoticeBox type="info">
                {p.sample
                  ? 'Live email is disabled for demo projects.'
                  : 'Direct SMTP requires the AutoMark desktop app.'}
              </NoticeBox>
            ) : (
              <>
                <div className="card padded stack tight">
                  <h3>{direct ? 'Direct sending selected' : 'Drafts only'}</h3>
                  <p>
                    Drafts never contact a mail server. Enable direct sending only with approval from your
                    organisation. Login details clear when you switch back to drafts.
                  </p>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={direct}
                      onChange={(e) => (e.target.checked ? setDirect(true) : clearCredentials())}
                    />
                    Enable school SMTP for this visit
                  </label>
                </div>
                {direct && (
                  <>
                    <SMTP settings={settings} set={setSettings} check={testConnection} checked={verified} />
                    <div className="card padded stack">
                      <h2>Send from school</h2>
                      <p>
                        Each pupil receives a separate message and one PDF containing their selected
                        documents.
                      </p>
                      <small>
                        {live.length} of {chosen.length} selected for direct sending.{' '}
                        {skipped > 0 && skipped + ' already accepted and skipped.'}
                      </small>
                      {!!Object.keys(p.sent).length && (
                        <label className="check">
                          <input type="checkbox" checked={resend} onChange={(e) => again(e.target.checked)} />{' '}
                          Include previously accepted messages
                        </label>
                      )}
                      {!!chosen.length && !live.length && (
                        <NoticeBox>
                          All selected messages were already accepted by the school server.
                        </NoticeBox>
                      )}
                      {!!problems.length && (
                        <NoticeBox type="warn">
                          {problems.length} {problems.length === 1 ? 'address check' : 'address checks'}{' '}
                          failed.{' '}
                          {problems
                            .slice(0, 3)
                            .map(({ row, issue }) => row.student + ' · ' + issue)
                            .join('. ')}
                          . Check the addresses or deselect these pupils. Repeated addresses are checked
                          across all papers and the register.
                        </NoticeBox>
                      )}
                      {!!warnings.length && (
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={accepted}
                            onChange={(e) => acknowledge(e.target.checked ? warningKey : '')}
                          />{' '}
                          I have checked the missing event details.
                        </label>
                      )}
                      {liveError && (
                        <small className="error">Correct the message fields before sending.</small>
                      )}
                      {failure && <NoticeBox type="warn">{failure}</NoticeBox>}
                      <button className="btn primary" disabled={!sendReady} onClick={checkSend}>
                        <Send /> Check {live.length} {live.length === 1 ? 'message' : 'messages'}
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
            <Records />
          </div>
        )}
      </div>
      {confirm && (
        <FinalMailCheck
          items={confirm.items}
          from={settings.from}
          host={settings.host}
          warnings={warnings}
          active={canConfirm}
          preview={(supplied) => show({ row: supplied.row, plan: confirm.plan, supplied })}
          confirm={send}
          cancel={() => ask(undefined)}
        />
      )}
      {preview && <RecipientPreview {...preview} close={() => show(undefined)} />}
    </div>
  )
}
