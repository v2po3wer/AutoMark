import { ChevronRight, ClipboardList, FileCheck2, FileDown, FolderArchive, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { markMilestone } from '../core/library'
import { Labeled, Modal, NoticeBox, useDesk } from '../ui/common'
import { filename } from '../core/io'
import { canUseRegister, kinds, usesList, type Layout } from './model'
import { groupingFields, isAggregate, manifestCSV, type DataSet, type Selection } from './records'
import { preflight, studioFile, studioPDF, type PageSpec, type Report } from './printing'
import { Canvas, GalleryPage, PageSelector } from './Canvas'

function SelectionControls({
  t,
  data,
  value,
  set,
}: {
  t: Layout
  data: DataSet
  value: Selection
  set: (s: Selection) => void
}) {
  const { project } = useDesk()
  const p = project.preset
  const patch = (update: Partial<Selection>) => set({ ...value, ...update })
  const grouping = groupingFields(t.kind, p, data.roster)
  const invitation = t.kind === 'invitation'
  const rules = invitation ? p.rounds : p.awards
  return (
    <div className="amds-selectGrid">
      {canUseRegister(t.kind) && (
        <Labeled label="Source">
          <select
            className="input"
            value={value.source}
            onChange={(e) =>
              patch({ source: e.target.value as Selection['source'], rule: '', order: 'surname', group: '' })
            }
          >
            <option value="roster">Register</option>
            <option value="results">Scored scripts</option>
          </select>
        </Labeled>
      )}
      <Labeled label="Paper">
        <select className="input" value={value.paper} onChange={(e) => patch({ paper: e.target.value })}>
          <option value="">All papers</option>
          {p.papers.map((paper) => (
            <option key={paper.id} value={paper.id}>
              {paper.code} · {paper.title}
            </option>
          ))}
        </select>
      </Labeled>
      {!isAggregate(t.kind) && (
        <>
          {!!rules.length && !data.roster && (
            <Labeled label={invitation ? 'Invitation' : 'Award'}>
              <select className="input" value={value.rule} onChange={(e) => patch({ rule: e.target.value })}>
                <option value="">All eligible</option>
                {rules.map((rule) => (
                  <option key={rule.id} value={rule.id}>
                    {rule.label}
                  </option>
                ))}
              </select>
            </Labeled>
          )}
          <Labeled label="Group into packets">
            <select
              className="input"
              aria-label="Group into packets"
              value={value.group}
              onChange={(e) => patch({ group: e.target.value, dividers: !!e.target.value && value.dividers })}
            >
              <option value="">Single packet</option>
              {Object.entries(grouping).map(([token, label]) => (
                <option key={token} value={token}>
                  {label}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Order within packet">
            <select
              className="input"
              value={value.order}
              onChange={(e) => patch({ order: e.target.value as Selection['order'] })}
            >
              {!data.roster && <option value="rank">Rank within paper</option>}
              {!data.roster && <option value="award">Award then rank</option>}
              <option value="name">Name as written</option>
              <option value="surname">Last word of name</option>
              <option value="paper">Paper then name</option>
              <option value="code">Candidate code</option>
            </select>
          </Labeled>
          <Labeled label="Filter recipients">
            <input
              className="input"
              type="search"
              placeholder="Name, code or group"
              value={value.query}
              onChange={(e) => patch({ query: e.target.value })}
            />
          </Labeled>
          {!!value.group && (
            <label className="check">
              <input
                type="checkbox"
                checked={value.dividers}
                onChange={(e) => patch({ dividers: e.target.checked })}
              />
              Add a divider page per packet
            </label>
          )}
        </>
      )}
    </div>
  )
}

async function separatePages(pdf: Uint8Array, pages: PageSpec[], progress: (info: string) => void) {
  const { PDFDocument } = await import('pdf-lib')
  const { zipSync } = await import('fflate')
  const whole = await PDFDocument.load(pdf)
  if (whole.getPageCount() !== pages.length)
    throw new Error('Unexpected number of pages. Check the template before printing.')
  const copies: Record<string, Uint8Array> = {}
  const seen = new Set<string>()
  let size = 0
  for (const [i, page] of pages.entries()) {
    if (page.divider) continue
    if (page.panels.length !== 1 || page.panels[0].table)
      throw new Error('Only individual documents can be separated.')
    const copy = await PDFDocument.create()
    const [sheet] = await copy.copyPages(whole, [i])
    copy.addPage(sheet)
    const name =
      String(i + 1).padStart(5, '0') + ' ' + filename(page.panels[0].row.label).slice(0, 72) + '.pdf'
    const key = name.normalize('NFC').toLowerCase()
    if (seen.has(key)) throw new Error('Duplicate filename. Change the selection and try again.')
    seen.add(key)
    const bytes = await copy.save()
    size += bytes.length
    if (size > 300 * 1024 * 1024)
      throw new Error('The separate PDFs exceed 300 MB. Select a smaller packet or use one combined PDF.')
    copies[name] = bytes
    if (i % 10 === 0) {
      progress('Preparing page ' + (i + 1) + ' of ' + pages.length)
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
  }
  return zipSync(copies, { level: 0 })
}

type Output = 'pdf' | 'zip' | 'csv'
type Run = { pages: PageSpec[]; report: Report }
export function Batch({
  t,
  value,
  set,
  pages,
  data,
  stored,
  onStore,
}: {
  t: Layout
  value: Selection
  set: (v: Selection) => void
  pages: PageSpec[]
  data: DataSet
  stored: boolean
  onStore: () => void
}) {
  const { project, current, run, save, flush, go, saveFailed } = useDesk()
  const [checked, setChecked] = useState<Run>()
  const [ready, setReady] = useState<PageSpec[]>()
  const [request, setRequest] = useState<Output>()
  const [view, setView] = useState(0)
  const [gallery, toggle] = useState(false)
  const table = usesList(t.kind)
  const index = Math.max(0, Math.min(view, pages.length - 1))
  const report = checked?.pages === pages ? checked.report : undefined
  const allowed = data.roster || project.confirmed
  const valid = !!report && !report.errors
  const warnings = (report?.warnings ?? 0) + data.messages.length
  const acknowledge = warnings === 0 || ready === pages
  const canExport = valid && acknowledge && allowed && stored && !saveFailed
  const action =
    request === 'zip' ? 'Save separate PDFs' : request === 'csv' ? 'Save checklist CSV' : 'Save combined PDF'
  function inspect() {
    void run('Checking documents', async (progress) => {
      const report = await preflight(project.preset, t, pages, (i, n) =>
        progress('Checked ' + i + ' of ' + n + ' pages')
      )
      setChecked({ pages, report })
      setReady(undefined)
    })
  }
  function issue(output: Output) {
    setRequest(undefined)
    void run(action, async (progress) => {
      const guard = () => {
        if (!canExport || project !== current() || !data.count)
          throw new Error('This selection has changed. Check all pages again before printing.')
      }
      guard()
      await flush()
      guard()
      if (output !== 'csv')
        await markMilestone(project, 'Before regenerating ' + kinds[t.kind].toLowerCase() + ' documents')
      guard()
      const prepared =
        output === 'csv'
          ? manifestCSV(data, t.kind)
          : await studioPDF(project.preset, t, pages, (i, n) =>
              progress('Rendering ' + i + ' of ' + n + ' pages')
            )
      const bytes = output === 'zip' ? await separatePages(prepared, pages, progress) : prepared
      guard()
      await save(
        studioFile(t, output === 'csv' ? ' checklist' : output === 'zip' ? ' per person' : '', output),
        bytes
      )
    })
  }
  return (
    <section className="amds-batch">
      <SelectionControls
        t={t}
        data={data}
        value={value}
        set={(s) => {
          setView(0)
          set(s)
        }}
      />
      {!data.count && (
        <NoticeBox type="info">
          No entries match this selection.{' '}
          {data.roster
            ? 'Add candidates to the register or choose scored scripts.'
            : t.kind === 'houses'
              ? 'Choose group fields in House standings.'
              : 'Check the papers, eligible recipients and filters.'}
        </NoticeBox>
      )}
      {!!data.count && (
        <div className="amds-body amds-checkBody">
          <div className="amds-stage">
            <PageSelector pages={pages} page={index} select={setView} />
            <Canvas
              preset={project.preset}
              t={t}
              page={pages[index]}
              watermark={allowed ? '' : 'PROVISIONAL  ·  RESULTS AWAITING CONFIRMATION'}
            />
          </div>
          <div className="amds-checkPanel stack tight">
            <div className="amds-figures">
              <div>
                <strong>{data.count.toLocaleString('en-GB')}</strong>
                <small>{isAggregate(t.kind) ? 'Rows' : 'Entries'}</small>
              </div>
              <div>
                <strong>{data.packets.length}</strong>
                <small>Packets</small>
              </div>
              <div>
                <strong>{pages.length.toLocaleString('en-GB')}</strong>
                <small>Pages</small>
              </div>
            </div>
            {saveFailed && <NoticeBox type="warn">Resolve the local save error before exporting.</NoticeBox>}
            {!stored && (
              <NoticeBox
                action={
                  <button className="link" onClick={onStore}>
                    Save design
                  </button>
                }
              >
                Save to enable output.
              </NoticeBox>
            )}
            {!allowed && (
              <NoticeBox
                type="warn"
                action={
                  <button className="link" onClick={() => go('awards')}>
                    Awards
                  </button>
                }
              >
                Confirm results before distributing documents.
              </NoticeBox>
            )}
            {data.messages.map((m) => (
              <NoticeBox key={m} type="warn">
                {m}
              </NoticeBox>
            ))}
            <button className={'btn ' + (!report ? 'primary' : '')} onClick={inspect}>
              <FileCheck2 />
              {report ? 'Check again' : 'Check all pages'}
            </button>
            {!report && (
              <small>
                Checks each recipient, available fields, table cells, artwork and text fit. Inspect the
                preview for layout and spelling.
              </small>
            )}
            {report && (
              <>
                <div role="status" className={report.errors ? 'error' : 'accent'}>
                  <strong>
                    {report.errors ? report.errors + ' checks failed' : report.total + ' pages checked'}
                  </strong>
                  {!!warnings && (
                    <small>
                      {' '}
                      · {warnings} {warnings === 1 ? 'warning' : 'warnings'}
                    </small>
                  )}
                </div>
                {!!report.issues.length && (
                  <div className="amds-flags">
                    {[...report.issues]
                      .sort((a, b) => Number(b.stop) - Number(a.stop))
                      .map((f, i) => (
                        <button key={i} onClick={() => setView(f.page)}>
                          <span>
                            <b className={f.stop ? 'error' : 'gold'}>
                              {f.stop ? 'Fix' : 'Inspect'} · Page {f.page + 1}
                              {f.block != null ? ' · Item ' + (f.block + 1) : ''}
                            </b>
                            <br />
                            {f.message}
                          </span>
                          <ChevronRight size={16} />
                        </button>
                      ))}
                    {report.errors + report.warnings > report.issues.length && (
                      <small>Showing the first checks. Correct the layout and check again.</small>
                    )}
                  </div>
                )}
                {!!report.smallest.length && (
                  <button className="link" onClick={() => toggle(true)}>
                    Preview the tightest fits <ChevronRight />
                  </button>
                )}
                {valid && !!warnings && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={acknowledge}
                      onChange={(e) => setReady(e.target.checked ? pages : undefined)}
                    />
                    I checked the warnings and the preview
                  </label>
                )}
              </>
            )}
            <hr />
            <button className="btn primary" disabled={!canExport} onClick={() => setRequest('pdf')}>
              <FileDown />
              Save combined PDF
            </button>
            {!table && t.kind !== 'labels' && (
              <button className="btn" disabled={!canExport} onClick={() => setRequest('zip')}>
                <FolderArchive />
                Separate PDFs in ZIP
              </button>
            )}
            {!isAggregate(t.kind) && (
              <button className="btn" disabled={!canExport} onClick={() => setRequest('csv')}>
                <ClipboardList />
                Private checklist CSV
              </button>
            )}
            {t.kind === 'labels' && (
              <small>
                Print at actual size. There are 14 labels of 96 × 38 mm on each A4 sheet. A new packet starts
                a fresh sheet.
              </small>
            )}
            <small>
              Each output uses the current layout and filters. Keep files private. PDF and ZIP files are
              unencrypted.
            </small>
            <details className="amds-details">
              <summary>Packet order</summary>
              <div className="amds-packets">
                {data.packets.slice(0, 120).map((p, n) => (
                  <div className="split" key={n}>
                    <span>{p.group}</span>
                    <strong>{p.rows.length}</strong>
                  </div>
                ))}
              </div>
              {data.packets.length > 120 && <small>First 120 shown.</small>}
            </details>
          </div>
        </div>
      )}
      {gallery && report && (
        <Modal title="Check text fit" width={910} onClose={() => toggle(false)}>
          <div className="stack">
            <p>
              These pages show the greatest text reductions and longer names. Select a preview for a closer
              look.
            </p>
            <div className="amds-miniGrid">
              {report.smallest.map((item) => (
                <GalleryPage
                  key={item.page}
                  label={'Page ' + (item.page + 1) + ' · ' + item.label}
                  preset={project.preset}
                  t={t}
                  page={pages[item.page]}
                  onClick={() => {
                    setView(item.page)
                    toggle(false)
                  }}
                />
              ))}
            </div>
          </div>
        </Modal>
      )}
      {request && (
        <Modal
          title={action + '?'}
          onClose={() => setRequest(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => setRequest(undefined)}>
                Cancel
              </button>
              <button className="btn primary" disabled={!canExport} onClick={() => issue(request)}>
                {action}
              </button>
            </>
          }
        >
          <div className="stack">
            <div className="row gap12">
              <ShieldCheck className="accent" />
              <strong>
                {t.title} · {data.count} {data.count === 1 ? 'entry' : 'entries'}
              </strong>
            </div>
            <p>
              {request === 'csv'
                ? 'This staff checklist includes names, codes and packet order.'
                : request === 'zip'
                  ? 'Each personal document will be a separate file with an order number and recipient in its filename. Dividers stay out of the ZIP.'
                  : 'This file contains ' + pages.length + ' pages including any selected dividers.'}{' '}
              Save to an approved private location.
            </p>
          </div>
        </Modal>
      )}
    </section>
  )
}
