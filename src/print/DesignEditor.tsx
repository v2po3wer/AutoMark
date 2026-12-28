import { useMemo, useState } from 'react'
import { Award, FileChartColumn, MailOpen } from 'lucide-react'
import type { Preset, Result, Rule } from '../core/types'
import { Artwork, ColourField, Layers } from './artwork'
import { appliesTo, eventFor, findTemplate, mergeValues, missingTag, showChart } from './design'
import type { Designs, EventDetails, FormKind, Template } from './design'
import { Preview } from './Preview'
import './design.css'

type Props = {
  preset: Preset
  onChange: (d: Designs) => void
  sample: Result
  allResults: Result[]
}
type Tab = FormKind | 'report'
const tabs = [
  ['report', 'Score report', FileChartColumn],
  ['certificate', 'Certificate', Award],
  ['invitation', 'Invitation', MailOpen],
] as const

function Field({
  label,
  value,
  update,
  max = 120,
  rows = 1,
  hint,
}: {
  label: string
  value: string
  update: (v: string) => void
  max?: number
  rows?: number
  hint?: string
}) {
  return (
    <label className="pd-label">
      {label}
      {rows > 1 ? (
        <textarea
          rows={rows}
          value={value}
          placeholder={hint}
          maxLength={max}
          onChange={(e) => update(e.target.value)}
        />
      ) : (
        <input
          type="text"
          value={value}
          placeholder={hint}
          maxLength={max}
          onChange={(e) => update(e.target.value)}
        />
      )}
    </label>
  )
}

function Theme({
  style,
  update,
}: {
  style: 'classic' | 'facets'
  update: (s: 'classic' | 'facets') => void
}) {
  return (
    <div className="pd-switch" role="group" aria-label="Page style">
      <button type="button" aria-pressed={style === 'facets'} onClick={() => update('facets')}>
        Faceted
      </button>
      <button type="button" aria-pressed={style === 'classic'} onClick={() => update('classic')}>
        Classic
      </button>
    </div>
  )
}

function ReportOptions({
  report,
  change,
  pupil,
}: {
  report: Designs['report']
  change: (r: Designs['report']) => void
  pupil: Result
}) {
  const k = Math.ceil((report.top * pupil.size) / 100)
  return (
    <>
      <div className="pd-section">
        <div className="pd-heading">
          <strong>Score distribution</strong>
          <span className="pd-value">
            {report.top ? (report.top === 100 ? 'Everyone' : 'Top ' + report.top + '%') : 'Off'}
          </span>
        </div>
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          value={report.top}
          aria-label="Top percentage shown a graph"
          onChange={(e) => change({ ...report, top: +e.target.value })}
        />
        <div className="pd-ticks">
          <span>Off</span>
          <span>50%</span>
          <span>100%</span>
        </div>
        <span className="pd-help">
          {report.top === 0
            ? 'Hide the graph on every report. Scores and ranks stay visible.'
            : report.top === 100
              ? 'Show every pupil their score in the distribution for their paper.'
              : 'Show the graph through rank ' +
                k +
                ' of ' +
                pupil.size +
                ' on ' +
                pupil.paper.code +
                ', including ties. Each paper uses its own ranks.'}
          {report.top > 0 &&
            report.top < 100 &&
            !showChart(pupil, report.top) &&
            ' This pupil is outside the selected group.'}
        </span>
      </div>
      <div className="pd-section">
        <strong>Appearance</strong>
        <ColourField value={report.colour} change={(colour) => change({ ...report, colour })} />
        <Field
          label="Note to pupils"
          rows={4}
          max={220}
          value={report.note}
          update={(note) => change({ ...report, note })}
          hint="Optional message below the answers"
        />
        <span className="pd-help">
          Use {'{{name}}'} or {'{{score}}'} to personalise your note.
        </span>
      </div>
    </>
  )
}

function CertificateOptions({
  design,
  change,
  custom,
  shared,
}: {
  design: Designs['certificate']
  change: (d: Designs['certificate']) => void
  custom: boolean
  shared: boolean
}) {
  const patch = (v: Partial<Designs['certificate']>) => change({ ...design, ...v })
  return (
    <>
      <div className="pd-section">
        <strong>Certificate details</strong>
        <Field label="Award date" value={design.date} update={(date) => patch({ date })} hint="Optional" />
        {shared && <span className="pd-help">The date is shared by all certificates.</span>}
        {!custom && (
          <>
            <Theme style={design.style} update={(style) => patch({ style })} />
            <label className="pd-check">
              <input
                type="checkbox"
                checked={design.ruleColour}
                onChange={(e) => patch({ ruleColour: e.currentTarget.checked })}
              />
              Use the colour of each award
            </label>
            {!design.ruleColour && (
              <ColourField value={design.colour} change={(colour) => patch({ colour })} />
            )}
            <Field label="Heading" value={design.title} update={(title) => patch({ title })} />
            <Field label="Introduction" value={design.lead} update={(lead) => patch({ lead })} />
            <Field
              label="Award wording"
              value={design.line}
              update={(line) => patch({ line })}
              rows={2}
              max={220}
              hint="Automatic for each award"
            />
            <span className="pd-help">
              Use {'{{award}}'} for the award name and {'{{year}}'} for the year group.
            </span>
          </>
        )}
      </div>
      {!custom && (
        <div className="pd-section">
          <strong>Signatories</strong>
          {design.signers.map((s, i) => {
            const set = (name: string, role: string) => {
              const signers: [typeof s, typeof s] = [...design.signers]
              signers[i] = { name, role }
              patch({ signers })
            }
            return (
              <div className="pd-row" key={i}>
                <Field label={'Name ' + (i + 1)} value={s.name} update={(name) => set(name, s.role)} />
                <Field label={'Role ' + (i + 1)} value={s.role} update={(role) => set(s.name, role)} />
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

function InvitationOptions({
  design,
  change,
  scope,
  paperId,
  custom,
  shared,
  event,
}: {
  design: Designs['invitation']
  change: (d: Designs['invitation']) => void
  scope: string
  paperId: string
  custom: boolean
  shared: boolean
  event: EventDetails
}) {
  const rest = design.overrides.filter((r) => !appliesTo(r, scope, paperId))
  const patch = (v: Partial<EventDetails>) => {
    const next = { ...event, ...v }
    change(
      shared
        ? { ...design, overrides: [...rest, { scope, paperId, event: next }] }
        : { ...design, event: next }
    )
  }
  return (
    <>
      <div className="pd-section">
        <div className="pd-heading">
          <strong>Event details</strong>
          {shared && rest.length < design.overrides.length && (
            <button type="button" className="pd-link" onClick={() => change({ ...design, overrides: rest })}>
              Use shared details
            </button>
          )}
        </div>
        <div className="pd-row">
          <Field label="Date" value={event.date} update={(date) => patch({ date })} />
          <Field label="Time" value={event.time} update={(time) => patch({ time })} />
        </div>
        <Field label="Venue" value={event.venue} update={(venue) => patch({ venue })} />
        <div className="pd-row">
          <Field label="Reply to" value={event.replyTo} update={(replyTo) => patch({ replyTo })} />
          <Field label="Reply by" value={event.replyBy} update={(replyBy) => patch({ replyBy })} />
        </div>
        {!custom && <span className="pd-help">Leave lines blank if you plan to fill them by hand.</span>}
      </div>
      {!custom && (
        <>
          <div className="pd-section">
            <strong>Invitation wording</strong>
            <Field label="Heading" value={event.title} update={(title) => patch({ title })} />
            <Field
              label="Message"
              value={event.message}
              update={(message) => patch({ message })}
              max={280}
              rows={4}
            />
            <Field
              label="What to expect"
              value={event.instructions}
              update={(instructions) => patch({ instructions })}
              max={600}
              rows={6}
            />
            <Field label="From" value={event.host} update={(host) => patch({ host })} />
            <span className="pd-help">
              Use {'{{round}}'} for the event name or {'{{details}}'} for its instructions.
            </span>
          </div>
          {!shared && (
            <div className="pd-section">
              <strong>Appearance</strong>
              <Theme style={design.style} update={(style) => change({ ...design, style })} />
              <ColourField value={design.colour} change={(colour) => change({ ...design, colour })} />
            </div>
          )}
        </>
      )}
    </>
  )
}

function placeholder(kind: Tab): Rule {
  return {
    id: 'sample-rule',
    label: kind === 'certificate' ? 'Certificate of achievement' : 'Next round',
    by: 'rank',
    min: 1,
    max: 1,
    color: '#426F68',
    paperIds: [],
  }
}

/** Editing an award design must not assign it to the preview pupil. */
export function DesignEditor({ preset, onChange, sample, allResults }: Props) {
  const d = preset.designs
  const [kind, setKind] = useState<Tab>('report')
  const [target, setTarget] = useState('')
  const [pupil, setPupil] = useState(sample.script.id)
  const [paperTarget, setPaperTarget] = useState('')
  const [active, setActive] = useState(0)
  const rules = kind === 'certificate' ? preset.awards : preset.rounds
  const scope = rules.some((rule) => rule.id === target) ? target : ''
  const applies = rules.find((rule) => rule.id === scope)?.paperIds ?? []
  const papers = preset.papers.filter((p) => !applies.length || applies.includes(p.id))
  const paper = papers.find((p) => p.id === paperTarget)
  const paperId = paper?.id || ''
  const specific = !!(scope || paperId)
  const editorKey = JSON.stringify([kind, scope, paperId])
  const pupils = useMemo(() => {
    const all = allResults.some((r) => r.script.id === sample.script.id)
      ? allResults
      : [sample, ...allResults]
    if (!paper) return all
    const matching = all.filter((r) => r.paper.id === paper.id)
    if (matching.length) return matching
    return [{ ...sample, paper, script: { ...sample.script, paperId: paper.id } }]
  }, [sample, allResults, paper])
  const base = pupils.find((r) => r.script.id === pupil) ?? pupils[0]
  const assigned = kind === 'certificate' ? base.certificate : base.invites[0]
  const matched = rules.find((rule) => rule.id === (scope || assigned?.id)) ?? rules[0]
  const copy = useMemo(() => {
    if (kind === 'report') return base
    const rule = matched ?? placeholder(kind)
    return kind === 'certificate' ? { ...base, certificate: rule } : { ...base, invites: [rule] }
  }, [kind, base, matched])
  const simulated =
    (!!paper && !allResults.includes(base)) ||
    (kind === 'certificate'
      ? base.certificate?.id !== copy.certificate?.id
      : kind === 'invitation' && !base.invites.some((r) => r.id === copy.invites[0].id))
  const template = kind === 'report' ? undefined : findTemplate(d, kind, scope, paperId)
  const own = template && appliesTo(template, scope, paperId) ? template : undefined
  const index = Math.max(0, Math.min(active, (own?.layers.length ?? 1) - 1))
  const event = eventFor(d, scope, paperId)
  const filtered = useMemo(() => {
    // Show precisely the layout currently being edited. On export a narrower
    // award or paper override can still take priority over a shared layout.
    if (kind === 'report') return d.studio ? { ...preset, designs: { ...d, studio: undefined } } : preset
    return {
      ...preset,
      designs: {
        ...d,
        studio: undefined,
        templates: template ? [{ ...template, scope: '', paperId: '' }] : [],
        invitation: { ...d.invitation, event, overrides: [] },
      },
    }
  }, [preset, d, kind, template, event])
  const saveTemplate = (t?: Template) => {
    const templates = d.templates.filter((item) => item.kind !== kind || !appliesTo(item, scope, paperId))
    onChange({ ...d, templates: t ? [...templates, { ...t, paperId }] : templates })
  }
  const edit = own ? { template: own, index, setIndex: setActive, apply: saveTemplate } : undefined
  const reset = () => {
    setActive(0)
    setTarget('')
    setPaperTarget('')
  }
  const values = mergeValues(filtered, copy, kind === 'invitation' ? copy.invites[0] : undefined)
  const used = template
    ? template.layers.map((layer) => layer.text)
    : kind === 'report'
      ? [d.report.note]
      : kind === 'certificate'
        ? [d.certificate.title, d.certificate.lead, d.certificate.line]
        : [event.title, event.message, event.instructions, event.host]
  const missing = missingTag(used, values)
  return (
    <section className="pd-root" aria-label="Document design">
      {d.studio?.templates.some((t) => t.kind === kind && t.use) && (
        <p className="note">
          This preview shows the standard design. Active layouts in Design studio take priority for matching
          recipients in Print &amp; email.
        </p>
      )}
      <div className="pd-tabs" role="group" aria-label="Document type">
        {tabs.map(([v, title, Icon]) => (
          <button
            type="button"
            key={v}
            aria-pressed={kind === v}
            onClick={(e) => {
              if (kind !== v) {
                const editor = e.currentTarget.closest('.pd-root')
                if (editor && editor.getBoundingClientRect().top < 0)
                  editor.scrollIntoView({ block: 'start' })
                setKind(v)
                reset()
              }
            }}
          >
            <Icon size={16} />
            {title}
          </button>
        ))}
      </div>
      <div className="pd-layout">
        <div className="pd-controls" key={kind}>
          {kind === 'report' ? (
            <ReportOptions report={d.report} change={(report) => onChange({ ...d, report })} pupil={base} />
          ) : (
            <>
              <div className="pd-section">
                {rules.length > 0 ? (
                  <label className="pd-label">
                    {kind === 'certificate' ? 'Design for' : 'Details for'}
                    <select
                      value={scope}
                      onChange={(e) => {
                        setTarget(e.currentTarget.value)
                        setActive(0)
                      }}
                    >
                      <option value="">{kind === 'certificate' ? 'All certificates' : 'All rounds'}</option>
                      {rules.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <span className="pd-help">
                    Set up {kind === 'certificate' ? 'an award' : 'a follow-on round'} to assign this
                    document.
                  </span>
                )}
                {preset.papers.length > 1 && (
                  <label className="pd-label">
                    Paper
                    <select
                      aria-label="Paper"
                      value={paperId}
                      onChange={(e) => {
                        setPaperTarget(e.currentTarget.value)
                        setActive(0)
                      }}
                    >
                      <option value="">All applicable papers</option>
                      {papers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} · {p.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {specific && !own && (
                  <span className="pd-help">
                    {kind === 'certificate'
                      ? 'This selection uses the shared design. Upload a background for a separate layout.'
                      : 'Use a separate background or edit the event details for this selection.'}
                  </span>
                )}
                {!paperId && preset.papers.length > 1 && (
                  <span className="pd-help">Choose a paper first if the background names a year group.</span>
                )}
                <Artwork
                  key={editorKey}
                  kind={kind}
                  scope={scope}
                  template={own}
                  apply={(t) => {
                    saveTemplate(t)
                    setActive(0)
                  }}
                  remove={() => {
                    saveTemplate()
                    setActive(0)
                  }}
                />
              </div>
              {own && (
                <Layers
                  key={editorKey}
                  template={own}
                  index={index}
                  setIndex={setActive}
                  change={saveTemplate}
                  values={values}
                />
              )}
              {kind === 'certificate' ? (
                <CertificateOptions
                  design={d.certificate}
                  change={(certificate) => onChange({ ...d, certificate })}
                  shared={specific}
                  custom={!!template || specific}
                />
              ) : (
                <InvitationOptions
                  design={d.invitation}
                  change={(invitation) => onChange({ ...d, invitation })}
                  scope={scope}
                  paperId={paperId}
                  shared={specific}
                  event={event}
                  custom={!!template}
                />
              )}
            </>
          )}
        </div>
        <Preview
          preset={filtered}
          sample={copy}
          kind={kind}
          allResults={allResults}
          pupils={pupils}
          simulated={simulated}
          selectPupil={setPupil}
          edit={edit}
          missing={missing}
        />
      </div>
    </section>
  )
}
