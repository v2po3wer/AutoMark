import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, EyeOff, Maximize2, MonitorPlay, X } from 'lucide-react'
import { Header, Labeled, NoticeBox, useDesk } from '../ui/common'
import { buildShow, privateStart, type Projection, type Slide } from './presentation'

function SlideContent({ slide }: { slide: Slide }) {
  const inner = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const text = inner.current!,
      panel = text.parentElement!
    const fit = () => {
      const scale = Math.min(1, (panel.clientHeight * 0.88) / Math.max(text.scrollHeight, 1))
      text.style.transform = 'scale(' + scale + ')'
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [slide])
  return (
    <div className={'amds-slide amds-slide-' + slide.type}>
      <div ref={inner} className="amds-slideInner">
        <div className="amds-slideKicker">{slide.caption}</div>
        <div className="amds-slideOrnament" aria-hidden="true">
          <span />
          <i />
          <span />
        </div>
        <div
          className={
            'amds-slideTitle' + (slide.title.length > 45 ? ' long' : slide.title.length > 22 ? ' medium' : '')
          }
        >
          {slide.title}
        </div>
        <div className="amds-slideText">{slide.detail}</div>
        {slide.small && <div className="amds-slideSmall">{slide.small}</div>}
      </div>
    </div>
  )
}

function Projector({ slides, valid, exit }: { slides: Slide[]; valid: boolean; exit: () => void }) {
  const [index, jump] = useState(0)
  const [hidden, blank] = useState(true)
  const [ending, end] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    const conceal = () => {
      if (document.hidden) blank(true)
    }
    const changed = () => {
      if (!document.fullscreenElement) blank(true)
    }
    document.addEventListener('visibilitychange', conceal)
    document.addEventListener('fullscreenchange', changed)
    return () => {
      document.removeEventListener('visibilitychange', conceal)
      document.removeEventListener('fullscreenchange', changed)
      if (document.fullscreenElement === d) void document.exitFullscreen().catch(() => {})
      d.close()
    }
  }, [])
  function move(delta: number) {
    if (!valid || ending) return
    if (hidden) {
      blank(false)
      return
    }
    jump((i) => Math.max(0, Math.min(slides.length - 1, i + delta)))
  }
  function cover() {
    blank(true)
    end(true)
  }
  return (
    <dialog
      ref={dialog}
      className="amds-projector"
      aria-label="Presentation"
      onCancel={(e) => {
        e.preventDefault()
        cover()
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          cover()
          return
        }
        if (ending || !valid) return
        if (e.key.toLowerCase() === 'b') {
          e.preventDefault()
          blank(!hidden)
        } else if (['ArrowRight', 'PageDown'].includes(e.key)) {
          e.preventDefault()
          move(1)
        } else if (['ArrowLeft', 'PageUp'].includes(e.key)) {
          e.preventDefault()
          move(-1)
        } else if (e.key === 'Home') {
          e.preventDefault()
          jump(0)
        } else if (e.key === 'End') {
          e.preventDefault()
          jump(slides.length - 1)
        }
      }}
    >
      {ending || !valid ? (
        <div className="amds-exit">
          <strong>{valid ? 'End presentation?' : 'Results have changed'}</strong>
          <p>Disconnect the projector before returning to the private workspace.</p>
          <div className="row gap12">
            {valid && (
              <button className="btn" onClick={() => end(false)}>
                Stay here
              </button>
            )}
            <button className="btn primary" onClick={exit}>
              Return to workspace
            </button>
          </div>
        </div>
      ) : (
        <>
          {!hidden && (
            <div className="amds-projectorStage" aria-live="polite">
              <SlideContent slide={slides[index]} />
            </div>
          )}
          <div className={'amds-projectorControls' + (hidden ? ' covered' : '')}>
            <button
              aria-label="Previous slide"
              title="Left arrow"
              disabled={hidden || !index}
              onClick={() => move(-1)}
            >
              <ArrowLeft />
            </button>
            <span>
              {index + 1} / {slides.length}
            </span>
            <button onClick={() => blank(!hidden)} title="B">
              <EyeOff />
              {hidden ? 'Reveal slide' : 'Blank screen'}
            </button>
            <button
              aria-label="Next slide"
              title="Right arrow"
              disabled={hidden || index === slides.length - 1}
              onClick={() => move(1)}
            >
              <ArrowRight />
            </button>
            {document.fullscreenEnabled && (
              <button
                aria-label="Full screen"
                title="Full screen"
                onClick={() => {
                  void (
                    document.fullscreenElement
                      ? document.exitFullscreen()
                      : dialog.current!.requestFullscreen()
                  ).catch(() => blank(true))
                }}
              >
                <Maximize2 />
              </button>
            )}
            <button aria-label="End presentation" title="Escape" onClick={cover}>
              <X />
            </button>
          </div>
        </>
      )}
    </dialog>
  )
}

export function Presentation({ close }: { close: () => void }) {
  const { project, results, go } = useDesk()
  const [settings, choose] = useState<Projection>(privateStart)
  const show = useMemo(() => buildShow(project, results, settings), [project, results, settings])
  const [index, jump] = useState(0)
  const [authorised, approve] = useState<typeof show>()
  const [session, start] = useState<typeof show>()
  const preview = show.slides[index] ?? show.slides[0]
  function patch(v: Partial<Projection>) {
    choose({ ...settings, ...v })
    jump(0)
    approve(undefined)
  }
  return (
    <>
      <Header title="Presentation" sub="Preview in private before connecting a second display.">
        <button className="btn" onClick={close}>
          <ArrowLeft />
          Design studio
        </button>
      </Header>
      {!project.confirmed ? (
        <NoticeBox
          action={
            <button className="link" onClick={() => go('awards')}>
              Check awards
            </button>
          }
        >
          Confirm results to prepare a presentation.
        </NoticeBox>
      ) : (
        <div className="amds-show">
          <section className="card padded stack">
            <h2>Programme</h2>
            <Labeled label="Audience">
              <select
                className="input"
                value={settings.paper}
                onChange={(e) => patch({ paper: e.target.value })}
              >
                <option value="">All papers</option>
                {project.preset.papers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </Labeled>
            {(
              [
                ['summary', 'Paper summaries'],
                ['houses', 'House standings'],
                ['awards', 'Award totals'],
                ['names', 'Reveal recipients individually'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="check">
                <input
                  type="checkbox"
                  checked={settings[k] && (k !== 'names' || settings.awards)}
                  disabled={k === 'names' && !settings.awards}
                  onChange={(e) => patch({ [k]: e.target.checked })}
                />
                {label}
              </label>
            ))}
            {show.warnings.map((w) => (
              <NoticeBox key={w} type="warn">
                {w}
              </NoticeBox>
            ))}
            <small>
              Personal scores, answer scripts, codes and contact details are excluded. Groups below five
              entries have no mean score on screen.
            </small>
            {show.named > 0 && (
              <NoticeBox type="warn">
                {show.named} names will be shown with their award and paper. Check each recipient has
                permission to appear.
              </NoticeBox>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={authorised === show}
                onChange={(e) => approve(e.target.checked ? show : undefined)}
              />
              I have reviewed this programme and have permission to show{' '}
              {show.named ? 'these names and results' : 'these results'}.
            </label>
            <button
              className="btn primary"
              disabled={authorised !== show || show.slides.length <= 2}
              onClick={() => start(show)}
            >
              <MonitorPlay />
              Start with blank screen
            </button>
          </section>
          <section className="card padded stack">
            <div className="split">
              <h2>Private preview</h2>
              <small>{show.slides.length} slides</small>
            </div>
            {preview ? (
              <>
                <SlideContent slide={preview} />
                <div className="row gap8">
                  <button
                    className="icon-btn"
                    aria-label="Previous slide preview"
                    disabled={index === 0}
                    onClick={() => jump(index - 1)}
                  >
                    <ArrowLeft />
                  </button>
                  <select
                    className="input grow"
                    aria-label="Preview slide"
                    value={index}
                    onChange={(e) => jump(+e.target.value)}
                  >
                    {show.slides.map((s, i) => (
                      <option key={i} value={i}>
                        {i + 1} · {s.title}
                      </option>
                    ))}
                  </select>
                  <button
                    className="icon-btn"
                    aria-label="Next slide preview"
                    disabled={index >= show.slides.length - 1}
                    onClick={() => jump(index + 1)}
                  >
                    <ArrowRight />
                  </button>
                </div>
              </>
            ) : (
              <NoticeBox>No confirmed results for this selection.</NoticeBox>
            )}
            <small>
              Use the left and right arrows to change slides and <kbd>B</kbd> to blank the screen. Press{' '}
              <kbd>Esc</kbd> to finish safely.
            </small>
          </section>
        </div>
      )}
      {session && (
        <Projector
          slides={session.slides}
          valid={session === show}
          exit={() => {
            start(undefined)
            approve(undefined)
          }}
        />
      )}
    </>
  )
}
