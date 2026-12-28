import { useMemo, useState } from 'react'
import { Download, FileInput, FolderOpen, ScanLine, TableProperties, Upload } from 'lucide-react'
import { fixedRound } from '../data/follow'
import { filename } from '../core/io'
import { listRecent, readProject, readSetup, type Recent } from '../core/library'
import type { Project } from '../core/types'
import { errorText, dateText, inputFile, Modal, NoticeBox, useDesk } from '../ui/common'
import { requestOpen } from '../vault/VaultHost'
import { applyChanges } from './actions'
import type { Round } from './model'
import { type ImportSummary, marksCsv, maxTableBytes, parseMarksCsv } from './table'
import { importChild, makeChild, scanProblem } from './transfer'
import { MarkLegend, PreviewChanges, type SaveRound } from './parts'

type Preview = { kind: 'csv' | 'scan'; label: string; summary: ImportSummary }
export function Transfer({
  round,
  saveRound,
  warnings,
}: {
  round: Round
  saveRound: SaveRound
  warnings: string[]
}) {
  const { project, run, save, openCopy, openProject, current } = useDesk()
  const [staged, stage] = useState<Preview>()
  const [message, warn] = useState('')
  const [creating, ask] = useState(false)
  const [local, pick] = useState<Recent[]>()
  const locked = !!round.confirmedAt
  const problem = useMemo(() => (fixedRound ? '' : scanProblem(round)), [round])
  const available = round.entries.filter((e) => e.status !== 'withdrawn' && e.status !== 'absent').length
  function create() {
    try {
      const active = current()
      if (active.progression?.rounds.find((r) => r.id === round.id) !== round)
        throw new Error('The round changed. Check the register first.')
      const child = makeChild(active, round)
      ask(false)
      openCopy(child)
    } catch (err) {
      ask(false)
      warn(errorText(err))
    }
  }
  function csvExport() {
    void run('Preparing marksheet', async () => {
      await save(filename(round.title.slice(0, 80) + ' marksheet.csv'), marksCsv(round))
    })
  }
  async function readFile() {
    const file = (await inputFile('.csv,.tsv,.txt'))[0]
    if (!file) return
    warn('')
    void run('Checking the marksheet', async () => {
      try {
        if (file.size > maxTableBytes) throw new Error('Choose a marksheet up to 32 MB.')
        stage({ kind: 'csv', label: file.name, summary: parseMarksCsv(round, await file.text()) })
      } catch (e) {
        warn(errorText(e))
      }
    })
  }
  function chooseChild(p: Project) {
    try {
      warn('')
      stage({ kind: 'scan', label: p.name, summary: importChild(round, p) })
    } catch (e) {
      warn(errorText(e))
    }
  }
  async function projectFile() {
    const file = (await inputFile('.amproj,.amsecure,.zip'))[0]
    if (file) requestOpen(file, chooseChild)
  }
  function localProjects() {
    warn('')
    void run('Finding matching projects', async () => {
      const found: Recent[] = []
      for (const recent of await listRecent()) {
        if (recent.id === project.id) continue
        const { papers } = await readSetup(recent.id)
        if (papers.length === 1 && papers[0].id === round.id) found.push(recent)
      }
      pick(found)
    })
  }
  function importLocal(item: Recent) {
    pick(undefined)
    void run('Reading reviewed marks', async () => chooseChild(await readProject(item.id)))
  }
  function apply() {
    if (!staged) return
    try {
      saveRound(applyChanges(round, staged.summary.changes, staged.kind))
      warn('')
    } catch (e) {
      warn(errorText(e))
    }
    stage(undefined)
  }
  return (
    <div className="stack">
      {!!message && (
        <NoticeBox type="warn">
          <span role="alert">{message}</span>
        </NoticeBox>
      )}
      {locked && (
        <NoticeBox>
          {fixedRound
            ? 'Reopen the round before importing changes.'
            : 'Reopen the round before issuing a new scanning project or importing changes.'}
        </NoticeBox>
      )}
      <div className="follow-transfer">
        <section className="card padded stack">
          <div className="row gap12">
            <span className="glyph">
              <TableProperties />
            </span>
            <div>
              <h2>Spreadsheet entry</h2>
              <p>Keep each candidate’s identifiers together.</p>
            </div>
          </div>
          <ol className="follow-steps">
            <li>
              Save the current marksheet as a CSV. It includes names and any saved notes. Keep the file
              private.
            </li>
            <li>
              Edit the responses and attendance. Use <b>present</b>, <b>absent</b> or <b>withdrawn</b>.
              Entering marks for a pending candidate sets them to present.
            </li>
            <li>
              Keep the headings, round, candidate ID, number and name. You can sort entire rows or import a
              subset. Final scores, maxima and ranks are recalculated.
            </li>
          </ol>
          <p>
            Empty CSV cells preserve existing marks. Enter <kbd>?</kbd> to clear a mark, or <kbd>.</kbd> to
            record a blank. Save as UTF-8 CSV or tab-separated text.
          </p>
          <div className="actions follow-last">
            <button className="btn" onClick={csvExport}>
              <Download />
              Save marksheet CSV
            </button>
            <button className="btn primary" disabled={locked} onClick={() => void readFile()}>
              <Upload />
              Import CSV
            </button>
          </div>
        </section>
        {!fixedRound && (
          <section className="card padded stack">
            <div className="row gap12">
              <span className="glyph">
                <ScanLine />
              </span>
              <div>
                <h2>Linked scanning project</h2>
                <p>Use the scanner workflow with a dedicated register.</p>
              </div>
            </div>
            <ol className="follow-steps">
              <li>
                Create a linked project for {available} {available === 1 ? 'entrant' : 'entrants'}. It opens
                separately with the key and register ready.
              </li>
              <li>
                Print personalised sheets and scan them into that same project. Check candidate numbers,
                transcribe any unshaded integer responses, enter any human marks and confirm results.
              </li>
              <li>
                Return to <b>{project.name}</b>, open this round and choose the reviewed project below. Check
                the preview before importing marks.
              </li>
            </ol>
            {problem && <p className="gold">{problem}</p>}
            <div className="actions follow-last">
              <button
                className="btn primary"
                disabled={locked || !!problem || !!warnings.length}
                onClick={() => ask(true)}
              >
                <ScanLine />
                Create scanning project
              </button>
              <button className="btn" onClick={localProjects}>
                <FolderOpen />
                Find local projects
              </button>
              <button className="btn" disabled={locked} onClick={() => void projectFile()}>
                <FileInput />
                Import project file
              </button>
            </div>
            {!!warnings.length && !locked && (
              <small>Resolve earlier-round warnings before issuing a new project.</small>
            )}
          </section>
        )}
      </div>
      <details className="card padded">
        <summary>How are responses recorded?</summary>
        <div className="stack tight follow-footnote">
          <MarkLegend />
          {fixedRound ? (
            <p>
              Enter the mark awarded for each proof, from 0 to {fixedRound.questions[0].right}. Use up to four
              decimal places.
            </p>
          ) : (
            <>
              <p>
                In multiple-choice and integer cells, enter the candidate’s answer. In written cells, enter
                the marks you awarded. A written total is one manually awarded score. Use up to four decimal
                places.
              </p>
              <p>
                The linked project sends only reviewed responses back to this marksheet. Scans, contact
                details and messages stay separate. Candidates missing from an import keep their current
                state. The scanner checks the printed code, so keep each batch with the original project.
              </p>
            </>
          )}
        </div>
      </details>
      {!fixedRound && creating && (
        <Modal
          width={565}
          title="Create scanning project?"
          onClose={() => ask(false)}
          actions={
            <>
              <button className="btn" onClick={() => ask(false)}>
                Cancel
              </button>
              <button className="btn primary" onClick={create}>
                Create and open
              </button>
            </>
          }
        >
          <div className="stack">
            <p>
              The new project will contain the key and {available} registered{' '}
              {available === 1 ? 'candidate' : 'candidates'} for <b>{round.title}</b>. Existing marks, email
              addresses and absent or withdrawn entrants stay here.
            </p>
            <NoticeBox type="warn">
              Each new project has a different sheet code. If you already printed sheets, reopen that project
              from <b>Find local projects</b>.
            </NoticeBox>
            <p>
              To bring the results back, reopen <b>{project.name}</b> and choose Follow-on rounds → Import
              &amp; scan.
            </p>
          </div>
        </Modal>
      )}
      {!fixedRound && local && (
        <Modal
          width={710}
          title="Scanning projects on this computer"
          onClose={() => pick(undefined)}
          actions={
            <button className="btn" onClick={() => pick(undefined)}>
              Close
            </button>
          }
        >
          <div className="stack tight">
            {!local.length ? (
              <p>
                No local scanning project matches this round. Create one here or use an exported project file.
              </p>
            ) : (
              local.map((item) => (
                <div className="follow-local" key={item.id}>
                  <div className="grow">
                    <strong>{item.name}</strong>
                    <small className="follow-sub">
                      {dateText(item.updated, true)} · {item.confirmed ? 'Confirmed' : 'Provisional'} ·{' '}
                      {item.count} scripts
                    </small>
                  </div>
                  <div className="actions">
                    <button
                      className="btn"
                      onClick={() => {
                        pick(undefined)
                        openProject(item.id)
                      }}
                    >
                      Open
                    </button>
                    <button
                      className="btn primary"
                      disabled={locked || !item.confirmed}
                      onClick={() => importLocal(item)}
                    >
                      Preview marks
                    </button>
                  </div>
                </div>
              ))
            )}
            <small>
              Only projects with confirmed results can return marks. Every candidate number and linked script
              must still match the register.
            </small>
          </div>
        </Modal>
      )}
      {staged && (
        <PreviewChanges
          round={round}
          source={staged.label}
          summary={staged.summary}
          apply={apply}
          cancel={() => stage(undefined)}
        />
      )}
    </div>
  )
}
