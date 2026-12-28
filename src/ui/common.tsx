import { edition } from '../data/edition'
import type { Direction, SessionHistory } from '../workspace/history'
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type InputHTMLAttributes,
} from 'react'
import { AlertTriangle, Check, ChevronRight, CircleHelp, Info, LoaderCircle, Search, X } from 'lucide-react'
import type { Paper, Project, Result, Script } from '../core/types'
import { studentName } from '../core/scoring'

export const pages = [
  'overview',
  'papers',
  'register',
  'scan',
  'review',
  'similarity',
  'results',
  'houses',
  'awards',
  'designs',
  'delivery',
  'setup',
  'sheets',
  'rounds',
  'growth',
  'booklets',
  'insights',
  'scenarios',
  'verification',
  'studio',
  'recovery',
  'settings',
  'marking',
] as const
export type Page = (typeof pages)[number]
export const titles: Record<Page, string> = {
  overview: 'Overview',
  setup: 'Setup assistant',
  sheets: 'Sheet designer',
  rounds: 'Follow-on rounds',
  growth: 'Progress & reports',
  booklets: 'Booklet marking',
  insights: 'Analysis',
  scenarios: 'Scenarios',
  verification: 'Verification',
  studio: 'Design studio',
  recovery: 'Backups & history',
  settings: 'Settings',
  marking: 'Mark entry',
  papers: 'Papers & keys',
  register: 'Register',
  scan: 'Scan inbox',
  review: 'Review',
  similarity: 'Answer similarity',
  results: 'Results',
  houses: 'House standings',
  awards: 'Awards & rounds',
  designs: 'Documents',
  delivery: 'Print & email',
}
export type Nav = { page: Page; id?: string; tab?: string; proof?: import('../names/proof').ProofView }
export type Notice = (message: string, tone?: 'success' | 'error' | 'info') => void
export type Task = (
  title: string,
  fn: (progress: (text: string) => void) => Promise<unknown>
) => Promise<void>
export interface Workspace {
  history: SessionHistory
  restore: (direction: Direction) => void
  project: Project
  current: () => Project
  openCopy: (p: Project) => void
  openProject: (id: string) => void
  results: Result[]
  pending: number
  update: (patch: Partial<Project>, message?: string, invalidate?: boolean) => void
  nav: Nav
  go: (page: Page, id?: string, tab?: string, proof?: Nav['proof']) => void
  dirty: (modified: boolean, editor?: symbol) => void
  flush: () => Promise<void>
  saveFailed: boolean
  retrySave: () => void
  notify: Notice
  run: Task
  save: (file: string, data: Uint8Array) => Promise<boolean>
  exportProject: () => void
  exportPreset: () => void
  showHelp: () => void
}
export const Desk = createContext<Workspace | null>(null)
export function useDesk() {
  const data = useContext(Desk)
  if (!data) throw new Error('Project not loaded')
  return data
}
export const errorText = (x: unknown) => (x instanceof Error ? x.message : String(x))
export function dateText(s: string, clock = false) {
  return new Date(s).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(clock ? { hour: '2-digit', minute: '2-digit' } : {}),
  })
}
export function inputFile(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const f = document.createElement('input')
    f.type = 'file'
    f.accept = accept
    f.multiple = multiple
    f.onchange = () => resolve(Array.from(f.files || []))
    f.oncancel = () => resolve([])
    f.click()
  })
}
export function Brand() {
  return (
    <span className="brand">
      <img src="./icon.svg" alt="" width="34" height="34" />
      {edition.brand}
    </span>
  )
}
export function Header({ title, sub, children }: { title?: string; sub?: ReactNode; children?: ReactNode }) {
  const { nav } = useDesk()
  return (
    <div className="page-title">
      <div>
        <h1>{title || titles[nav.page]}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div className="actions">{children}</div>
    </div>
  )
}
export function NoticeBox({
  type = 'info',
  children,
  action,
}: {
  type?: 'info' | 'warn' | 'ok'
  children: ReactNode
  action?: ReactNode
}) {
  const Mark = type === 'info' ? Info : type === 'warn' ? AlertTriangle : Check
  return (
    <div className={'note ' + type}>
      <Mark size={17} />
      <div>{children}</div>
      {action}
    </div>
  )
}
export function Labeled({
  label,
  children,
  hint,
  extra,
}: {
  label: ReactNode
  children: ReactNode
  hint?: ReactNode
  extra?: string
}) {
  return (
    <label className={'field ' + (extra || '')}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}
export function Numeric({
  value,
  onNumber,
  min = -10000,
  max = 10000,
  step = 'any',
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'min' | 'max'> & {
  value: number
  onNumber: (v: number) => void
  min?: number
  max?: number
}) {
  const [text, setText] = useState(String(value))
  const here = useRef(false)
  useEffect(() => {
    if (!here.current) setText(String(value))
  }, [value])
  return (
    <input
      className="input numeric"
      type="number"
      step={step}
      min={min}
      max={max}
      {...rest}
      value={text}
      onFocus={(e) => {
        here.current = true
        e.target.select()
      }}
      onChange={(e) => {
        const s = e.target.value,
          v = e.target.valueAsNumber
        setText(s)
        if (s && Number.isFinite(v) && v >= min && v <= max && (step !== 1 || Number.isInteger(v)))
          onNumber(v)
      }}
      onBlur={() => {
        here.current = false
        const val =
          text && Number.isFinite(+text)
            ? Math.max(min, Math.min(max, step === 1 ? Math.round(+text) : +text))
            : value
        if (val !== value) onNumber(val)
        setText(String(val))
      }}
    />
  )
}
export function Tabs<T extends string>({
  list,
  value,
  onChange,
  label = 'Sections',
}: {
  list: readonly (readonly [T, ReactNode])[]
  value: T
  onChange: (v: T) => void
  label?: string
}) {
  return (
    <div className="tabs" aria-label={label}>
      {list.map(([key, name]) => (
        <button type="button" aria-pressed={key === value} key={key} onClick={() => onChange(key)}>
          {name}
        </button>
      ))}
    </div>
  )
}
export function PaperTabs({
  papers,
  value,
  onChange,
  all = true,
  counts,
}: {
  papers: Paper[]
  value: string
  onChange: (v: string) => void
  all?: boolean
  counts?: (paperId: string) => number
}) {
  const entries = [...(all ? [{ id: '', code: 'All papers' }] : []), ...papers]
  if (entries.length > 5)
    return (
      <select
        className="input compact"
        aria-label="Paper"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {entries.map((p) => (
          <option key={p.id} value={p.id}>
            {p.code}
            {counts ? ' (' + counts(p.id) + ')' : ''}
          </option>
        ))}
      </select>
    )
  return (
    <Tabs
      value={value}
      onChange={onChange}
      label="Paper"
      list={entries.map((p) => [
        p.id,
        <>
          {p.code}
          {counts && <small>{counts(p.id)}</small>}
        </>,
      ])}
    />
  )
}
export function SearchBox({
  value,
  onChange,
  placeholder = 'Find a pupil',
}: {
  value: string
  onChange: (s: string) => void
  placeholder?: string
}) {
  return (
    <label className="search">
      <Search size={16} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button type="button" className="bare" onClick={() => onChange('')} aria-label="Clear">
          <X size={14} />
        </button>
      )}
    </label>
  )
}
export function Modal({
  title,
  children,
  onClose,
  actions,
  width = 535,
}: {
  title: string
  children: ReactNode
  onClose?: () => void
  actions?: ReactNode
  width?: number
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="dialog"
      style={{ width }}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose?.()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose?.()
      }}
    >
      <div>
        <div className="dialog-head">
          <h2>{title}</h2>
          {onClose && (
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <X />
            </button>
          )}
        </div>
        <div className="dialog-body">{children}</div>
        {actions && <div className="dialog-actions">{actions}</div>}
      </div>
    </dialog>
  )
}
export function Busy({ title, detail }: { title: string; detail?: string }) {
  return (
    <Modal title={title} width={410}>
      <div className="row gap12">
        <LoaderCircle className="spin accent" size={26} />
        <span className="muted">{detail || 'Working on this device…'}</span>
      </div>
    </Modal>
  )
}
export function PersonBadge({ name, color }: { name: string; color?: string }) {
  return (
    <span className="person" style={color ? { color, backgroundColor: color + '20' } : {}}>
      {name
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0])
        .join('')
        .toUpperCase()}
    </span>
  )
}
export function Status({ s }: { s: Script }) {
  return (
    <span className={'pill ' + s.status}>
      {s.status === 'pending'
        ? 'Needs review'
        : s.status === 'ready'
          ? 'Read'
          : s.status === 'reviewed'
            ? 'Reviewed'
            : 'Excluded'}
    </span>
  )
}
export function Empty({
  icon,
  heading,
  text,
  children,
}: {
  icon: ReactNode
  heading: string
  text: string
  children?: ReactNode
}) {
  return (
    <div className="card empty">
      <span className="big-ico">{icon}</span>
      <h2>{heading}</h2>
      <p>{text}</p>
      {children}
    </div>
  )
}
export const nameOf = (p: Project, s: Script) =>
  studentName(
    p.preset.papers.find((item) => item.id === s.paperId),
    s
  )
export function useDirty(modified: boolean) {
  const { dirty } = useDesk()
  const [editor] = useState(() => Symbol())
  useEffect(() => {
    if (!modified) return
    dirty(true, editor)
    return () => dirty(false, editor)
  }, [modified, dirty])
}
export function ActionRow({
  icon,
  title,
  sub,
  action,
}: {
  icon: ReactNode
  title: string
  sub: string
  action: () => void
}) {
  return (
    <button className="action-row" onClick={action}>
      <span className="glyph">{icon}</span>
      <span className="grow">
        <b>{title}</b>
        <small>{sub}</small>
      </span>
      <ChevronRight size={17} />
    </button>
  )
}
export function Tip({ text }: { text: string }) {
  return (
    <span title={text} aria-label={text} className="tip">
      <CircleHelp size={15} />
    </span>
  )
}
