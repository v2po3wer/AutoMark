import { useMemo, useState } from 'react'
import { ArrowRight, AtSign, ChevronLeft, ChevronRight } from 'lucide-react'
import { Labeled, Modal, NoticeBox, SearchBox, useDesk } from '../ui/common'
import {
  addressPreview,
  addressRuleSchema,
  defaultPattern,
  patternProblem,
  reservedAddresses,
  ruleFor,
  type Correction,
  type Corrections,
  type Mapping,
  type ReviewedBatch,
} from './rule'
import './generator.css'

const pageSize = 50
const countText = (n: number) => n + (n === 1 ? ' address' : ' addresses')

export function Generator({
  batch,
  change,
}: {
  batch?: ReviewedBatch
  change: (next?: ReviewedBatch) => void
}) {
  const { results } = useDesk()
  const [open, show] = useState(false)
  const missing = results.filter((r) => !r.script.email.trim()).length
  if (!missing) return null
  return (
    <>
      <div className="card padded split wrap address-bar">
        <div className="row gap12">
          <span className="glyph">
            <AtSign />
          </span>
          <div>
            <h2>School email addresses</h2>
            <p>
              {batch
                ? countText(batch.addresses.size) +
                  ' in use until you leave Print & email. Only the rule is saved.'
                : countText(missing) +
                  ' missing across all papers. Use a school rule or enter addresses in Review.'}
            </p>
          </div>
        </div>
        <div className="actions">
          {batch && (
            <button className="btn quiet" onClick={() => change()}>
              Clear generated
            </button>
          )}
          <button className="btn" onClick={() => show(true)}>
            {batch ? 'Review addresses' : 'Generate addresses'} <ArrowRight />
          </button>
        </div>
      </div>
      {open && (
        <Editor
          batch={batch}
          cancel={() => show(false)}
          apply={(next) => {
            change(next)
            show(false)
          }}
        />
      )}
    </>
  )
}

function Editor({
  batch,
  cancel,
  apply,
}: {
  batch?: ReviewedBatch
  cancel: () => void
  apply: (next: ReviewedBatch) => void
}) {
  const { project, results, update, notify } = useDesk()
  const [rule, setRule] = useState(() => ruleFor(project.preset.papers, project.addressRule))
  const [edits, setEdits] = useState<Corrections>(() => batch?.edits || new Map())
  const [review, showReview] = useState(!!batch)
  const [checked, verify] = useState(false)
  const [query, search] = useState('')
  const [page, go] = useState(0)
  const [issuesOnly, issues] = useState(false)
  const [activeRow, editing] = useState('')
  const [discard, askDiscard] = useState(false)
  const reserved = useMemo(() => reservedAddresses(project), [project])
  const { proposals, usable } = useMemo(
    () =>
      review
        ? addressPreview(results, reserved, rule, edits)
        : { proposals: [], usable: new Map<string, string>() },
    [results, reserved, rule, edits, review]
  )
  const missing = new Set(results.filter((r) => !r.script.email.trim()).map((r) => r.paper.id))
  const sources = rule.papers.filter((m) => missing.has(m.id))
  const form = /\{(form|group)\}/.test(rule.pattern)
  const year = /\{(yy|year)\}/.test(rule.pattern)
  const patternError = patternProblem(rule.pattern)
  const invalid = !addressRuleSchema.safeParse(rule).success
  const domainError = !addressRuleSchema.shape.domain.safeParse(rule.domain).success
  const filtered = proposals.filter(
    (p) =>
      (!issuesOnly || p.issue || p.row.script.id === activeRow) &&
      [p.row.student, p.row.paper.code, p.row.script.studentCode]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
  )
  const last = Math.max(0, Math.ceil(filtered.length / pageSize) - 1)
  const index = Math.min(page, last)
  const blocked = proposals.length - usable.size
  function correct(id: string, patch: Correction) {
    // Keep an edited row visible until the next edit, including while typing the last two digits of a year.
    editing(id)
    verify(false)
    setEdits(new Map(edits).set(id, { ...edits.get(id), ...patch }))
  }
  function mapPaper(id: string, patch: Partial<Mapping>) {
    setRule({ ...rule, papers: rule.papers.map((m) => (m.id === id ? { ...m, ...patch } : m)) })
  }
  function close() {
    if (edits.size && edits !== batch?.edits) askDiscard(true)
    else cancel()
  }
  function applyChecked() {
    if (!review || invalid || !checked || !usable.size) return
    update({ addressRule: rule }, 'Saved the school email rule.', false)
    apply({ rule, results, roster: project.roster, edits, addresses: usable })
    notify(countText(usable.size) + ' ready. No messages sent.')
  }

  return (
    <Modal
      title={review ? 'Review school addresses' : 'Generate school addresses'}
      width={900}
      onClose={close}
      actions={
        discard ? (
          <>
            <b className="grow">Discard changes to these addresses?</b>
            <button className="btn" onClick={() => askDiscard(false)}>
              Keep editing
            </button>
            <button className="btn danger" onClick={cancel}>
              Discard
            </button>
          </>
        ) : review ? (
          <>
            <button
              className="btn"
              onClick={() => {
                verify(false)
                showReview(false)
                search('')
                issues(false)
                go(0)
              }}
            >
              <ChevronLeft /> Edit rule
            </button>
            <label className="check grow">
              <input
                type="checkbox"
                checked={checked}
                disabled={!usable.size}
                onChange={(e) => verify(e.target.checked)}
              />{' '}
              I have checked the addresses against school records.
            </label>
            <button
              className="btn primary"
              disabled={!checked || !usable.size || invalid}
              onClick={applyChecked}
            >
              Use {countText(usable.size)}
            </button>
          </>
        ) : (
          <>
            <button className="btn quiet" onClick={close}>
              Cancel
            </button>
            <button className="btn primary" disabled={invalid} onClick={() => showReview(true)}>
              Preview addresses <ArrowRight />
            </button>
          </>
        )
      }
    >
      {!review ? (
        <div className="stack">
          <p>
            Fill only missing addresses for scored pupils across all papers. Existing addresses stay
            unchanged. Preview and check the suggestions before using them.
          </p>
          <div className="row gap12">
            <Labeled label="Address pattern" extra="grow">
              <input
                className="input address-pattern"
                spellCheck={false}
                value={rule.pattern}
                maxLength={180}
                onChange={(e) => setRule({ ...rule, pattern: e.target.value })}
              />
            </Labeled>
            <span className="address-at">@</span>
            <Labeled label="School domain" extra="grow">
              <input
                className="input"
                placeholder="example.org"
                spellCheck={false}
                autoComplete="off"
                maxLength={253}
                value={rule.domain}
                onChange={(e) =>
                  setRule({ ...rule, domain: e.target.value.trim().replace(/^@/, '').toLowerCase() })
                }
              />
            </Labeled>
          </div>
          {(patternError || (rule.domain && domainError)) && (
            <small className="error">{patternError || 'Use the domain only, such as example.org.'}</small>
          )}
          <div className="address-guide stack tight">
            <div className="split wrap">
              <b>Alex Smith · 7B · joined 2025 → asmith_b25@example.org</b>
              <button className="link" onClick={() => setRule({ ...rule, pattern: defaultPattern })}>
                Use example pattern
              </button>
            </div>
            <div className="row wrap gap8">
              {Object.entries({
                initial: 'a',
                first: 'alex',
                surname: 'smith',
                form: 'b',
                group: '7b',
                yy: '25',
                year: '2025',
                code: 'pupil code',
              }).map(([tag, example]) => (
                <button
                  key={tag}
                  className="btn small"
                  title={'Append {' + tag + '}'}
                  onClick={() => setRule({ ...rule, pattern: rule.pattern + '{' + tag + '}' })}
                  disabled={rule.pattern.length + tag.length + 2 > 180}
                >
                  <code>{'{' + tag + '}'}</code> {example}
                </button>
              ))}
            </div>
            <small>
              Click a tag to append it. Names use the first and last words in lower case. Accents, spaces and
              apostrophes are removed.
            </small>
            <div className="row gap16 wrap">
              <label className="check">
                <input
                  type="checkbox"
                  checked={rule.surnameFirst}
                  onChange={(e) => setRule({ ...rule, surnameFirst: e.target.checked })}
                />{' '}
                Surname comes first
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={rule.keepHyphens}
                  onChange={(e) => setRule({ ...rule, keepHyphens: e.target.checked })}
                />{' '}
                Keep hyphens in names
              </label>
            </div>
          </div>
          {(form || year) && (
            <div className="stack tight">
              <h3>Where to find the details</h3>
              {sources.map((mapping) => {
                const paper = project.preset.papers.find((p) => p.id === mapping.id)!
                const choices = paper.fields
                  .filter((f) => f.role === 'other')
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))
                return (
                  <div key={mapping.id} className="address-source">
                    <b>{paper.code}</b>
                    {form && (
                      <Labeled label="Form field">
                        <select
                          className="input"
                          aria-label={'Form field for ' + paper.code}
                          value={mapping.formField}
                          onChange={(e) => mapPaper(mapping.id, { formField: e.target.value })}
                        >
                          <option value="">Type in preview</option>
                          {choices}
                        </select>
                      </Labeled>
                    )}
                    {year && (
                      <Labeled label="Year joined source">
                        <select
                          className="input"
                          aria-label={'Year joined source for ' + paper.code}
                          value={mapping.yearField}
                          onChange={(e) => mapPaper(mapping.id, { yearField: e.target.value, joined: '' })}
                        >
                          <option value="">Same year for paper</option>
                          {choices}
                        </select>
                      </Labeled>
                    )}
                    {year && !mapping.yearField && (
                      <Labeled label="Year joined">
                        <input
                          className="input"
                          inputMode="numeric"
                          aria-label={'Year joined for ' + paper.code}
                          maxLength={4}
                          value={mapping.joined}
                          placeholder="e.g. 2025"
                          onChange={(e) => mapPaper(mapping.id, { joined: e.target.value.trim() })}
                        />
                      </Labeled>
                    )}
                  </div>
                )
              })}
              {form && sources.some((m) => !m.formField) && (
                <NoticeBox>
                  A set may mix forms. Enter missing forms in the preview, or add a Form field in Papers &amp;
                  keys before printing new sheets.
                </NoticeBox>
              )}
              {year && (
                <small>
                  Leave the year blank to enter it per pupil in the preview. Use four digits for {'{year}'}{' '}
                  and two or four for {'{yy}'}.
                </small>
              )}
            </div>
          )}
          {!patternError && !domainError && invalid && (
            <small className="error">
              Check the joining years. Use two or four digits, or leave them blank.
            </small>
          )}
          <small>
            Applying the addresses saves the rule in this project. Suggestions and individual edits are
            cleared when you leave Print &amp; email.
          </small>
        </div>
      ) : (
        <div className="stack tight">
          <div className="split wrap">
            <b>
              {usable.size} ready to check · {blocked} left blank · {results.length - proposals.length}{' '}
              unchanged
            </b>
            <small>All papers</small>
          </div>
          <p>
            Check every address before use. Type a full address at <b>{rule.domain}</b> for exceptions.
            Repeated or unresolved addresses stay blank. Only the rule is saved. Applying addresses sends no
            messages.
          </p>
          <div className="split wrap">
            <SearchBox
              placeholder="Find pupil or paper"
              value={query}
              onChange={(s) => {
                search(s)
                go(0)
              }}
            />
            <label className="check">
              <input
                type="checkbox"
                checked={issuesOnly}
                onChange={(e) => {
                  editing('')
                  issues(e.target.checked)
                  go(0)
                }}
              />{' '}
              Needs attention ({blocked})
            </label>
            {last > 0 && (
              <div className="row gap8">
                <button
                  className="icon-btn"
                  aria-label="Previous addresses"
                  disabled={!index}
                  onClick={() => go(index - 1)}
                >
                  <ChevronLeft />
                </button>
                {index + 1} / {last + 1}
                <button
                  className="icon-btn"
                  aria-label="Next addresses"
                  disabled={index >= last}
                  onClick={() => go(index + 1)}
                >
                  <ChevronRight />
                </button>
              </div>
            )}
          </div>
          <div className="table-wrap address-list" key={index}>
            <table className="table">
              <thead>
                <tr>
                  <th>Pupil</th>
                  {form && <th>Form</th>}
                  {year && <th>Joined</th>}
                  <th>School address</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(index * pageSize, (index + 1) * pageSize).map((item) => {
                  const { row, issue } = item
                  const id = row.script.id
                  const edit = edits.get(id)
                  const fixed = edit?.address !== undefined
                  return (
                    <tr key={id}>
                      <td>
                        <b>{row.student}</b>
                        <br />
                        <small>
                          {row.paper.code} · {row.script.studentCode || 'Page ' + row.script.page}
                        </small>
                      </td>
                      {form && (
                        <td className="address-value">
                          <input
                            className="input"
                            disabled={fixed}
                            aria-label={'Form for ' + row.student}
                            value={item.form}
                            maxLength={64}
                            onChange={(e) => correct(id, { form: e.target.value })}
                          />
                        </td>
                      )}
                      {year && (
                        <td className="address-value">
                          <input
                            className="input"
                            disabled={fixed}
                            aria-label={'Joined for ' + row.student}
                            value={item.joined}
                            inputMode="numeric"
                            maxLength={4}
                            onChange={(e) => correct(id, { joined: e.target.value })}
                          />
                        </td>
                      )}
                      <td>
                        <input
                          className="input"
                          aria-label={'Address for ' + row.student}
                          autoComplete="off"
                          spellCheck={false}
                          maxLength={254}
                          value={edit?.address ?? item.address}
                          placeholder="Enter address"
                          onChange={(e) => correct(id, { address: e.target.value })}
                        />
                        {issue && <small className="error">{issue} </small>}
                        {fixed && (
                          <button className="link" onClick={() => correct(id, { address: undefined })}>
                            Undo override
                          </button>
                        )}
                        {item.checkName && (
                          <button className="link" onClick={() => correct(id, { address: item.address })}>
                            Name checked
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!filtered.length && <div className="padded muted">No matching pupils.</div>}
          </div>
          <small>
            This applies all valid addresses across all papers, including filtered rows. Choose recipients
            after this step.
          </small>
        </div>
      )}
    </Modal>
  )
}
