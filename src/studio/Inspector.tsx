import { useRef } from 'react'
import { ChevronDown, ChevronUp, Copy, MoveDown, MoveUp, Trash2 } from 'lucide-react'
import { Labeled, Numeric } from '../ui/common'
import {
  fonts,
  pageMM,
  position,
  shapeChoices,
  type Block,
  type Layout,
  type ListBlock,
  type TextBlock,
} from './model'
import { tokensFor, type Values } from './records'
import type { Preset } from '../core/types'

const shapes: Record<(typeof shapeChoices)[number], string> = {
  box: 'Rectangle',
  outline: 'Border',
  circle: 'Circle',
  band: 'Ribbon',
  medal: 'Seal',
}
export function itemTitle(b: Block) {
  if (b.type === 'text') return b.text.trim().replace(/[{}]/g, '').replace(/\s+/g, ' ').slice(0, 35) || 'Text'
  if (b.type === 'shape') return shapes[b.shape]
  if (b.type === 'logo') return 'Competition logo'
  return b.type === 'image' ? 'Artwork' : 'Table'
}

function Options({ tokens, value }: { tokens: Values; value?: string }) {
  return (
    <>
      {value && !Object.hasOwn(tokens, value) && <option value={value}>{value} (unavailable)</option>}
      {Object.entries(tokens).map(([key, label]) => (
        <option key={key} value={key}>
          {label}
        </option>
      ))}
    </>
  )
}

function TextSettings({
  block: b,
  tokens,
  patch,
}: {
  block: TextBlock
  tokens: Values
  patch: (b: Block) => void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  return (
    <>
      <Labeled label="Text">
        <textarea
          aria-label="Text"
          ref={ref}
          className="input"
          value={b.text}
          maxLength={3000}
          rows={b.text.length > 90 ? 5 : 2}
          onChange={(e) => patch({ ...b, text: e.target.value })}
        />
      </Labeled>
      <select
        className="input"
        aria-label="Insert field"
        value=""
        onChange={(e) => {
          if (!e.target.value || !ref.current) return
          const input = ref.current
          const field = '{{' + e.target.value + '}}'
          const start = input.selectionStart,
            end = input.selectionEnd
          if (b.text.length + field.length - (end - start) > 3000) return
          const text = b.text.slice(0, start) + field + b.text.slice(end)
          patch({ ...b, text })
          requestAnimationFrame(() => {
            if (input.isConnected) {
              input.focus()
              input.setSelectionRange(start + field.length, start + field.length)
            }
          })
        }}
      >
        <option value="">+ Insert field at cursor</option>
        <Options tokens={tokens} />
      </select>
      <div className="amds-pair amds-font">
        <Labeled label="Font">
          <select
            className="input"
            value={b.font}
            onChange={(e) => patch({ ...b, font: e.target.value as TextBlock['font'] })}
          >
            <Options tokens={fonts} />
          </select>
        </Labeled>
        <Labeled label="Size (pt)">
          <Numeric min={7} max={112} step={0.5} value={b.size} onNumber={(size) => patch({ ...b, size })} />
        </Labeled>
      </div>
      <div className="amds-segment" role="group" aria-label="Text alignment">
        {(['left', 'center', 'right'] as const).map((side) => (
          <button
            key={side}
            type="button"
            aria-pressed={side === b.align}
            onClick={() => patch({ ...b, align: side })}
          >
            {side === 'center' ? 'Centre' : side === 'left' ? 'Left' : 'Right'}
          </button>
        ))}
      </div>
    </>
  )
}
function TableSettings({
  block: b,
  tokens,
  patch,
  t,
}: {
  block: ListBlock
  tokens: Values
  patch: (b: Block) => void
  t: Layout
}) {
  const columns = b.columns
  function move(i: number, j: number) {
    const next = [...columns]
    next.splice(j, 0, ...next.splice(i, 1))
    patch({ ...b, columns: next })
  }
  return (
    <>
      <Labeled label="Row height (mm)">
        <Numeric
          min={7}
          max={22}
          step={0.5}
          value={b.rowHeight}
          onNumber={(rowHeight) => patch(position(t, { ...b, rowHeight }, {}))}
        />
      </Labeled>
      <details className="amds-details">
        <summary>Edit {columns.length} columns</summary>
        <small>Width is a share of the table. A 4 takes twice as much space as a 2.</small>
        {columns.map((col, i) => {
          const replace = (change: Partial<typeof col>) =>
            patch({ ...b, columns: columns.map((c, n) => (n === i ? { ...c, ...change } : c)) })
          const label = 'Column ' + (i + 1)
          return (
            <div className="amds-col" key={i}>
              <div className="split">
                <strong>{label}</strong>
                <span className="row">
                  <button
                    className="icon-btn"
                    aria-label={'Move ' + label + ' left'}
                    disabled={!i}
                    onClick={() => move(i, i - 1)}
                  >
                    <ChevronUp />
                  </button>
                  <button
                    className="icon-btn"
                    aria-label={'Move ' + label + ' right'}
                    disabled={i === columns.length - 1}
                    onClick={() => move(i, i + 1)}
                  >
                    <ChevronDown />
                  </button>
                  <button
                    className="icon-btn delete"
                    aria-label={'Remove ' + label}
                    disabled={columns.length === 1}
                    onClick={() => patch({ ...b, columns: columns.filter((_, n) => n !== i) })}
                  >
                    <Trash2 />
                  </button>
                </span>
              </div>
              <select
                aria-label={label + ' field'}
                className="input"
                value={col.token}
                onChange={(e) =>
                  replace({ token: e.target.value, title: tokens[e.target.value].slice(0, 40) })
                }
              >
                <Options tokens={tokens} value={col.token} />
              </select>
              <div className="amds-pair amds-font">
                <Labeled label="Heading">
                  <input
                    className="input"
                    aria-label={label + ' heading'}
                    maxLength={40}
                    value={col.title}
                    onChange={(e) => replace({ title: e.target.value })}
                  />
                </Labeled>
                <Labeled label="Width">
                  <Numeric
                    aria-label={label + ' width'}
                    min={1}
                    max={12}
                    step={1}
                    value={col.parts}
                    onNumber={(parts) => replace({ parts })}
                  />
                </Labeled>
              </div>
            </div>
          )
        })}
        <button
          className="btn small"
          disabled={columns.length >= 8}
          onClick={() => {
            const [token, title] = Object.entries(tokens)[0]
            patch({ ...b, columns: [...columns, { token, title, parts: 2 }] })
          }}
        >
          Add column
        </button>
      </details>
    </>
  )
}

export function Inspector({
  preset,
  roster,
  t,
  index,
  choose,
  change,
}: {
  preset: Preset
  roster: boolean
  t: Layout
  index: number
  choose: (index: number) => void
  change: (v: Layout) => void
}) {
  const b = t.blocks[index]
  const tokens = tokensFor(t.kind, preset, roster)
  const whenTokens = { ...tokens, logo: 'Competition logo' }
  const visibleOptions: Record<string, string> = {
    always: 'Always',
    exists: 'Field is filled in',
    missing: 'Field is blank',
    is: 'Field matches',
    isNot: 'Field differs',
  }
  const page = pageMM(t.kind, t.landscape)
  function update(blocks: Block[], next: number) {
    choose(next)
    change({ ...t, blocks })
  }
  function patch(b: Block) {
    change({ ...t, blocks: t.blocks.map((v, i) => (i === index ? b : v)) })
  }
  function move(next: number) {
    const blocks = [...t.blocks]
    blocks.splice(next, 0, ...blocks.splice(index, 1))
    update(blocks, next)
  }
  function copy() {
    const next = position(t, b, { x: b.x + 4, y: b.y + 4 })
    update([...t.blocks, next], t.blocks.length)
  }
  const theme = {
    ink: 'Text',
    accent: 'Accent',
    paper: 'Paper',
    muted: 'Muted',
    wash: 'Tint',
    custom: 'Custom',
  }
  const custom = b.colour.startsWith('#')
  return (
    <aside className="amds-inspector" aria-label="Item properties">
      <div className="amds-inspectorHead">
        <strong>Selected item</strong>
        <small>
          {index + 1} / {t.blocks.length}
        </small>
      </div>
      <select
        aria-label="Select item"
        className="input"
        value={index}
        onChange={(e) => choose(+e.target.value)}
      >
        {t.blocks.map((b, i) => (
          <option key={i} value={i}>
            {i + 1} · {itemTitle(b)}
          </option>
        ))}
      </select>
      <div className="amds-actionRow">
        <button
          className="btn small"
          title="Bring forward"
          aria-label="Bring forward"
          disabled={index === t.blocks.length - 1}
          onClick={() => move(index + 1)}
        >
          <MoveUp />
        </button>
        <button
          className="btn small"
          title="Send backward"
          aria-label="Send backward"
          disabled={index === 0}
          onClick={() => move(index - 1)}
        >
          <MoveDown />
        </button>
        <button
          className="btn small"
          title="Duplicate item"
          aria-label="Duplicate item"
          disabled={b.type === 'table' || t.blocks.length >= 56}
          onClick={copy}
        >
          <Copy />
        </button>
        <button
          className="btn small"
          title="Delete item"
          aria-label="Delete item"
          disabled={b.type === 'table' || t.blocks.length === 1}
          onClick={() =>
            update(
              t.blocks.filter((_, i) => i !== index),
              Math.max(0, index - 1)
            )
          }
        >
          <Trash2 />
        </button>
      </div>
      {b.type === 'text' && <TextSettings block={b} tokens={tokens} patch={patch} />}
      {b.type === 'table' && (
        <TableSettings block={b} t={t} tokens={tokensFor(t.kind, preset, roster, true)} patch={patch} />
      )}
      {b.type === 'shape' && (
        <Labeled label="Shape">
          <select
            className="input"
            value={b.shape}
            onChange={(e) => patch({ ...b, shape: e.target.value as typeof b.shape })}
          >
            <Options tokens={shapes} />
          </select>
        </Labeled>
      )}
      {b.type === 'logo' && (
        <small>
          The competition logo is set in Papers &amp; keys. The default item hides when there is no logo.
        </small>
      )}
      {b.type !== 'logo' && b.type !== 'image' && (
        <div className="row gap8">
          <Labeled label="Colour" extra="grow">
            <select
              className="input"
              value={custom ? 'custom' : b.colour}
              onChange={(e) => patch({ ...b, colour: e.target.value === 'custom' ? t.ink : e.target.value })}
            >
              <Options tokens={theme} />
            </select>
          </Labeled>
          {custom && (
            <input
              type="color"
              className="amds-colour"
              aria-label="Custom item colour"
              value={b.colour}
              onChange={(e) => patch({ ...b, colour: e.target.value })}
            />
          )}
        </div>
      )}
      <div className="amds-pair">
        {(['x', 'y', 'w', 'h'] as const).map((axis) => (
          <Labeled key={axis} label={{ x: 'Left', y: 'Top', w: 'Width', h: 'Height' }[axis] + ' (mm)'}>
            <Numeric
              value={b[axis]}
              step={0.1}
              min={axis === 'x' || axis === 'y' ? 0 : 1}
              max={axis === 'x' ? page.w - b.w : axis === 'y' ? page.h - b.h : axis === 'w' ? page.w : page.h}
              onNumber={(v) => patch(position(t, b, { [axis]: v }))}
            />
          </Labeled>
        ))}
      </div>
      {b.type !== 'table' && (
        <>
          <Labeled label="Show item">
            <select
              className="input"
              aria-label="Show item"
              value={b.when?.op ?? 'always'}
              onChange={(e) => {
                const when =
                  e.target.value === 'always'
                    ? undefined
                    : {
                        token: b.when?.token ?? Object.keys(tokens)[0],
                        value: b.when?.value ?? '',
                        op: e.target.value as NonNullable<Block['when']>['op'],
                      }
                patch({ ...b, when })
              }}
            >
              <Options tokens={visibleOptions} />
            </select>
          </Labeled>
          {b.when && (
            <Labeled label="Visibility field">
              <select
                className="input"
                aria-label="Visibility field"
                value={b.when.token}
                onChange={(e) => patch({ ...b, when: { ...b.when!, token: e.target.value } })}
              >
                <Options tokens={whenTokens} value={b.when.token} />
              </select>
            </Labeled>
          )}
          {b.when && (b.when.op === 'is' || b.when.op === 'isNot') && (
            <Labeled label="Compare with">
              <input
                className="input"
                aria-label="Compare with"
                value={b.when.value}
                maxLength={160}
                onChange={(e) => patch({ ...b, when: { ...b.when!, value: e.target.value } })}
              />
            </Labeled>
          )}
        </>
      )}
      <small>
        Items higher in the list sit behind later ones. Tab to an item and use the arrow keys to move it. Hold
        Alt to resize.
      </small>
    </aside>
  )
}
