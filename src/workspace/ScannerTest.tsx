import { useState } from 'react'
import { Download, FileCheck2, Printer, ScanLine } from 'lucide-react'
import { workerRead } from '../core/batch'
import { openPDF, scanPixels } from '../core/render'
import type { Paper } from '../core/types'
import type { Sensitivity } from '../scan/read'
import { pageFrame } from '../sheets/geometry'
import { makeSheets } from '../scan/sheets'
import { Modal, NoticeBox, errorText, inputFile, useDesk } from '../ui/common'
import {
  automaticQuestion,
  displayPattern,
  checkScanner,
  scannerCopies,
  scannerCsv,
  patterns,
  testPattern,
  type TestPage,
} from './scannerCheck'
import './scannerTest.css'

export function ScannerTest({ sensitivity }: { sensitivity: Sensitivity }) {
  const [open, show] = useState(false)
  return (
    <>
      <button className="link" onClick={() => show(true)}>
        <ScanLine />
        Test scanner
      </button>
      {open && <TestDialog sensitivity={sensitivity} close={() => show(false)} />}
    </>
  )
}

function MarkGuide({ paper }: { paper: Paper }) {
  const grid = paper.questions.some((q) => q.mode === 'integer' && q.integerGrid)
  const manual = paper.questions.some((q) => !automaticQuestion(q))
  return (
    <div className="scanner-pattern">
      <small>
        Leave text lines empty. For two letters, shade both circles. A dash means leave the question blank.
        {grid &&
          ' On digit grids, shade one circle per row, including the sign if printed and all leading zeroes.'}
        {manual && ' Leave written marks and integer boxes empty. Staff check these by hand.'}
      </small>
      {patterns.map((side) => {
        const { fields, marks } = testPattern(paper, side)
        return (
          <div key={side} className="stack tight">
            <b>Test {side}</b>
            {paper.fields.some((f) => f.kind === 'choice') && (
              <small>
                {paper.fields
                  .filter((f) => f.kind === 'choice')
                  .map((f) => f.label + ' · ' + fields[f.id])
                  .join('   /   ')}
              </small>
            )}
            <div className="scanner-answers">
              {marks.map((m, i) => {
                const mark = displayPattern(paper.questions[i], m)
                return (
                  <div key={i} className={mark.length > 5 ? 'scanner-digits' : undefined}>
                    <small>{i + 1}</small>
                    <b>{mark}</b>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function TestDialog({ sensitivity, close }: { sensitivity: Sensitivity; close: () => void }) {
  const {
    project: { preset },
    run,
    save,
  } = useDesk()
  const [id, select] = useState(preset.papers[0].id)
  const paper = preset.papers.find((p) => p.id === id)!
  const { w, h } = pageFrame(paper.sheet)
  const stock =
    paper.sheet?.size === 'custom'
      ? w + ' × ' + h + ' mm'
      : paper.sheet?.size === 'letter'
        ? 'US Letter'
        : (paper.sheet?.size ?? 'a4').toUpperCase()
  const manualCount = paper.questions.filter((q) => !automaticQuestion(q)).length
  const registrationOnly =
    manualCount === paper.questions.length && !paper.fields.some((f) => f.kind === 'choice')
  const [manual, byHand] = useState(false)
  const [result, display] = useState<ReturnType<typeof checkScanner>>()
  const [error, warn] = useState('')
  const [created, record] = useState(false)
  const [working, progress] = useState('')
  function clear() {
    display(undefined)
    warn('')
    record(false)
  }
  async function print() {
    clear()
    progress('Creating test pages…')
    try {
      const data = await makeSheets(preset, scannerCopies(paper, manual))
      record(await save('Scanner test ' + paper.code + (manual ? ' hand' : ' pre-filled') + '.pdf', data))
    } catch (e) {
      warn(errorText(e))
    } finally {
      progress('')
    }
  }
  async function check() {
    const files = await inputFile('.pdf', true)
    if (!files.length) return
    warn('')
    display(undefined)
    progress('Checking test pages…')
    let worker: Worker | undefined
    try {
      if (files.length > 2) throw new Error('Choose the two test pages in one PDF or two separate PDFs.')
      const pages: TestPage[] = []
      for (const file of files) {
        const doc = await openPDF(new Uint8Array(await file.arrayBuffer()))
        try {
          if (doc.numPages > 4) throw new Error('Choose a short scan with just the two test pages.')
          for (let index = 1; index <= doc.numPages; index++) {
            const item = { source: file.name, page: index }
            progress('Checking ' + file.name + ' · page ' + index + ' of ' + doc.numPages)
            try {
              const pixels = await scanPixels(doc, index)
              // Install the read handlers immediately, before a startup failure
              // can be lost while PDF.js is still rendering the page.
              worker ??= new Worker(new URL('../core/reader.worker.ts', import.meta.url), { type: 'module' })
              const { scannerTest, paperId, answers, fields, issues, optical, ink } = await workerRead(
                worker,
                pixels,
                [paper],
                sensitivity
              )
              pages.push({ ...item, read: { scannerTest, paperId, answers, fields, issues, optical, ink } })
            } catch (e) {
              worker?.terminate()
              worker = undefined
              pages.push({ ...item, error: errorText(e) })
            }
          }
        } finally {
          await doc.destroy()
        }
      }
      display(checkScanner(paper, pages))
    } catch (e) {
      warn(errorText(e))
    } finally {
      worker?.terminate()
      progress('')
    }
  }
  return (
    <Modal
      title="Test scanner"
      width={750}
      onClose={working ? undefined : close}
      actions={
        <div className="split">
          <small>No pages or results are added to the project.</small>
          <div className="actions">
            {result && (
              <button
                className="btn"
                onClick={() =>
                  void run('Saving scanner check', () =>
                    save('Scanner check ' + paper.code + '.csv', scannerCsv(paper, result))
                  )
                }
              >
                <Download />
                Save check CSV
              </button>
            )}
            <button className="btn" disabled={!!working} onClick={close}>
              Done
            </button>
          </div>
        </div>
      }
    >
      <div className="stack test-steps">
        <div className="split gap16">
          <label className="grow">
            <b>Paper to test</b>
            <select
              className="input"
              disabled={!!working}
              value={id}
              onChange={(e) => {
                select(e.target.value)
                clear()
              }}
            >
              {preset.papers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.title}
                </option>
              ))}
            </select>
          </label>
          <label className="grow">
            <b>How to mark</b>
            <select
              className="input"
              disabled={!!working}
              value={manual ? 'manual' : 'preset'}
              onChange={(e) => {
                byHand(e.target.value === 'manual')
                clear()
              }}
            >
              <option value="preset">Pre-filled marks</option>
              <option value="manual">Shade by hand</option>
            </select>
          </label>
        </div>
        <div className="test-stage">
          <span>1</span>
          <div className="grow">
            <h3>Print both test pages</h3>
            <p>
              Use {stock} at actual size.{' '}
              {manual ? 'Fill them in with the pattern below.' : 'Leave the printed marks as they are.'} These
              patterns are independent of the answer key.
            </p>
          </div>
          <button className="btn" disabled={!!working} onClick={() => void print()}>
            <Printer />
            Save test PDF
          </button>
        </div>
        <div className="test-stage">
          <span>2</span>
          <div className="grow">
            <h3>Scan and compare</h3>
            <p>
              Scan A and B at 150–300 dpi. Choose the scanned copies here in either order. The check uses{' '}
              {sensitivity} sensitivity.
            </p>
          </div>
          <button className="btn primary" disabled={!!working} onClick={() => void check()}>
            <FileCheck2 />
            Check scans
          </button>
        </div>
        {!!manualCount && (
          <small>
            {registrationOnly
              ? 'This paper uses manual marking. The test checks the corner squares and both codes only.'
              : 'The test checks shaded answers and choice fields. Written marks and integer boxes still need manual entry.'}
          </small>
        )}
        {working && <p role="status">{working}</p>}
        {!!error && <NoticeBox type="warn">{error}</NoticeBox>}
        {!result && !working && created && (
          <NoticeBox type="ok">Test pages saved. Print them and check the scanned copies here.</NoticeBox>
        )}
        {result && (
          <div className="stack tight scanner-outcome" role="status">
            <NoticeBox type={result.pass ? 'ok' : 'warn'}>
              <b>
                {result.pass
                  ? registrationOnly
                    ? 'Both test codes matched'
                    : 'Both patterns matched'
                  : 'Check the test pages'}
              </b>
              <p>
                {result.pass
                  ? registrationOnly
                    ? 'The two test layouts were recognised. Inspect the print quality before use.'
                    : 'The selected files passed. Also try real pencil marks and your intended print and scan settings.'
                  : 'Check the layout, page order, cropping and shading. Then rescan both pages.'}
              </p>
            </NoticeBox>
            {result.missing.length > 0 && <b>Missing test {result.missing.join(' and ')}</b>}
            {result.rows.map((row, i) => (
              <div key={i}>
                <b>
                  {row.side ? 'Test ' + row.side + ' · ' : ''}
                  {row.source} · p. {row.page}
                </b>
                {row.checks > 0 && (
                  <span>
                    {' '}
                    · {row.matched} of {row.checks} answers and choices matched
                  </span>
                )}
                {row.quality !== undefined && (
                  <div className="scanner-evidence">
                    <span>
                      Scan quality <b>{row.quality}/100</b>
                    </span>
                    {row.adjusted !== undefined && (
                      <span>
                        Questions realigned <b>{row.adjusted}</b>
                      </span>
                    )}
                    {row.weakestMark !== undefined && (
                      <span>
                        Lightest filled circle <b>{Math.round(100 * row.weakestMark)}%</b>
                      </span>
                    )}
                    {row.strongestBlank !== undefined && (
                      <span>
                        Darkest empty circle <b>{Math.round(100 * row.strongestBlank)}%</b>
                      </span>
                    )}
                  </div>
                )}
                {row.issues.slice(0, 4).map((text, j) => (
                  <p key={j}>{text}</p>
                ))}
                {row.issues.length > 4 && <small>{row.issues.length - 4} more in the CSV</small>}
              </div>
            ))}
            {result.rows.some((row) => row.quality !== undefined) && (
              <small>
                Scan quality compares alignment, contrast, code readability and resolution. It does not
                predict marking accuracy.
                {result.rows.some((row) => row.weakestMark !== undefined) &&
                  ' Ink percentages compare the multiple-choice circles in the test pattern. Aim for a large gap between filled and empty circles.'}
              </small>
            )}
          </div>
        )}
        <details open={manual} key={String(manual)}>
          <summary>Marking pattern for {paper.code}</summary>
          <MarkGuide paper={paper} />
        </details>
        <small>
          Use the scans from your printer and scanner. Opening the original PDF here only checks the digital
          file.
        </small>
      </div>
    </Modal>
  )
}
