import { useMemo, useState } from 'react'
import { FileCheck2, ShieldCheck } from 'lucide-react'
import { type Result } from '../core/types'
import { useDesk, Modal, NoticeBox, SearchBox } from '../ui/common'
import { sections } from './dispatch'
import { type PrintOptions, coverPages } from './printRun'
import { assertCurrent, singlePacket, sizeText, attachmentMax, type Campaign, type Prepared } from './mailRun'
import { Pager } from './Communications'

export function RunOptions({
  chosen,
  order,
  options,
  change,
}: {
  chosen: Result[]
  order: string
  options: PrintOptions
  change: (s: PrintOptions) => void
}) {
  const groups = useMemo(() => sections(chosen, order), [chosen, order])
  const n = coverPages(groups, options.cover)
  return (
    <details className="com-options">
      <summary>
        Combined print options{n ? ' · ' + n + (n === 1 ? ' extra staff page' : ' extra staff pages') : ''}
        {options.duplex ? ' · Duplex' : ''}
      </summary>
      <div className="stack tight">
        <label className="field">
          <span>Staff pages</span>
          <select
            className="input"
            value={options.cover}
            onChange={(e) => change({ ...options, cover: e.target.value as PrintOptions['cover'] })}
          >
            <option value="none">No dividers</option>
            <option value="divider">Divider per group</option>
            <option value="checklist">Handout checklist per group</option>
          </select>
        </label>
        {!!n && (
          <small>
            Packet order creates {groups.length} {groups.length === 1 ? 'group' : 'groups'}. Remove all staff
            pages before distribution.
          </small>
        )}
        {!!n && (
          <div className="com-log">
            {groups.slice(0, 5).map((g) => (
              <small key={g.start}>
                {g.label} · {g.count} {g.count === 1 ? 'packet' : 'packets'}
              </small>
            ))}
            {groups.length > 5 && <small>+ {groups.length - 5} more groups</small>}
          </div>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={options.duplex}
            onChange={(e) => change({ ...options, duplex: e.target.checked })}
          />
          Start each packet on a new sheet for duplex printing
        </label>
        <small>These settings affect only the combined PDF. Staff pages never enter emails.</small>
      </div>
    </details>
  )
}

export function AttachmentAudit({ plan, chosen }: { plan: Campaign; chosen: Result[] }) {
  const { project, current, run } = useDesk()
  const [summary, setSummary] = useState<{ rows: Result[]; total: number; largest: number; excess: number }>()
  function measure() {
    setSummary(undefined)
    void run('Checking attachments', async (progress) => {
      let largest = 0,
        total = 0,
        excess = 0
      for (const [i, r] of chosen.entries()) {
        assertCurrent(project, current())
        progress('Checking packet ' + (i + 1) + ' of ' + chosen.length)
        const { pdf } = await singlePacket(plan, r)
        largest = Math.max(largest, pdf.length)
        total += pdf.length
        if (pdf.length > attachmentMax) excess++
        if (i % 3 === 2) await new Promise((resolve) => setTimeout(resolve, 0))
      }
      assertCurrent(project, current())
      setSummary({ rows: chosen, total, largest, excess })
    })
  }
  return (
    <div className="stack tight com-audit">
      <button className="btn" disabled={!project.confirmed || !chosen.length} onClick={measure}>
        <FileCheck2 />
        Check PDF sizes and owners
      </button>
      {summary?.rows === chosen ? (
        <>
          <small className="accent">
            {chosen.length === 1
              ? 'Checked 1 personal PDF.'
              : 'Checked all ' + chosen.length + ' personal PDFs.'}{' '}
            {sizeText(summary.total)} total · {sizeText(summary.largest)} largest. Encoded attachments
            approximately {sizeText(Math.round(summary.total * 1.37))}.
          </small>
          {!!summary.excess && (
            <small className="error">{summary.excess} over the direct email limit of 20 MB.</small>
          )}
        </>
      ) : (
        <small>Build and check every attachment locally. This can take a while. Nothing is sent.</small>
      )}
    </div>
  )
}

export function FinalMailCheck({
  items,
  from,
  host,
  warnings,
  active,
  preview,
  confirm,
  cancel,
}: {
  items: Prepared[]
  from: string
  host: string
  warnings: string[]
  active: boolean
  preview: (p: Prepared) => void
  confirm: () => void
  cancel: () => void
}) {
  const [authority, permit] = useState(false)
  const [checked, approve] = useState(false)
  const [page, index] = useState(0),
    [query, search] = useState('')
  const count = items.length
  const list = items.filter((p) =>
    [p.row.student, p.row.paper.code, p.item.to, p.item.filename]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase().trim())
  )
  return (
    <Modal
      title={count === 1 ? 'Send 1 individual email?' : 'Send ' + count + ' individual emails?'}
      onClose={cancel}
      width={865}
      actions={
        <>
          <button className="btn" onClick={cancel}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!authority || !checked || !active || !count}
            onClick={confirm}
          >
            Send {count} now
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="com-summary-proof">
          <ShieldCheck size={21} />
          <div>
            <b>
              {count} individual {count === 1 ? 'PDF' : 'PDFs'} checked ·{' '}
              {sizeText(items.reduce((n, p) => n + p.item.pdf.length, 0))} total
            </b>
            <p>
              From {from} through {host}. Click a filename to inspect the exact attachment. No message has
              been sent yet.
            </p>
          </div>
        </div>
        {!active && (
          <NoticeBox type="warn">The selection or project changed. Cancel and check again.</NoticeBox>
        )}
        {!!warnings.length && <NoticeBox type="warn">{warnings.join(' ')}</NoticeBox>}
        <div className="split wrap gap8">
          <SearchBox
            value={query}
            onChange={(q) => {
              index(0)
              search(q)
            }}
            placeholder="Find a recipient or file"
          />
          <Pager count={list.length} page={page} change={index} />
        </div>
        {!!query && (
          <small>
            Showing {list.length} of {count}. Search does not change the sending list.
          </small>
        )}
        <div className="table-wrap mail-list">
          <table className="table">
            <thead>
              <tr>
                <th>Pupil</th>
                <th>Recipient</th>
                <th>Attachment</th>
              </tr>
            </thead>
            <tbody>
              {list.slice(page * 50, (page + 1) * 50).map((p) => (
                <tr key={p.row.script.id}>
                  <td>
                    {p.row.student}
                    <small>
                      {p.row.paper.code} · {p.row.script.studentCode || p.row.script.id.slice(0, 8)}
                    </small>
                  </td>
                  <td>
                    {p.item.to}
                    <small>{p.item.subject}</small>
                  </td>
                  <td>
                    <button className="link" onClick={() => preview(p)}>
                      {p.item.filename}
                    </button>
                    <small>
                      {sizeText(p.item.pdf.length)} · {p.pages} {p.pages === 1 ? 'page' : 'pages'}
                    </small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <label className="check">
          <input type="checkbox" checked={authority} onChange={(e) => permit(e.target.checked)} />I have
          permission to send these results through this account.
        </label>
        <label className="check">
          <input type="checkbox" checked={checked} onChange={(e) => approve(e.target.checked)} />I checked{' '}
          {count === 1 ? 'the recipient and attachment.' : 'all ' + count + ' recipients and attachments.'}{' '}
          Sending cannot be undone.
        </label>
      </div>
    </Modal>
  )
}
