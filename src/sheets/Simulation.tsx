import { useState } from 'react'
import { Download, ScanLine } from 'lucide-react'
import type { Paper, Preset } from '../core/types'
import { workerRead } from '../core/batch'
import { jpeg, openPDF, scanPixels } from '../core/render'
import { filename } from '../core/io'
import { makeSheets } from '../scan/sheets'
import { errorText, Modal, NoticeBox, useDesk } from '../ui/common'
import {
  automaticQuestion,
  checkScanner,
  scannerCopies,
  scannerCsv,
  type TestPage,
} from '../workspace/scannerCheck'
import { simulate, trialOptions, type Trial } from './simulate'

export function Simulation({ paper, preset, close }: { paper: Paper; preset: Preset; close: () => void }) {
  const { save } = useDesk()
  const [trial, setTrial] = useState<Trial>(trialOptions[1].values)
  const [error, setError] = useState('')
  const [progress, report] = useState('')
  const [output, show] = useState<{ images: string[]; check: ReturnType<typeof checkScanner> }>()
  const [side, select] = useState(0)
  const [zoom, enlarge] = useState(false)
  const manual = paper.questions.filter((q) => !automaticQuestion(q)).length
  const match = trialOptions.findIndex((t) => t.values === trial)
  function change(next: Trial) {
    setTrial(next)
    show(undefined)
    setError('')
  }
  async function start() {
    show(undefined)
    setError('')
    report('Generating test sheets…')
    try {
      const pdf = await openPDF(await makeSheets(preset, scannerCopies(paper, false)))
      const pages: TestPage[] = [],
        images: string[] = []
      try {
        for (let p = 1; p <= 2; p++) {
          report('Checking pattern ' + (p === 1 ? 'A' : 'B') + '…')
          const actual = simulate(await scanPixels(pdf, p), trial)
          images.push(jpeg(actual, 0.94))
          const pixels = new ImageData(new Uint8ClampedArray(actual.data), actual.width, actual.height)
          const worker = new Worker(new URL('../core/reader.worker.ts', import.meta.url), { type: 'module' })
          try {
            const read = await workerRead(worker, pixels, [paper], 'standard')
            pages.push({ source: 'Simulation', page: p, read })
          } finally {
            worker.terminate()
          }
        }
      } finally {
        await pdf.destroy()
      }
      show({ check: checkScanner(paper, pages), images })
      select(0)
    } catch (e) {
      setError(errorText(e))
    } finally {
      report('')
    }
  }
  const row = output?.check.rows[side]
  return (
    <Modal
      title="Simulate a scan"
      width={850}
      onClose={progress ? undefined : close}
      actions={
        <div className="split wrap">
          <small>No pages or marks enter your competition.</small>
          <div className="actions">
            {output && (
              <button
                className="btn"
                onClick={() =>
                  void save(
                    filename(paper.code) + ' simulated scan.csv',
                    scannerCsv(paper, output.check)
                  ).catch((e) => setError(errorText(e)))
                }
              >
                <Download /> Save check CSV
              </button>
            )}
            <button className="btn" disabled={!!progress} onClick={close}>
              Done
            </button>
          </div>
        </div>
      }
    >
      <div className="sd-trial">
        <div className="stack">
          <p>
            Check the current design against two generated patterns with the standard scanner settings. Try a
            real print and scan before an event.
          </p>
          <fieldset disabled={!!progress} className="sd-controls stack tight">
            <legend className="eyebrow">Scan conditions</legend>
            <select
              className="input"
              aria-label="Scan conditions"
              value={match}
              onChange={(e) => change(trialOptions[Number(e.target.value)].values)}
            >
              {trialOptions.map(({ title }, i) => (
                <option key={title} value={i}>
                  {title}
                </option>
              ))}
              <option value="-1" disabled>
                Custom
              </option>
            </select>
            {(
              [
                ['angle', 'Rotation', -9, 9, '°'],
                ['blur', 'Blur radius', 0, 5, ' px'],
                ['contrast', 'Contrast', 15, 100, '%'],
                ['taper', 'Perspective', -9, 9, '%'],
                ['shadow', 'Shadow', 0, 75, '%'],
              ] as const
            ).map(([key, label, min, max, unit]) => (
              <label className="sd-slider" key={key}>
                <span>{label}</span>
                <output>
                  {trial[key]}
                  {unit}
                </output>
                <input
                  aria-label={label}
                  type="range"
                  min={min}
                  max={max}
                  value={trial[key]}
                  onChange={(e) => change({ ...trial, [key]: e.target.valueAsNumber })}
                />
              </label>
            ))}
          </fieldset>
          <button className="btn primary" onClick={() => void start()} disabled={!!progress}>
            <ScanLine /> {progress || 'Run simulation'}
          </button>
          {manual > 0 && (
            <small>
              {manual} {manual === 1 ? 'question requires' : 'questions require'} a manual entry. Only the
              page codes, shaded answers and choices are tested.
            </small>
          )}
        </div>
        <div className="stack tight" aria-live="polite">
          {!!error && <NoticeBox type="warn">{error}</NoticeBox>}
          {!output && !error && (
            <div className="sd-trial-empty">
              <ScanLine size={42} />
              <h3>{progress || paper.code + ' · simulated sheets'}</h3>
              <p>
                The reader checks pixels from temporary PDFs. The patterns are independent of your answer key.
              </p>
            </div>
          )}
          {output && row && (
            <>
              <NoticeBox type={output.check.pass ? 'ok' : 'warn'}>
                {output.check.pass ? 'Both test pages matched.' : 'Check the test pages.'}
                {!!output.check.missing.length && ' Missing ' + output.check.missing.join(' and ') + '.'}
              </NoticeBox>
              <div className="actions">
                {output.check.rows.map((r, i) => (
                  <button
                    key={i}
                    className={'btn small' + (side === i ? ' primary' : '')}
                    aria-pressed={side === i}
                    onClick={() => select(i)}
                  >
                    Test {i ? 'B' : 'A'} {r.checks ? '· ' + r.matched + ' / ' + r.checks : ''}
                  </button>
                ))}
                <button className="link" onClick={() => enlarge(!zoom)}>
                  {zoom ? 'Fit page' : 'Zoom in'}
                </button>
              </div>
              {row.issues.map((item, i) => (
                <small className="gold" key={i}>
                  {item}
                </small>
              ))}
              {row.quality !== undefined && (
                <small>
                  Scan quality {row.quality}/100 · {row.adjusted ?? 0} question rows realigned
                </small>
              )}
              <div className={'sd-trial-image' + (zoom ? ' sd-large' : '')} tabIndex={0}>
                <img src={output.images[side]} alt={'Simulated test page ' + (side ? 'B' : 'A')} />
              </div>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
