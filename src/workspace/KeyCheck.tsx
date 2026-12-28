import { useState } from 'react'
import { ArrowRight, Check, ClipboardCheck, ClipboardPaste, Download, FileSpreadsheet } from 'lucide-react'
import type { Paper } from '../core/types'
import { isNumeric } from '../core/response'
import { filename } from '../core/io'
import { inputFile, Modal, NoticeBox, useDesk } from '../ui/common'
import { compareKey, keyTemplate } from './key'
import './key.css'

export function KeyCheck({
  paper,
  apply,
  locate,
}: {
  paper: Paper
  apply: (key: string[]) => void
  locate: (index: number) => void
}) {
  const { save } = useDesk()
  const [purpose, show] = useState<'verify' | 'paste'>()
  const [entry, write] = useState('')
  const [reveal, view] = useState(false)
  const [problem, report] = useState('')
  const numeric = paper.questions.some(isNumeric)
  const written = paper.questions.filter((q) => q.mode === 'written').length
  const verify = purpose === 'verify'
  const { count, error, values, differences } = compareKey(paper, entry)
  const valid = !!values.length && !problem
  const visible = valid && (!verify || reveal)
  function open(action: 'verify' | 'paste') {
    write(
      action === 'verify'
        ? ''
        : paper.questions.map((q) => (q.mode === 'written' ? 'W' : q.correct)).join(' ')
    )
    view(false)
    report('')
    show(action)
  }
  function close() {
    show(undefined)
    write('')
    view(false)
  }
  async function read() {
    const [file] = await inputFile('.csv,.tsv,.txt')
    if (!file) return
    view(false)
    write('')
    report('')
    if (file.size > 30000) return report('Choose a key file with one row for each question, up to 30 KB.')
    try {
      write(await file.text())
    } catch {
      report('Could not read this file. Paste the values instead.')
    }
  }
  if (written === paper.questions.length) return <small>Staff award the marks on this paper.</small>
  return (
    <>
      <div className="row gap8">
        <button className="btn small" onClick={() => open('verify')}>
          <ClipboardCheck /> Check key
        </button>
        <button className="btn small" onClick={() => open('paste')}>
          <ClipboardPaste /> Paste key
        </button>
      </div>
      {purpose && (
        <Modal
          title={(verify ? 'Check answer key' : 'Paste answer key') + ' · ' + paper.code}
          onClose={close}
          width={600}
          actions={
            <>
              <button className="btn" onClick={close}>
                {verify && reveal ? 'Done' : 'Cancel'}
              </button>
              {verify && !reveal && (
                <button className="btn primary" disabled={!valid} onClick={() => view(true)}>
                  Compare answers
                </button>
              )}
              {!verify && (
                <button
                  className="btn primary"
                  disabled={!valid}
                  onClick={() => {
                    apply(values)
                    close()
                  }}
                >
                  <Check /> Use key
                </button>
              )}
            </>
          }
        >
          <div className="stack compare-key">
            <p>
              {verify
                ? 'Enter the answers independently from your source to check this draft. Comparing leaves every answer unchanged.'
                : 'Review the changes below. Use key copies the answers into your draft. Select Apply changes to save.'}
            </p>
            <div className="actions">
              <button className="btn small" onClick={read}>
                <FileSpreadsheet /> Open key file
              </button>
              <button
                className="btn small"
                onClick={() =>
                  void save(filename(paper.code) + ' key template.csv', keyTemplate(paper)).catch(() =>
                    report('The CSV template could not be saved. Try another location.')
                  )
                }
              >
                <Download /> Blank CSV template
              </button>
            </div>
            <label className="stack tight">
              <b>
                {paper.title} · {paper.questions.length} questions
              </b>
              <textarea
                className="input mono"
                rows={4}
                autoFocus
                spellCheck={false}
                aria-label={numeric ? 'Answer key values' : 'Answer letters'}
                value={entry}
                onChange={(e) => {
                  write(e.target.value)
                  view(false)
                  report('')
                }}
              />
              <small>
                {numeric
                  ? 'Separate answers with spaces or commas, or paste numbered lines.'
                  : 'Enter a continuous string, separate entries with spaces or commas, or paste numbered lines such as 1. A.'}{' '}
                Use <b>AC</b> for two letters on one question.
                {paper.questions.some((q) => q.mode === 'integer') && (
                  <> Enter each integer in full without thousands separators.</>
                )}
                {!!written && (
                  <>
                    {' '}
                    Use <b>W</b> for each written question. Check its maximum separately.
                  </>
                )}
              </small>
            </label>
            <div aria-live="polite" className={'row gap12 wrap ' + (error || problem ? 'error' : 'accent')}>
              <b>
                {count} of {paper.questions.length}
              </b>
              <span>{problem || error || (verify && !reveal && valid ? 'Ready to compare' : '')}</span>
            </div>
            {visible &&
              (differences.length === 0 ? (
                <NoticeBox type="ok">
                  {written
                    ? count -
                      written +
                      (count - written === 1 ? ' keyed answer matches. ' : ' keyed answers match. ')
                    : 'All ' + count + ' answers match the current key. '}
                  Check marking rules separately.
                </NoticeBox>
              ) : (
                <div className="stack tight">
                  <h3>
                    {differences.length} {differences.length === 1 ? 'answer differs' : 'answers differ'}
                  </h3>
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Question</th>
                          <th>In draft</th>
                          <th>Entered</th>
                          <th>Marking</th>
                          {verify && <th>Inspect</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {differences.map(({ index: i, current, entered }) => {
                          const q = paper.questions[i]
                          return (
                            <tr key={i}>
                              <td>
                                <b>Q{i + 1}</b>
                              </td>
                              <td className="mono">{current || '–'}</td>
                              <td className="mono">{entered}</td>
                              <td>
                                {q.voided === 'drop'
                                  ? 'Dropped'
                                  : q.voided === 'credit'
                                    ? 'Full credit'
                                    : q.mode === 'integer'
                                      ? 'Integer'
                                      : q.mode === 'all'
                                        ? 'Shade all'
                                        : (verify ? current : entered).length > 1
                                          ? 'Any of'
                                          : 'One'}
                              </td>
                              {verify && (
                                <td>
                                  <button
                                    className="link"
                                    aria-label={'Inspect Q' + (i + 1)}
                                    onClick={() => {
                                      close()
                                      locate(i)
                                    }}
                                  >
                                    View <ArrowRight size={14} />
                                  </button>
                                </td>
                              )}
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <small>
                    {verify
                      ? 'Check the source before editing. The comparison covers answer values only.'
                      : 'Points, question modes and partial credit stay as they are.'}
                  </small>
                </div>
              ))}
          </div>
        </Modal>
      )}
    </>
  )
}
