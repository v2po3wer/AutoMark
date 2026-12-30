import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  CheckCircle2,
  FileDown,
  FileUp,
  GripHorizontal,
  LayoutTemplate,
  LoaderCircle,
  LockKeyhole,
  Minus,
  Printer,
  Redo2,
  ScanLine,
  Type,
  Undo2,
  X,
} from 'lucide-react'
import { checkPreset } from '../core/archive'
import { filename } from '../core/io'
import { pdfPreview } from '../core/render'
import type { Field, Paper, Preset } from '../core/types'
import { uid } from '../data/presets'
import { plan, type PagePlan } from '../scan/layout'
import { paperTag } from '../scan/routing'
import { makeSheets } from '../scan/sheets'
import { Header, Modal, NoticeBox, errorText, inputFile, useDesk, useDirty } from '../ui/common'
import { templateSchema, type SheetDesign, type SheetItem } from './design'
import { baseDesign, change, place, zones, type Part } from './edit'
import { recordIssue, sheetConflict } from './issue'
import { SheetStage } from './SheetStage'
import { Inspector } from './Inspector'
import { Simulation } from './Simulation'
import './designer.css'

type Preview = { paper: Paper; view: PagePlan; image: string }
type Valid = { clean: Preset; paper: Paper; view: PagePlan }
type Entry = { before: Paper[]; current: Paper; after: Paper[] }

const styles: { label: string; description: string; design: SheetDesign }[] = [
  { label: 'Classic', description: 'Original A4 layout with alternating rows', design: { version: 2 } },
  {
    label: 'Clear print',
    description: 'A4, sans serif and ruled rows',
    design: { version: 2, font: 'sans', style: 'lines', colour: 'blue' },
  },
  {
    label: 'Compact',
    description: 'Less space between answers on A4',
    design: { version: 2, density: 'compact', font: 'sans', colour: 'teal' },
  },
  {
    label: 'Large print',
    description: 'A3, high contrast and larger physical type',
    design: { version: 2, font: 'sans', size: 'a3', style: 'plain', headingSize: 27 },
  },
]
function proof(preset: Preset, paper: Paper): { valid?: Valid; error?: string } {
  try {
    const clean = checkPreset({
      ...preset,
      papers: preset.papers.map((p) => (p.id === paper.id ? paper : p)),
    })
    const selected = clean.papers.find((p) => p.id === paper.id)!
    return { valid: { clean, paper: selected, view: plan(selected) } }
  } catch (e) {
    return { error: errorText(e) }
  }
}

function Templates({
  paper,
  close,
  use,
}: {
  paper: Paper
  close: () => void
  use: (design: SheetDesign, instructions: string) => void
}) {
  const { save } = useDesk()
  const [message, warn] = useState('')
  const [busy, setBusy] = useState(false)
  async function load() {
    setBusy(true)
    warn('')
    try {
      const file = (await inputFile('.amsheet,.json'))[0]
      if (!file) return
      if (file.size > 5_000_000) throw new Error('Choose a sheet template under 5 MB.')
      const result = templateSchema.safeParse(JSON.parse(await file.text()))
      if (!result.success)
        throw new Error(
          'Choose an AutoMark 2.3 sheet template. Check the template version and layout settings.'
        )
      use(result.data.design, result.data.instructions)
    } catch (e) {
      warn(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  async function download() {
    setBusy(true)
    warn('')
    try {
      const template = templateSchema.parse({
        format: 'AutoMark sheet',
        design: paper.sheet ?? baseDesign,
        instructions: paper.instructions,
      })
      if (
        await save(
          filename(paper.code) + ' layout.amsheet',
          new TextEncoder().encode(JSON.stringify(template))
        )
      )
        close()
    } catch (e) {
      warn(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title="Sheet templates"
      onClose={busy ? undefined : close}
      width={570}
      actions={
        <div className="actions">
          <button className="btn" disabled={busy} onClick={() => void load()}>
            <FileUp /> Load template
          </button>
          <button className="btn" disabled={busy} onClick={() => void download()}>
            <FileDown /> Save template
          </button>
        </div>
      }
    >
      <div className="stack">
        <p>
          Choose a starting design. This resets the page layout, notes and logo override. The paper keeps its
          questions and candidate fields.
        </p>
        <fieldset disabled={busy} className="sd-controls two">
          {styles.map((s) => (
            <button className="sd-tile" key={s.label} onClick={() => use(s.design, paper.instructions)}>
              <b>{s.label}</b>
              <small>{s.description}</small>
            </button>
          ))}
        </fieldset>
        <small>
          Template files include the printable instructions, any custom text and the sheet logo override. They
          omit the register, scans, answer key and competition logo. Keep private text and artwork within your
          organisation.
        </small>
        {message && <NoticeBox type="warn">{message}</NoticeBox>}
      </div>
    </Modal>
  )
}

export default function SheetDesigner() {
  const desk = useDesk()
  const { project, nav } = desk
  const papers = project.preset.papers
  const [id, setId] = useState(nav.id || papers[0].id)
  const original = papers.find((p) => p.id === id) ?? papers[0]
  const [entry, history] = useState<Entry>()
  const paper = entry?.current ?? original
  const [part, choose] = useState<Part>('page')
  const [dialog, modal] = useState<'templates' | 'trial' | 'retire' | 'discard'>()
  const [customWarning, setWarning] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [failed, setFailed] = useState<{ paper: Paper; message: string }>()
  const issued = Object.hasOwn(project.issuedSheets ?? {}, paper.id)
  const scanned = project.scripts.some((s) => s.paperId === paper.id)
  const protectedLayout = issued || scanned
  const fieldsLocked = protectedLayout || project.roster.some((r) => r.paperId === paper.id)
  const dirty = !!entry && entry.current !== original
  useDirty(dirty)
  const { valid, error } = useMemo(() => proof(project.preset, paper), [project.preset, paper])
  const renderError = failed?.paper === paper ? failed.message : ''
  const issue = error || renderError || (valid && sheetConflict(project, valid.clean))
  const active = !!valid && !issue && preview?.paper === paper
  const ready = !!preview && preview.paper.id === paper.id
  const currentView = valid?.view ?? (ready ? preview.view : undefined)
  const parts = valid ? zones(valid.paper, valid.view) : ready ? zones(preview.paper, preview.view) : []
  useEffect(() => {
    if (!valid || preview?.paper === paper) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const image = await pdfPreview(await makeSheets(valid.clean, [{ paper: valid.paper }]), 1, 1180)
        if (!cancelled) {
          setPreview({ paper, view: valid.view, image })
          setFailed(undefined)
        }
      } catch (e) {
        if (!cancelled) setFailed({ paper, message: errorText(e) })
      }
    }, 180)
    return () => {
      clearTimeout(timer)
      cancelled = true
    }
  }, [paper, valid, preview?.paper])

  function replace(next: Paper) {
    setWarning('')
    if (next === paper) return
    history({ before: [...(entry?.before ?? []).slice(-31), paper], current: next, after: [] })
  }
  function undo() {
    if (!entry?.before.length) return
    history({
      before: entry.before.slice(0, -1),
      current: entry.before.at(-1)!,
      after: [entry.current, ...entry.after],
    })
    choose('page')
    setWarning('')
  }
  function redo() {
    if (!entry?.after.length) return
    history({
      before: [...entry.before, entry.current],
      current: entry.after[0],
      after: entry.after.slice(1),
    })
    choose('page')
    setWarning('')
  }
  function reset() {
    history(undefined)
    choose('page')
    setWarning('')
    modal(undefined)
  }
  function apply() {
    if (!valid || !active) return
    const latest = desk.current()
    if (latest.preset.papers.find((p) => p.id === paper.id) !== original) {
      setWarning(
        'This paper changed while the editor was open. Discard this draft and check the latest settings.'
      )
      return
    }
    const preset = {
      ...latest.preset,
      papers: latest.preset.papers.map((p) => (p.id === paper.id ? valid.paper : p)),
    }
    const conflict = sheetConflict(latest, preset)
    if (conflict) {
      setWarning(conflict)
      return
    }
    desk.update({ preset }, 'Applied the sheet design for ' + paper.code + '.', false)
    reset()
    desk.notify('Design applied. Print new copies if any instructions changed.')
  }
  function addField(kind: Field['kind']) {
    if (fieldsLocked || paper.fields.length >= 12) return
    const role = kind === 'text' && !paper.fields.some((f) => f.role === 'name') ? 'name' : 'other'
    const prefix = role === 'name' ? 'Name' : kind === 'text' ? 'Candidate ID' : 'Group'
    let label = prefix
    for (let n = 2; paper.fields.some((f) => f.label.toLowerCase() === label.toLowerCase()); n++)
      label = prefix + ' ' + n
    const field: Field = {
      id: uid(),
      role,
      splitName: role === 'name' || undefined,
      label,
      kind,
      required: true,
      options: kind === 'choice' ? ['A', 'B', 'C'] : [],
    }
    replace({ ...paper, fields: [...paper.fields, field] })
    choose(`field-${paper.fields.length}`)
  }
  function add(kind: SheetItem['kind']) {
    if (!valid) return
    try {
      const items = paper.sheet?.items ?? []
      const next = place(paper, valid.view, kind)
      replace(change(paper, { items: [...items, next] }))
      choose(`item-${items.length}`)
    } catch (e) {
      setWarning(errorText(e))
    }
  }
  function print() {
    if (!active || dirty || !valid) return
    void desk.run('Preparing a blank sheet', async () => {
      const bytes = await makeSheets(valid.clean, [{ paper: valid.paper }])
      if (await desk.save(filename(paper.code) + ' answer sheet.pdf', bytes)) {
        recordIssue(desk, [valid.paper])
        await desk.flush()
      }
    })
  }
  function withdraw() {
    const live = desk.current()
    if (live.scripts.some((s) => s.paperId === paper.id || (!s.paperId && s.status !== 'excluded'))) {
      setWarning(
        'Resolve unassigned scans before withdrawing printed copies. A paper with scans must keep its layout.'
      )
      modal(undefined)
      return
    }
    const issuedSheets = { ...live.issuedSheets }
    delete issuedSheets[paper.id]
    desk.update({ issuedSheets }, 'Withdrew all unused printed copies of ' + paper.code + '.', false)
    modal(undefined)
    setWarning('')
    desk.notify('Copies withdrawn. Reprint this paper after applying layout changes.')
  }
  function useTemplate(sheet: SheetDesign, instructions: string) {
    const candidate = { ...paper, sheet, instructions }
    if (protectedLayout && paperTag(candidate) !== paperTag(original)) {
      modal(undefined)
      setWarning(
        'This template moves the printed marks. Select an unissued paper or use a template with the same spacing.'
      )
      return
    }
    replace(candidate)
    choose('page')
    modal(undefined)
  }
  const tag = valid ? paperTag(valid.paper).toString(16).padStart(8, '0').toUpperCase() : ''
  const manual = paper.questions.filter(
    (q) => q.mode === 'written' || (q.mode === 'integer' && !q.integerGrid)
  ).length
  return (
    <>
      <Header sub="Design on the page and test the same coordinates used for marking.">
        <button className="btn" onClick={() => modal('trial')} disabled={!active}>
          <ScanLine /> Simulate scan
        </button>
        {dirty ? (
          <>
            <button className="btn" onClick={() => modal('discard')}>
              Discard
            </button>
            <button className="btn primary" onClick={apply} disabled={!active}>
              <Check /> Apply design
            </button>
          </>
        ) : (
          <button className="btn primary" onClick={print} disabled={!active}>
            <Printer /> Save sheet PDF
          </button>
        )}
      </Header>
      <div className="sd-shell">
        <div className="sd-top">
          <select
            className="input"
            aria-label="Design for paper"
            disabled={dirty}
            value={original.id}
            onChange={(e) => {
              reset()
              setId(e.target.value)
            }}
          >
            {papers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.title}
              </option>
            ))}
          </select>
          <div className="row gap4">
            <button
              className="icon-btn"
              aria-label="Undo design edit"
              title="Undo design edit"
              disabled={!entry?.before.length}
              onClick={undo}
            >
              <Undo2 />
            </button>
            <button
              className="icon-btn"
              aria-label="Redo design edit"
              title="Redo design edit"
              disabled={!entry?.after.length}
              onClick={redo}
            >
              <Redo2 />
            </button>
          </div>
          <button className="btn small" disabled={!active} onClick={() => modal('templates')}>
            <LayoutTemplate /> Templates
          </button>
          <div className="sd-insert row gap6">
            <button className="btn small" onClick={() => add('text')} disabled={!active}>
              <Type /> Add note
            </button>
            <button className="btn small" onClick={() => add('line')} disabled={!active}>
              <Minus /> Divider
            </button>
          </div>
        </div>
        {protectedLayout && (
          <div className="sd-lock">
            <LockKeyhole size={15} />
            <small className="grow">
              {scanned
                ? 'This paper has scripts. Its scanning coordinates are fixed.'
                : 'Printed sheets are protected. Withdraw unused copies before moving fields or answers.'}
            </small>
            {!scanned && (
              <button className="link" disabled={dirty} onClick={() => modal('retire')}>
                Withdraw copies
              </button>
            )}
          </div>
        )}
        {(issue || customWarning) && (
          <NoticeBox
            type="warn"
            action={
              !issue ? (
                <button
                  className="icon-btn"
                  aria-label="Dismiss design warning"
                  onClick={() => setWarning('')}
                >
                  <X />
                </button>
              ) : undefined
            }
          >
            {issue || customWarning}
          </NoticeBox>
        )}
        <div className="sd-work">
          {ready ? (
            <SheetStage
              paper={preview.paper}
              view={preview.view}
              image={preview.image}
              locked={protectedLayout}
              choose={choose}
              part={part}
              replace={replace}
              problem={setWarning}
              enabled={active}
            />
          ) : (
            <div className="sd-placeholder">
              {issue ? (
                <>
                  <GripHorizontal /> Resolve the layout issue to preview this sheet.
                </>
              ) : (
                <>
                  <LoaderCircle className="spin" /> Preparing preview…
                </>
              )}
            </div>
          )}
          <Inspector
            paper={paper}
            part={part}
            parts={parts}
            layout={currentView}
            choose={choose}
            locked={protectedLayout}
            fieldsLocked={fieldsLocked}
            replace={replace}
            addField={addField}
            problem={setWarning}
            editQuestions={() => desk.go('papers', paper.id)}
          />
        </div>
        <div className="sd-summary">
          <span role="status">
            {active ? (
              <>
                <CheckCircle2 size={15} /> Layout checked
              </>
            ) : issue ? (
              'Check layout'
            ) : (
              <>
                <LoaderCircle className="spin" size={15} /> Updating preview
              </>
            )}
          </span>
          <small>
            {paper.questions.length} questions · {manual} manual · {currentView?.blocks.length ?? '–'} answer
            blocks
          </small>
          {tag && <small className="mono">Layout {tag}</small>}
        </div>
      </div>
      {dialog === 'trial' && active && valid && (
        <Simulation paper={valid.paper} preset={valid.clean} close={() => modal(undefined)} />
      )}
      {dialog === 'templates' && <Templates paper={paper} close={() => modal(undefined)} use={useTemplate} />}
      {dialog === 'retire' && (
        <Modal
          title="Withdraw unused sheets?"
          onClose={() => modal(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => modal(undefined)}>
                Keep protected
              </button>
              <button className="btn danger" onClick={withdraw}>
                Withdraw all copies
              </button>
            </>
          }
        >
          <p>
            Only continue after collecting and discarding every copy of {paper.code}, including saved PDFs.
            After you change the layout, previous sheets can no longer be matched automatically.
          </p>
        </Modal>
      )}
      {dialog === 'discard' && (
        <Modal
          title="Discard this design draft?"
          onClose={() => modal(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => modal(undefined)}>
                Keep editing
              </button>
              <button className="btn danger" onClick={reset}>
                Discard changes
              </button>
            </>
          }
        >
          <p>Return to the saved layout, field settings and instructions for {paper.code}.</p>
        </Modal>
      )}
    </>
  )
}
