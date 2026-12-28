import { useMemo, useState } from 'react'
import {
  ChevronDown,
  ChevronUp,
  Expand,
  FileScan,
  RotateCw,
  ZoomIn,
  Layers,
  Contrast,
  Image,
} from 'lucide-react'
import type { Box, Paper, Script } from '../core/types'
import { Crop } from '../names/Crop'
import { layout } from '../scan/layout'
import { ScanInspector } from './ScanInspector'
import { Evidence, MarkOverlay } from './Evidence'
export type Preview = 'original' | 'contrast' | 'overlay' | 'key'

export function ScriptImage({
  s,
  paper,
  focus,
  select,
  rotate,
  flagged,
  step,
  preview,
  setPreview,
  blind,
  invalidIndex,
}: {
  preview: Preview
  setPreview: (v: Preview) => void
  blind: boolean
  invalidIndex: number
  s: Script
  paper?: Paper
  focus: string
  select: (v: string) => void
  rotate: () => void
  flagged: string[]
  step: (direction: number) => void
}) {
  const [big, enlarge] = useState<'page' | 'detail'>()
  const view = useMemo(
    () => (paper && !s.issues.some((f) => f.kind === 'registration') ? layout(paper) : undefined),
    [paper, s.issues]
  )
  const boxes = view
    ? { ...view.fields, ...Object.fromEntries(view.answers.map((b, i) => ['q:' + i, b])) }
    : ({} as Record<string, Box>)
  const position = flagged.indexOf(focus)
  const question = focus.startsWith('q:') ? Number(focus.slice(2)) : -1
  const activePreview = preview === 'overlay' || preview === 'key' ? (view ? 'overlay' : 'original') : preview
  const showKey = activePreview === 'overlay' && preview === 'key' && !blind
  const overlay = paper && view && (
    <MarkOverlay script={s} paper={paper} focus={focus} showKey={showKey} invalidIndex={invalidIndex} />
  )
  const caption = (k: string) =>
    k.startsWith('q:') ? 'Question ' + (+k.slice(2) + 1) : paper?.fields.find((f) => f.id === k)?.label
  return (
    <div className="card sheet-view">
      <div className="split rv-toolbar">
        <div className="row gap8 grow">
          <FileScan size={16} />
          <span className="truncate" title={s.source}>
            {s.source}
          </span>
          <b>p. {s.page}</b>
        </div>
        <div className="row">
          <div className="rv-mode" role="group" aria-label="Scan display">
            {(
              [
                ['original', 'Original scan', Image],
                ['contrast', 'Enhanced contrast', Contrast],
                ['overlay', 'Marking overlay', Layers],
              ] as const
            ).map(([id, title, Icon]) => (
              <button
                type="button"
                key={id}
                className="icon-btn"
                title={title}
                aria-label={title}
                disabled={!view && id === 'overlay'}
                aria-pressed={id === activePreview}
                onClick={() => setPreview(id)}
              >
                <Icon />
              </button>
            ))}
          </div>
          {!view && s.status !== 'excluded' && (
            <button className="icon-btn" title="Rotate scan clockwise" onClick={rotate}>
              <RotateCw />
            </button>
          )}
          <button
            className="icon-btn"
            title="Enlarge scan"
            aria-label="Enlarge scan"
            onClick={() => enlarge('page')}
          >
            <Expand />
          </button>
        </div>
      </div>
      <div className={'rv-paper-bg ' + activePreview}>
        <div className={'rv-paper ' + (!view ? 'raw' : '')}>
          <img src={s.image} alt={'Scan of ' + s.source + ', page ' + s.page} />
          {activePreview === 'overlay' && overlay}
          {Object.entries(boxes).map(([k, b]) => (
            <button
              key={k}
              tabIndex={focus === k ? 0 : -1}
              aria-label={'Inspect ' + caption(k)}
              title={
                k.startsWith('q:')
                  ? caption(k) + ' · ' + (s.answers[+k.slice(2)] || 'No response')
                  : caption(k)
              }
              className={'zone ' + (flagged.includes(k) ? 'flag ' : '') + (focus === k ? 'focus' : '')}
              style={{
                top: b.y * 100 + '%',
                left: b.x * 100 + '%',
                width: b.w * 100 + '%',
                height: b.h * 100 + '%',
              }}
              onClick={() => select(k)}
            />
          ))}
        </div>
      </div>
      {activePreview === 'overlay' && (
        <div className="split rv-overlay-hint">
          <small>
            {showKey
              ? '✓ Full · ~ Partial · × Wrong · ? Check · Dashed circles show the key'
              : 'Current entries · ? Check · – Blank'}
          </small>
          {!blind && (
            <button
              type="button"
              className="link"
              aria-pressed={showKey}
              onClick={() => setPreview(showKey ? 'overlay' : 'key')}
            >
              {showKey ? 'Hide key' : 'Show key'}
            </button>
          )}
        </div>
      )}
      {boxes[focus] ? (
        <div className="focus-crop">
          <div className="split">
            <button
              type="button"
              className="row gap6 rv-crop-title"
              title="Zoom to this area"
              onClick={() => enlarge('detail')}
            >
              <b className="truncate">{caption(focus)}</b>
              <ZoomIn className="accent" size={14} aria-hidden="true" />
            </button>
            {flagged.length > 1 ? (
              <div className="row gap4 rv-checks">
                <button
                  className="icon-btn"
                  title="Previous flagged area (Alt + ↑)"
                  aria-label="Previous flagged area"
                  onClick={() => step(-1)}
                >
                  <ChevronUp />
                </button>
                <small aria-live="polite">
                  {position < 0
                    ? flagged.length + ' flagged'
                    : 'Flag ' + (position + 1) + ' of ' + flagged.length}
                </small>
                <button
                  className="icon-btn"
                  title="Next flagged area (Alt + ↓)"
                  aria-label="Next flagged area"
                  onClick={() => step(1)}
                >
                  <ChevronDown />
                </button>
              </div>
            ) : (
              <small>{position >= 0 ? 'Flagged on import' : 'Scan detail'}</small>
            )}
          </div>
          <button
            type="button"
            className={'rv-zoom-detail ' + activePreview}
            onClick={() => enlarge('detail')}
            aria-label={'Enlarge ' + caption(focus)}
            title="Inspect this area at a larger size"
          >
            <Crop image={s.image} area={boxes[focus]} />
          </button>
        </div>
      ) : (
        <div className="rv-caption">
          <small>
            {view
              ? 'Click a field or question to enlarge it.'
              : 'Check the original image, then select the paper.'}
          </small>
        </div>
      )}
      {paper && view && question >= 0 && (
        <Evidence
          key={question}
          paper={paper}
          script={s}
          index={question}
          blind={blind}
          invalid={invalidIndex === question}
        />
      )}
      {big && (
        <ScanInspector
          script={s}
          area={boxes[focus]}
          caption={caption(focus)}
          detail={big === 'detail'}
          overlay={overlay}
          initialOverlay={activePreview === 'overlay'}
          showKey={showKey}
          initialContrast={activePreview === 'contrast'}
          close={() => enlarge(undefined)}
        />
      )}
    </div>
  )
}
