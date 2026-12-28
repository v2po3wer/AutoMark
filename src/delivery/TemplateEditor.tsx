import { useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Braces,
  Plus,
  Trash2,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Mail,
  Save,
  Undo2,
} from 'lucide-react'
import { mailSubject, mailText, validMailbox } from '../core/mail'
import type { Result } from '../core/types'
import { Labeled, NoticeBox, Numeric, errorText, useDesk } from '../ui/common'
import { recipientMessage } from './directory'
import { packetContents } from './dispatch'
import { emptyCommunications } from './preferences'
import type { Campaign } from './mailRun'
import {
  type Paragraph,
  MAX_MESSAGE,
  MAX_PARAGRAPHS,
  splitParagraphs,
  joinParagraphs,
  moveParagraph,
} from './paragraphs'

const fields = [
  ['name', 'Name'],
  ['code', 'Candidate code'],
  ['paper', 'Paper code'],
  ['title', 'Paper title'],
  ['year', 'Year'],
  ['score', 'Score'],
  ['maximum', 'Maximum mark'],
  ['rank', 'Rank'],
  ['cohort', 'Cohort size'],
  ['percentile', 'Percentile'],
  ['award', 'Award'],
  ['rounds', 'All invitations'],
  ['round', 'First invitation'],
  ['details', 'Invitation details'],
  ['date', 'Date'],
  ['time', 'Time'],
  ['venue', 'Venue'],
  ['replyTo', 'Reply contact'],
  ['replyBy', 'Reply deadline'],
  ['competition', 'Competition'],
  ['season', 'Season'],
  ['organisation', 'Organisation'],
]

type Template = { subject: string; body: string }
type Props = {
  campaign: Campaign
  chosen: Result[]
  errors: Map<string, string>
  from: string
  selected: string
  select: (id: string) => void
  preview: (row: Result) => void
  setFrom: (s: string) => void
  edit: (template: Template) => void
  changed: boolean
  pending: boolean
}
export const defaultTemplate = { subject: mailSubject, body: mailText }

export function TemplateEditor({
  campaign,
  chosen,
  errors,
  from,
  selected,
  select,
  preview,
  setFrom,
  edit,
  changed,
  pending,
}: Props) {
  const { project, update, notify, current } = useDesk()
  const { subject, body } = campaign
  const subjectBox = useRef<HTMLInputElement>(null),
    bodyBox = useRef<HTMLTextAreaElement>(null)
  const [target, focus] = useState<'subject' | 'body' | number>('body')
  const [stored, arrange] = useState<Paragraph[]>()
  const parts = stored && joinParagraphs(stored) === body ? stored : undefined
  const paragraphInputs = useRef(new Map<number, HTMLTextAreaElement>())
  const chosenPart = parts?.find((part) => part.id === target) ?? parts?.[0]
  function toggleParagraphs() {
    const next = parts ? undefined : splitParagraphs(body)
    if (next && next.length > MAX_PARAGRAPHS) {
      notify(
        'The paragraph editor supports up to ' +
          MAX_PARAGRAPHS +
          ' sections. Keep editing this message as text.',
        'info'
      )
      return
    }
    arrange(next)
    focus('body')
  }
  function applyParts(next: Paragraph[], selectId?: number) {
    const value = joinParagraphs(next)
    if (value.length > MAX_MESSAGE) {
      notify('Keep the message template within ' + MAX_MESSAGE + ' characters.', 'error')
      return
    }
    arrange(next)
    edit({ subject, body: value })
    if (selectId !== undefined) {
      focus(selectId)
      requestAnimationFrame(() => paragraphInputs.current.get(selectId)?.focus())
    }
  }
  function editPart(id: number, text: string) {
    if (parts) applyParts(parts.map((item) => (item.id === id ? { ...item, text } : item)))
  }
  function append() {
    if (!parts || parts.length >= MAX_PARAGRAPHS) return
    const id = Math.max(...parts.map((p) => p.id)) + 1
    applyParts([...parts, { id, text: '', gap: '\n\n' }], id)
  }
  const [token, choose] = useState('name')
  const choices = useMemo(() => {
    const other = [
      ...new Set(
        project.preset.papers.flatMap((p) =>
          p.fields.filter((f) => f.role === 'other' && !/[{}]/.test(f.label)).map((f) => f.label)
        )
      ),
    ]
    return [...fields, ...other.map((label) => ['field.' + label, 'Field · ' + label])]
  }, [project.preset.papers])
  const n = Math.max(
    0,
    chosen.findIndex((r) => r.script.id === selected)
  )
  const row = chosen[n]
  const { mail, error } = useMemo(() => {
    if (!row) return {}
    try {
      return { mail: recipientMessage(project, row, campaign.contacts, subject, body) }
    } catch (e) {
      return { error: errorText(e) }
    }
  }, [campaign.contacts, project, row, subject, body])
  const problem = chosen.find((r) => errors.has(r.script.id))
  const setSample = (i: number) => select(chosen[i].script.id)
  function insert() {
    const input =
      target === 'subject'
        ? subjectBox.current
        : chosenPart
          ? paragraphInputs.current.get(chosenPart.id)
          : bodyBox.current
    if (!input) return
    const value = input.value,
      start = input.selectionStart ?? value.length,
      end = input.selectionEnd ?? start
    const tag = '{{' + token + '}}'
    const next = value.slice(0, start) + tag + value.slice(end)
    if (next.length > input.maxLength) {
      notify('Shorten the text before inserting a field.', 'error')
      return
    }
    if (target === 'subject') edit({ subject: next, body })
    else if (chosenPart) editPart(chosenPart.id, next)
    else edit({ subject, body: next })
    requestAnimationFrame(() => {
      input.focus()
      input.setSelectionRange(start + tag.length, start + tag.length)
    })
  }
  function save() {
    const state = current().communications || emptyCommunications
    update(
      { communications: { ...state, template: { subject, body } } },
      'Saved the unmerged email template in the project.',
      false
    )
    notify('Template saved to this project.')
  }
  return (
    <>
      <div className="row gap12">
        <span className="glyph">
          <Mail />
        </span>
        <h2>Personal message</h2>
      </div>
      <Labeled label="School sender address">
        <input
          type="email"
          placeholder="organiser@example.org"
          className="input"
          autoComplete="off"
          value={from}
          onChange={(e) => setFrom(e.target.value.trim())}
        />
      </Labeled>
      <div className="stack tight com-insert">
        <div className="split gap8">
          <select
            aria-label="Message field"
            className="input grow"
            value={token}
            onChange={(e) => choose(e.target.value)}
          >
            {choices.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <button className="btn small" onClick={insert}>
            <Braces />
            Insert
          </button>
        </div>
        <small>
          Insert into{' '}
          {target === 'subject'
            ? 'the subject'
            : chosenPart && parts
              ? 'paragraph ' + (parts.indexOf(chosenPart) + 1)
              : 'the message'}{' '}
          at the cursor. Select text to replace it.
        </small>
      </div>
      <Labeled label="Subject">
        <input
          ref={subjectBox}
          className="input"
          value={subject}
          maxLength={400}
          onFocus={() => focus('subject')}
          onChange={(e) => edit({ subject: e.target.value, body })}
        />
      </Labeled>

      <div className="split gap8 wrap">
        <small>{body.length.toLocaleString('en-GB')} / 5,000 characters</small>
        <button className="link" onClick={toggleParagraphs}>
          {parts ? 'Edit text' : 'Edit paragraphs'}
        </button>
      </div>
      {parts ? (
        <div className="stack tight com-parts">
          <small>Move or edit each paragraph. The message will be sent as plain text.</small>
          {parts.map((part, i) => {
            const label = 'Paragraph ' + (i + 1)
            return (
              <div className="com-part" key={part.id}>
                <div className="split gap8">
                  <label htmlFor={'paragraph-' + part.id}>{label}</label>
                  <div className="row">
                    <button
                      className="icon-btn"
                      aria-label={'Move paragraph ' + (i + 1) + ' up'}
                      disabled={!i}
                      onClick={() => applyParts(moveParagraph(parts, i, -1), part.id)}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      className="icon-btn"
                      aria-label={'Move paragraph ' + (i + 1) + ' down'}
                      disabled={i + 1 === parts.length}
                      onClick={() => applyParts(moveParagraph(parts, i, 1), part.id)}
                    >
                      <ArrowDown />
                    </button>
                    <button
                      className="icon-btn"
                      aria-label={'Remove paragraph ' + (i + 1)}
                      disabled={parts.length === 1}
                      onClick={() =>
                        applyParts(
                          parts.filter((_, index) => i !== index),
                          parts[i + 1]?.id ?? parts[i - 1]?.id
                        )
                      }
                    >
                      <Trash2 />
                    </button>
                  </div>
                </div>
                <textarea
                  aria-label={label}
                  id={'paragraph-' + part.id}
                  ref={(input) => {
                    if (input) paragraphInputs.current.set(part.id, input)
                    else paragraphInputs.current.delete(part.id)
                  }}
                  className="input"
                  rows={Math.max(2, Math.min(6, Math.ceil(part.text.length / 34)))}
                  value={part.text}
                  maxLength={MAX_MESSAGE - body.length + part.text.length}
                  onFocus={() => focus(part.id)}
                  onChange={(e) => editPart(part.id, e.target.value)}
                />
              </div>
            )
          })}
          <button
            className="btn small"
            disabled={parts.length >= MAX_PARAGRAPHS || body.length + 2 > MAX_MESSAGE}
            onClick={append}
          >
            <Plus /> Add paragraph
          </button>
        </div>
      ) : (
        <Labeled label="Message">
          <textarea
            ref={bodyBox}
            className="input"
            rows={8}
            maxLength={MAX_MESSAGE}
            value={body}
            onFocus={() => focus('body')}
            onChange={(e) => edit({ subject, body: e.target.value })}
          />
        </Labeled>
      )}
      <div className="row gap8 wrap">
        <button
          className="btn small"
          onClick={save}
          disabled={pending || !changed || !!errors.size || !subject.trim() || !body.trim() || !chosen.length}
        >
          <Save />
          Save template
        </button>
        {changed && (
          <button className="link" onClick={() => edit(project.communications?.template || defaultTemplate)}>
            <Undo2 size={14} />
            Revert
          </button>
        )}
        {(subject !== mailSubject || body !== mailText) && (
          <button className="link" onClick={() => edit(defaultTemplate)}>
            Use default
          </button>
        )}
      </div>
      <small>
        {changed
          ? 'Unapplied edits are used for this batch. Save to reuse them.'
          : 'The saved message is a template. Check every inserted field.'}{' '}
        Sender and login details stay out of the project.
      </small>
      {!!row && (
        <div className="email-proof stack tight">
          <div className="split gap8">
            <b>
              Preview {n + 1} of {chosen.length}
            </b>
            <div className="row gap4">
              <button
                className="icon-btn"
                disabled={!n}
                aria-label="Previous message"
                onClick={() => setSample(n - 1)}
              >
                <ChevronLeft />
              </button>
              <button
                className="icon-btn"
                disabled={n + 1 >= chosen.length}
                aria-label="Next message"
                onClick={() => setSample(n + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          </div>
          {chosen.length > 500 ? (
            <label className="split gap8">
              <span>
                {row.student} · {row.paper.code} · {row.script.studentCode || row.script.id.slice(0, 8)}
              </span>
              <Numeric
                aria-label="Jump to message number"
                className="input com-jump"
                min={1}
                max={chosen.length}
                step={1}
                value={n + 1}
                onNumber={(index) => setSample(index - 1)}
              />
            </label>
          ) : (
            <select
              aria-label="Message preview pupil"
              className="input"
              value={row.script.id}
              onChange={(e) => select(e.target.value)}
            >
              {chosen.map((r) => (
                <option key={r.script.id} value={r.script.id}>
                  {r.student} · {r.paper.code} · {r.script.studentCode || r.script.id.slice(0, 8)}
                </option>
              ))}
            </select>
          )}
          {error ? (
            <small className="error">{error}</small>
          ) : (
            mail && (
              <>
                <small className={mail.to ? '' : 'gold'}>
                  {mail.to ? 'To ' + mail.to : 'To left blank · Check the intended recipient'}
                </small>
                <b>{mail.subject}</b>
                <p>{mail.text}</p>
                <div className="com-attachment">
                  <span className="accent">
                    <Check size={13} /> {packetContents(row, campaign.kinds)}
                  </span>
                  <small>{mail.filename}</small>
                </div>
                <button className="link" onClick={() => preview(row)}>
                  View attachment <Eye size={15} />
                </button>
              </>
            )
          )}
        </div>
      )}
      {!!problem && (
        <NoticeBox type="warn">
          {errors.size} {errors.size === 1 ? 'message needs' : 'messages need'} correction.{' '}
          {errors.get(problem.script.id)}{' '}
          <button className="link" onClick={() => select(problem.script.id)}>
            Preview {problem.student}
          </button>
        </NoticeBox>
      )}
      {from && !validMailbox(from) && (
        <small className="error">Correct the sender address or leave it blank for drafts.</small>
      )}
    </>
  )
}
