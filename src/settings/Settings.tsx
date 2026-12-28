import { useState, type ReactNode } from 'react'
import {
  Check,
  Contrast,
  Keyboard,
  MemoryStick,
  Monitor,
  Moon,
  PanelLeft,
  Palette,
  RotateCcw,
  Sun,
  TableProperties,
  ZapOff,
  HardDrive,
  ArrowUpRight,
  Scaling,
  Baseline,
} from 'lucide-react'
import { DesktopPanel } from '../vault/DesktopPanel'
import { Header, Modal, NoticeBox, Tabs, useDesk } from '../ui/common'
import {
  commands,
  commandNames,
  defaults,
  changePreferences,
  usePreferences,
  type Preferences,
  defaultKeys,
} from './preferences'
import { forgetLayouts } from './table'
import './settings.css'

const options = [
  [
    'display',
    <>
      <Palette size={15} />
      Appearance
    </>,
  ],
  [
    'shortcuts',
    <>
      <Keyboard size={15} />
      Shortcuts
    </>,
  ],
  [
    'desktop',
    <>
      <HardDrive size={15} />
      This computer
    </>,
  ],
] as const
const themes = [
  ['light', 'Light', Sun],
  ['dark', 'Dark', Moon],
  ['system', 'System', Monitor],
] as const
const keys = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

function Row({
  title,
  hint,
  icon,
  children,
}: {
  title: string
  hint: string
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <div className="cfg-row">
      <div className="cfg-info">
        {icon}
        <div>
          <b>{title}</b>
          <small>{hint}</small>
        </div>
      </div>
      <div className="cfg-control">{children}</div>
    </div>
  )
}
function Toggle({ on, change, label }: { on: boolean; change: (next: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      className="cfg-switch"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => change(!on)}
    >
      <span aria-hidden="true">{on ? 'On' : 'Off'}</span>
      <i />
    </button>
  )
}
function Theme({
  choice,
  change,
}: {
  choice: Preferences['appearance']
  change: (view: Preferences['appearance']) => void
}) {
  return (
    <section className="card cfg-themes">
      <h2>Colour theme</h2>
      <div role="group" aria-label="Colour theme" className="cfg-swatches">
        {themes.map(([key, text, Icon]) => (
          <button type="button" key={key} aria-pressed={choice === key} onClick={() => change(key)}>
            <span aria-hidden="true" className={'cfg-sample cfg-' + key}>
              <span className="cfg-sample-nav">
                <i />
                <i />
                <i />
                <i />
              </span>
              <span className="cfg-sample-body">
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
            </span>
            <span className="row gap6">
              <Icon size={15} />
              {text}
              {choice === key && <Check className="cfg-check" aria-hidden="true" size={16} />}
            </span>
          </button>
        ))}
      </div>
      <small>System follows the light or dark theme set on this computer.</small>
    </section>
  )
}
function FixedShortcut({ action, binding }: { action: string; binding: string }) {
  return (
    <div className="split">
      <span>{action}</span>
      <kbd>{binding}</kbd>
    </div>
  )
}

export default function Settings() {
  const { go, nav } = useDesk()
  const [tab, selectTab] = useState<(typeof options)[number][0]>(
    options.find(([id]) => id === nav.tab)?.[0] ?? 'display'
  )
  const prefs = usePreferences()
  const [notice, report] = useState('')
  const [issue, problem] = useState(false)
  const [confirm, ask] = useState<'defaults' | 'layouts'>()
  function apply(patch: Partial<Preferences>) {
    const saved = changePreferences(patch)
    problem(!saved)
    report(
      saved
        ? 'Preferences saved on this device.'
        : 'Storage unavailable. These preferences apply to this session only.'
    )
  }
  function confirmed() {
    if (confirm === 'defaults') apply(defaults())
    else if (confirm === 'layouts') {
      const ok = forgetLayouts()
      problem(!ok)
      report(ok ? 'Table layouts cleared.' : 'Unable to clear layouts on this device.')
    }
    ask(undefined)
  }

  return (
    <div className="cfg">
      <Header sub="Changes apply to this Windows account across projects in this edition.">
        <button className="btn" onClick={() => ask('defaults')}>
          <RotateCcw /> Reset preferences
        </button>
      </Header>
      <div className="split wrap cfg-top">
        <Tabs
          list={options}
          label="Settings sections"
          value={tab}
          onChange={(key) => {
            selectTab(key)
            report('')
          }}
        />
        <small role="status" className={issue ? 'error' : 'muted'}>
          {notice}
        </small>
      </div>
      {tab === 'display' && (
        <div className="cfg-display">
          <Theme choice={prefs.appearance} change={(appearance) => apply({ appearance })} />
          <section className="card">
            <div className="card-top">
              <h2>Layout and readability</h2>
            </div>
            <Row
              title="Default zoom"
              hint="Use Ctrl and + or − for temporary changes. Ctrl+0 returns to 100%."
              icon={<Scaling />}
            >
              <select
                aria-label="Default zoom"
                className="input compact"
                value={prefs.zoom}
                onChange={(e) => apply({ zoom: Number(e.target.value) })}
              >
                {[...new Set([80, 90, 100, 110, 120, 125, 130, 140, prefs.zoom])]
                  .sort((a, b) => a - b)
                  .map((n) => (
                    <option key={n} value={n}>
                      {n}%
                    </option>
                  ))}
              </select>
            </Row>
            <Row
              title="Control spacing"
              hint="Adjust the spacing of buttons and standard tables."
              icon={<Baseline />}
            >
              <select
                aria-label="Control spacing"
                className="input compact"
                value={prefs.density}
                onChange={(e) => apply({ density: e.target.value as Preferences['density'] })}
              >
                <option value="compact">Compact</option>
                <option value="comfortable">Comfortable</option>
                <option value="large">Larger controls</option>
              </select>
            </Row>
            <Row
              title="Navigation"
              hint="Automatic uses icons in a narrow window. Use the top bar to switch temporarily."
              icon={<PanelLeft />}
            >
              <select
                aria-label="Navigation"
                className="input compact"
                value={prefs.rail}
                onChange={(e) => apply({ rail: e.target.value as Preferences['rail'] })}
              >
                <option value="auto">Automatic</option>
                <option value="open">Show labels</option>
                <option value="icons">Icons only</option>
              </select>
            </Row>
            <Row
              title="High contrast"
              hint="Strengthen text, control borders and keyboard focus."
              icon={<Contrast />}
            >
              <Toggle label="High contrast" on={prefs.contrast} change={(contrast) => apply({ contrast })} />
            </Row>
            <Row
              title="Reduce motion"
              hint="Turn off animations. System preferences for reduced motion always apply."
              icon={<ZapOff />}
            >
              <Toggle
                label="Reduce motion"
                on={prefs.reduceMotion}
                change={(reduceMotion) => apply({ reduceMotion })}
              />
            </Row>
          </section>
        </div>
      )}
      {tab === 'shortcuts' && (
        <div className="cfg-pair">
          <section className="card">
            <div className="card-top wrap">
              <h2>Navigation shortcuts</h2>
              <button className="btn small" onClick={() => apply({ keys: { ...defaultKeys } })}>
                <RotateCcw /> Restore keys
              </button>
            </div>
            <div className="cfg-keys">
              <p>
                Hold Alt and press a letter outside text fields and dialogs. Choose Off to free a letter for
                another action.
              </p>
              {commands.map((id) => (
                <label className="split" key={id}>
                  <span>{commandNames[id]}</span>
                  <select
                    className="input compact"
                    aria-label={commandNames[id] + ' shortcut'}
                    value={prefs.keys[id]}
                    onChange={(e) => apply({ keys: { ...prefs.keys, [id]: e.target.value } })}
                  >
                    <option value="">Off</option>
                    {keys.map((letter) => (
                      <option
                        key={letter}
                        value={letter}
                        disabled={commands.some((other) => other !== id && prefs.keys[other] === letter)}
                      >
                        Alt+{letter}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </section>
          <div className="stack">
            <section className="card">
              <div className="card-top">
                <h2>Built-in shortcuts</h2>
              </div>
              <div className="cfg-keys">
                <FixedShortcut action="Search this project" binding="Ctrl+K" />
                <FixedShortcut action="Export a project copy" binding="Ctrl+S" />
                <FixedShortcut action="Quick guide" binding="?" />
                <FixedShortcut action="Change zoom" binding="Ctrl + / −" />
                <FixedShortcut action="Reset zoom" binding="Ctrl+0" />
              </div>
            </section>
            <NoticeBox>
              Focus mode hides the sidebar. Use the same shortcut or the button beside Export project to leave
              it. Search is still available in focus mode.
            </NoticeBox>
          </div>
        </div>
      )}
      {tab === 'desktop' && (
        <div className="stack">
          <section className="card">
            <Row
              title="Low memory mode"
              hint="Process new scan imports with one worker and smaller groups of pages. Imports may take longer."
              icon={<MemoryStick />}
            >
              <Toggle
                label="Low memory mode"
                on={prefs.lowMemory}
                change={(lowMemory) => apply({ lowMemory })}
              />
            </Row>
            <Row
              title="Table view"
              hint="Use the table button in the top bar or right-click a read-only table to arrange columns and copy displayed rows to Excel."
              icon={<TableProperties />}
            >
              <button className="btn small" onClick={() => ask('layouts')}>
                Clear saved layouts
              </button>
            </Row>
          </section>
          <DesktopPanel />
          <NoticeBox
            action={
              <button className="btn small" onClick={() => go('recovery')}>
                Backups &amp; history <ArrowUpRight />
              </button>
            }
          >
            Manage recovery points and portable copies for this project.
          </NoticeBox>
        </div>
      )}
      {confirm && (
        <Modal
          title={confirm === 'defaults' ? 'Reset preferences?' : 'Clear saved table layouts?'}
          onClose={() => ask(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => ask(undefined)}>
                Cancel
              </button>
              <button className="btn primary" onClick={confirmed}>
                {confirm === 'defaults' ? 'Reset preferences' : 'Clear layouts'}
              </button>
            </>
          }
        >
          <p>
            {confirm === 'defaults'
              ? 'Restore the display, shortcut and memory defaults for this account. Your projects, graphics settings, backup choices and saved table layouts will stay intact.'
              : 'This removes the remembered columns, sorts and filters for all projects in this edition. Project data and exports will stay intact.'}
          </p>
        </Modal>
      )}
    </div>
  )
}
