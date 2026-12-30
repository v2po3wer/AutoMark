import { ArrowDown, ArrowUp, ArrowLeft, ArrowRight, ImagePlus, Plus, Trash2 } from 'lucide-react'
import { loadUrl } from '../core/io'
import type { Paper, Field } from '../core/types'
import { Labeled, Numeric, errorText, inputFile } from '../ui/common'
import type { PagePlan } from '../scan/layout'
import { inOrder } from './geometry'
import { change, editItem, partIndex, reorder, type Part, type Zone } from './edit'
import { sheetArtwork, type SheetDesign } from './design'

type Props = {
  paper: Paper
  layout?: PagePlan
  parts: Zone[]
  part: Part
  locked: boolean
  fieldsLocked: boolean
  choose: (part: Part) => void
  replace: (next: Paper) => void
  addField: (kind: Field['kind']) => void
  problem: (message: string) => void
  editQuestions: () => void
}

function Unit({
  label,
  value,
  set,
  min,
  max,
}: {
  label: string
  value: number
  set: (n: number) => void
  min: number
  max: number
}) {
  return (
    <Labeled label={label}>
      <Numeric min={min} max={max} step={1} value={value} onNumber={set} />
    </Labeled>
  )
}

function Shift({
  move,
  index,
  total,
  vertical = false,
}: {
  move: (n: number) => void
  index: number
  total: number
  vertical?: boolean
}) {
  const Previous = vertical ? ArrowUp : ArrowLeft
  const Next = vertical ? ArrowDown : ArrowRight
  return (
    <div className="split">
      <button className="btn small" disabled={index <= 0} onClick={() => move(index - 1)}>
        <Previous /> {vertical ? 'Earlier' : 'Left'}
      </button>
      <small>
        {index + 1} of {total}
      </small>
      <button className="btn small" disabled={index === total - 1} onClick={() => move(index + 1)}>
        {vertical ? 'Later' : 'Right'} <Next />
      </button>
    </div>
  )
}

function Alignment({
  value,
  pick,
}: {
  value: NonNullable<SheetDesign['headingAlign']>
  pick: (v: NonNullable<SheetDesign['headingAlign']>) => void
}) {
  return (
    <div className="sd-picks" role="group" aria-label="Text alignment">
      {(['left', 'center', 'right'] as const).map((a) => (
        <button key={a} aria-pressed={value === a} onClick={() => pick(a)}>
          {a === 'left' ? 'Left' : a === 'center' ? 'Centre' : 'Right'}
        </button>
      ))}
    </div>
  )
}

export function Inspector({
  paper,
  layout,
  parts,
  part,
  locked,
  fieldsLocked,
  choose,
  replace,
  addField,
  problem,
  editQuestions,
}: Props) {
  const design = paper.sheet
  const id = partIndex(part)
  const item = part.startsWith('item-') ? design?.items?.[id] : undefined
  const field = part.startsWith('field-') ? paper.fields[id] : undefined
  const grid = part.startsWith('block-')
  const columns = layout?.blocks.length ?? design?.columns ?? 1
  const blocks = inOrder(columns, design?.order)
  const fieldOrder = inOrder(paper.fields.length, design?.fieldOrder)
  const set = (patch: Partial<SheetDesign>) => replace(change(paper, patch))
  const custom = design?.custom ?? { width: 210, height: 297 }
  function patchField(patch: Partial<Field>) {
    replace({ ...paper, fields: paper.fields.map((f, i) => (i === id ? { ...f, ...patch } : f)) })
  }
  function dropField() {
    const fields = paper.fields.filter((_, i) => i !== id)
    const order = fieldOrder.filter((i) => i !== id).map((i) => (i > id ? i - 1 : i))
    replace(change({ ...paper, fields }, { fieldOrder: order }))
    choose('details')
  }
  async function image() {
    const file = (await inputFile('image/png,image/jpeg'))[0]
    if (!file) return
    try {
      if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 2_900_000)
        throw new Error('Choose a PNG or JPEG up to 2.9 MB.')
      const url = await loadUrl(file)
      if (!sheetArtwork(url)) throw new Error('Choose a valid image up to 20 megapixels.')
      const image = new Image()
      image.src = url
      await image.decode()
      if (image.naturalHeight * image.naturalWidth > 20_000_000)
        throw new Error('Use a logo up to 20 megapixels.')
      set({ artwork: url, logo: design?.logo === 'right' ? 'right' : 'left' })
    } catch (e) {
      problem(errorText(e))
    }
  }
  function dropItem() {
    set({ items: design?.items?.filter((_, i) => i !== id) })
    choose('page')
  }
  return (
    <aside className="sd-inspector" aria-label="Design properties">
      <div className="sd-properties">
        <div className="sd-picks" role="group" aria-label="Components">
          {(
            [
              ['page', 'Page'],
              ['heading', 'Heading'],
              ['details', 'Fields'],
              ['block-0', 'Answers'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              aria-pressed={
                part === key ||
                (key === 'heading' && part === 'logo') ||
                (key === 'block-0' && grid) ||
                (key === 'details' && !!field)
              }
              onClick={() => choose(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          className="input"
          aria-label="Selected component"
          value={part}
          onChange={(e) => choose(e.target.value as Part)}
        >
          <option value="page">Page layout</option>
          <option value="heading">Heading</option>
          <option value="logo">Logo</option>
          <option value="details">Candidate details</option>
          {fieldOrder.map((i) => (
            <option key={'field-' + i} value={'field-' + i}>
              {paper.fields[i].label || 'Unnamed field'}
            </option>
          ))}
          <option value="instructions">Instructions</option>
          {parts
            .filter((z) => z.key.startsWith('block-'))
            .map((z) => (
              <option key={z.key} value={z.key}>
                {z.label}
              </option>
            ))}
          {grid && !parts.some((z) => z.key === part) && <option value={part}>Answer spacing</option>}
          {design?.items?.map((it, i) => (
            <option key={'item-' + i} value={'item-' + i}>
              {it.kind === 'text' ? 'Note ' : 'Divider '}
              {i + 1}
            </option>
          ))}
        </select>
      </div>
      <div className="sd-scroll stack" key={part}>
        {part === 'page' && (
          <>
            <Labeled label="Paper size">
              <select
                className="input"
                value={design?.size ?? 'a4'}
                onChange={(e) => {
                  const size = e.target.value as SheetDesign['size']
                  set({ size, custom: size === 'custom' ? custom : undefined })
                }}
              >
                <option value="a4">A4 · 210 × 297 mm</option>
                <option value="a3">A3 · 297 × 420 mm</option>
                <option value="letter">US Letter · 8½ × 11 in</option>
                <option value="custom">Custom portrait</option>
              </select>
            </Labeled>
            {design?.size === 'custom' && (
              <div className="two">
                <Unit
                  label="Width (mm)"
                  min={200}
                  max={330}
                  value={custom.width}
                  set={(width) => set({ custom: { ...custom, width } })}
                />
                <Unit
                  label="Height (mm)"
                  min={275}
                  max={470}
                  value={custom.height}
                  set={(height) => set({ custom: { ...custom, height } })}
                />
              </div>
            )}
            <p className="small-text">
              Print at actual size. The four registration marks and two codes are fixed for reliable scanning.
            </p>
            <div className="two">
              <Labeled label="Type">
                <select
                  className="input"
                  value={design?.font ?? 'serif'}
                  onChange={(e) => set({ font: e.target.value as SheetDesign['font'] })}
                >
                  <option value="serif">Serif</option>
                  <option value="sans">Sans serif</option>
                </select>
              </Labeled>
              <Labeled label="Accent">
                <select
                  className="input"
                  value={design?.colour ?? 'ink'}
                  onChange={(e) => set({ colour: e.target.value as SheetDesign['colour'] })}
                >
                  <option value="ink">Black</option>
                  <option value="teal">Teal</option>
                  <option value="blue">Navy</option>
                  <option value="plum">Plum</option>
                </select>
              </Labeled>
            </div>
            <Labeled label="Answer rows">
              <select
                className="input"
                value={design?.style ?? 'stripe'}
                onChange={(e) => set({ style: e.target.value as SheetDesign['style'] })}
              >
                <option value="stripe">Alternating shading</option>
                <option value="plain">Unshaded</option>
                <option value="lines">Ruled</option>
              </select>
            </Labeled>
            <label className="check">
              <input
                type="checkbox"
                checked={design?.scheme !== false}
                onChange={(e) => set({ scheme: e.target.checked })}
              />{' '}
              Show marking scheme if it fits
            </label>
            <small>The scheme uses spare space below the last answer block. Written papers omit it.</small>
            <button className="btn" onClick={() => choose('instructions')}>
              Edit instructions
            </button>
          </>
        )}
        {part === 'heading' && (
          <>
            <Labeled label="Sheet title" hint="Leave blank for the competition name and season.">
              <input
                className="input"
                maxLength={152}
                placeholder="Competition name"
                value={design?.heading ?? ''}
                onChange={(e) => set({ heading: e.target.value })}
              />
            </Labeled>
            <Labeled label="Subtitle">
              <input
                className="input"
                maxLength={140}
                placeholder={paper.title + ' · Answer sheet'}
                value={design?.subtitle ?? ''}
                onChange={(e) => set({ subtitle: e.target.value })}
              />
            </Labeled>
            <Unit
              label="Title size (pt)"
              min={14}
              max={27}
              value={design?.headingSize ?? 25}
              set={(headingSize) => set({ headingSize })}
            />
            <Alignment
              value={design?.headingAlign ?? 'center'}
              pick={(headingAlign) => set({ headingAlign })}
            />
            <small>
              AutoMark reduces long headings to fit the reserved space between the logo and the paper code.
            </small>
            <button className="btn" onClick={() => choose('logo')}>
              Edit logo
            </button>
          </>
        )}
        {part === 'logo' && (
          <>
            <Labeled label="Logo position">
              <select
                className="input"
                value={design?.logo ?? 'left'}
                onChange={(e) => set({ logo: e.target.value as SheetDesign['logo'] })}
              >
                <option value="left">Left of title</option>
                <option value="right">Right of title</option>
                <option value="none">Hide logo</option>
              </select>
            </Labeled>
            <button className="btn" onClick={() => void image()}>
              <ImagePlus /> {design?.artwork ? 'Replace' : 'Choose'} sheet logo
            </button>
            {design?.artwork && (
              <button className="link" onClick={() => set({ artwork: undefined })}>
                Use competition logo
              </button>
            )}
            <small>
              {design?.artwork
                ? 'A separate logo is attached to this paper.'
                : 'Uses the competition logo, if available.'}{' '}
              A sheet logo does not alter the original competition artwork.
            </small>
          </>
        )}
        {part === 'instructions' && (
          <>
            <Labeled label="Printed instructions">
              <textarea
                className="input"
                rows={6}
                maxLength={400}
                value={paper.instructions}
                onChange={(e) => replace({ ...paper, instructions: e.target.value })}
              />
            </Labeled>
            <small>
              Use up to three short lines. AutoMark adds legends for multiple selections and digit grids.
            </small>
            <fieldset className="sd-controls" disabled={locked}>
              <Unit
                label="Space above (pt)"
                min={0}
                max={140}
                value={design?.instructionOffset ?? 0}
                set={(instructionOffset) => set({ instructionOffset })}
              />
            </fieldset>
          </>
        )}
        {part === 'details' && (
          <>
            <Labeled label="Details heading">
              <input
                className="input"
                maxLength={32}
                value={design?.fieldHeading ?? ''}
                placeholder="Your details"
                onChange={(e) => set({ fieldHeading: e.target.value || undefined })}
              />
            </Labeled>
            <fieldset className="sd-controls" disabled={locked || !fieldOrder.length}>
              <Unit
                label="Space above (pt)"
                min={0}
                max={140}
                value={design?.fieldOffset ?? 0}
                set={(fieldOffset) => set({ fieldOffset })}
              />
            </fieldset>
            <div className="stack tight">
              {fieldOrder.map((i) => (
                <button key={i} className="sd-entry" onClick={() => choose(`field-${i}`)}>
                  {paper.fields[i].label || 'Unnamed field'}{' '}
                  <small>{paper.fields[i].kind === 'text' ? 'Text' : 'Choice'}</small>
                </button>
              ))}
            </div>
            <div className="actions">
              <button
                className="btn small"
                disabled={fieldsLocked || paper.fields.length >= 12}
                onClick={() => addField('text')}
              >
                <Plus /> Text field
              </button>
              <button
                className="btn small"
                disabled={fieldsLocked || paper.fields.length >= 12}
                onClick={() => addField('choice')}
              >
                <Plus /> Choice field
              </button>
            </div>
            <small>
              {fieldsLocked
                ? 'Fields are protected after a register, print or scan.'
                : 'Use a text field for a name, candidate ID or other details. Shaded choices are read by the scanner.'}
            </small>
          </>
        )}
        {field && (
          <>
            {fieldOrder.length > 1 && (
              <fieldset disabled={locked} className="sd-controls">
                <Shift
                  vertical
                  index={fieldOrder.indexOf(id)}
                  total={fieldOrder.length}
                  move={(n) => set({ fieldOrder: reorder(fieldOrder, id, n) })}
                />
              </fieldset>
            )}
            <fieldset className="sd-controls stack tight" disabled={fieldsLocked}>
              <Labeled
                label={
                  field.role === 'name' && field.splitName ? 'Label for pre-filled names' : 'Printed label'
                }
              >
                <input
                  className="input"
                  maxLength={54}
                  value={field.label}
                  onChange={(e) => patchField({ label: e.target.value })}
                />
              </Labeled>
              {field.kind === 'text' ? (
                <Labeled label="Use as">
                  <select
                    className="input"
                    value={field.role}
                    onChange={(e) =>
                      patchField({
                        role: e.target.value as Field['role'],
                        splitName: e.target.value === 'name' || undefined,
                      })
                    }
                  >
                    <option value="name">Name</option>
                    <option value="email">Email</option>
                    <option value="other">Other text</option>
                  </select>
                </Labeled>
              ) : (
                <Labeled label="Choices" hint="One per line, from 2 to 20.">
                  <textarea
                    rows={5}
                    className="input"
                    value={field.options.join('\n')}
                    onChange={(e) => patchField({ options: e.target.value.split('\n') })}
                  />
                </Labeled>
              )}
              <label className="check">
                <input
                  type="checkbox"
                  checked={field.required}
                  onChange={(e) => patchField({ required: e.target.checked })}
                />{' '}
                Require a response
              </label>
              <button className="btn small" onClick={dropField}>
                <Trash2 /> Remove field
              </button>
            </fieldset>
            {field.kind === 'text' && field.role === 'name' && (
              <label className="check">
                <input
                  type="checkbox"
                  disabled={fieldsLocked}
                  checked={!!field.splitName}
                  onChange={(e) => patchField({ splitName: e.target.checked })}
                />
                Separate First name and Surname boxes
              </label>
            )}
            {field.kind === 'text' && field.role === 'name' && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={field.blockCapitals !== false}
                  onChange={(e) => patchField({ blockCapitals: e.target.checked })}
                />{' '}
                Ask for block capitals
              </label>
            )}
            {fieldsLocked && (
              <small>Issued sheets, scans or register entries protect the field structure.</small>
            )}
            <button className="link" onClick={() => choose('details')}>
              All fields
            </button>
          </>
        )}
        {grid && (
          <>
            <fieldset className="sd-controls stack tight" disabled={locked}>
              <div className="two">
                <Labeled label="Columns">
                  <select
                    className="input"
                    value={design?.columns ?? 0}
                    onChange={(e) =>
                      set({ columns: Number(e.target.value), offsets: undefined, order: undefined })
                    }
                  >
                    <option value={0}>Auto</option>
                    {[1, 2, 3, 4].map((c) => (
                      <option key={c} disabled={c > paper.questions.length} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </Labeled>
                <Labeled label="Spacing">
                  <select
                    className="input"
                    value={design?.density ?? 'regular'}
                    onChange={(e) => set({ density: e.target.value as SheetDesign['density'] })}
                  >
                    <option value="regular">Standard</option>
                    <option value="compact">Compact</option>
                    <option value="large">Large</option>
                  </select>
                </Labeled>
              </div>
              <div className="two">
                <Unit
                  label="Width (%)"
                  min={40}
                  max={100}
                  value={design?.width ?? 100}
                  set={(width) => set({ width })}
                />
                <Unit
                  label="Gutter (pt)"
                  min={10}
                  max={36}
                  value={design?.gutter ?? 14}
                  set={(gutter) => set({ gutter })}
                />
              </div>
              {Number(design?.width ?? 100) < 100 && (
                <label className="sd-slider">
                  <span>Horizontal position</span>
                  <output>{design?.align ?? 50}%</output>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={design?.align ?? 50}
                    onChange={(e) => set({ align: e.target.valueAsNumber })}
                  />
                </label>
              )}
              <Unit
                label={'Block ' + (id + 1) + ' · space above (pt)'}
                min={0}
                max={450}
                value={design?.offsets?.[id] ?? 0}
                set={(y) => {
                  const offsets = Array.from({ length: Math.max(columns, id + 1) }, (_, i) =>
                    i === id ? y : (design?.offsets?.[i] ?? 0)
                  )
                  set({ offsets })
                }}
              />
              {blocks.length > 1 && blocks.includes(id) && (
                <Shift
                  index={blocks.indexOf(id)}
                  total={blocks.length}
                  move={(n) => set({ order: reorder(blocks, id, n) })}
                />
              )}
              <button
                className="link"
                onClick={() =>
                  set({
                    offsets: undefined,
                    order: undefined,
                    columns: undefined,
                    gutter: undefined,
                    width: undefined,
                    align: undefined,
                    density: undefined,
                  })
                }
              >
                Reset answer spacing
              </button>
            </fieldset>
            <small>
              Each block keeps its question range. Drag across columns to swap the order. Changes adjust the
              shared print and scanning coordinates.
            </small>
            {paper.questions.some((q) => q.mode === 'integer' && q.integerGrid) && (
              <small>Shade digits from top to bottom. Include leading zeroes and a sign where shown.</small>
            )}
            <button className="btn" onClick={editQuestions}>
              Edit questions &amp; keys
            </button>
          </>
        )}
        {item && (
          <>
            {item.kind === 'text' && (
              <>
                <Labeled label="Printed note">
                  <textarea
                    className="input"
                    maxLength={320}
                    rows={4}
                    value={item.text}
                    onChange={(e) => replace(editItem(paper, id, { text: e.target.value }))}
                  />
                </Labeled>
                <Alignment value={item.align} pick={(align) => replace(editItem(paper, id, { align }))} />
                <Unit
                  label="Type size (pt)"
                  value={item.size}
                  min={8}
                  max={24}
                  set={(size) => replace(editItem(paper, id, { size }))}
                />
              </>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={item.bold}
                onChange={(e) => replace(editItem(paper, id, { bold: e.target.checked }))}
              />
              {item.kind === 'text' ? 'Bold' : 'Thicker rule'}
            </label>
            <div className="two">
              {(
                [
                  ['x', 'Left', 42, 551],
                  ['y', 'Top', 110, 760],
                  ['w', 'Width', 25, 511],
                  ['h', 'Height', 3, 130],
                ] as const
              ).map(([key, label, min, max]) => (
                <Unit
                  key={key}
                  label={label + ' (pt)'}
                  min={min}
                  max={max}
                  value={item[key]}
                  set={(n) => replace(editItem(paper, id, { [key]: n }))}
                />
              ))}
            </div>
            <small>
              Drag into unused space. Each box must clear the answer blocks and all registration marks.
            </small>
            <button className="btn small" onClick={dropItem}>
              <Trash2 /> Remove {item.kind === 'text' ? 'note' : 'divider'}
            </button>
          </>
        )}
      </div>
    </aside>
  )
}
