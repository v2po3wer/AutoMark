import { capitaliseSuggestion, nameOptions } from '../handwriting/capitalise'
import { cleanPart } from '../handwriting/prepare'
import type { Reading } from '../handwriting/reader'
import { doubtful } from '../handwriting/parts'

export const boxLabels = ['First name', 'Surname'] as const
export type Pair = [string, string]

export function boxChoices(reading: Reading | undefined, smart: boolean) {
  if (!reading?.parts) return
  const options = reading.parts.map((part, i) => {
    const text = part.readings.map(cleanPart).filter(Boolean)
    // Keep lowercase particles at the start of a compound surname, just as
    // they are kept inside a full name. A prefix is for casing context only.
    const values = text.map((v) =>
      !smart ? v : i === 0 ? capitaliseSuggestion(v) : capitaliseSuggestion('A ' + v).slice(2)
    )
    return { options: [...new Set(values)], reason: part.flag || (doubtful(part) ? 'Check spelling' : '') }
  })
  // Match exactly the whole-name spelling that bulk acceptance uses.
  const best = nameOptions(reading.readings, smart)[0]
  if (best) {
    const words = best.split(' ')
    const boundary = reading.parts[0].readings[0].split(' ').length
    options[0].options[0] = words.slice(0, boundary).join(' ')
    options[1].options[0] = words.slice(boundary).join(' ')
  }
  return options
}

export function reviewFocus(r: Reading | undefined) {
  if (!r?.parts) return 0
  const [first, last] = r.parts
  if (!first.readings.length) return 0
  if (!last.readings.length) return 1
  return !doubtful(first) && doubtful(last) ? 1 : 0
}

export function selectDoubtful(input: HTMLInputElement, r: Reading | undefined) {
  selectBox(input, r, reviewSteps('', r)[0]?.box ?? -1)
}

export type CheckBox = 0 | 1 | -1
export type CheckStep = { id: string; box: CheckBox }

/** An unlocated concern, such as a duplicate name, is a whole-line check.
 * Do not blame an individual box without evidence. */
export function reviewSteps(id: string, r: Reading | undefined, whole = false): CheckStep[] {
  const boxes: CheckStep[] = []
  if (r?.parts) {
    if (doubtful(r.parts[0])) boxes.push({ id, box: 0 })
    if (doubtful(r.parts[1])) boxes.push({ id, box: 1 })
  }
  if (!boxes.length && (whole || (r && doubtful(r)))) boxes.push({ id, box: -1 })
  return boxes
}

export function remainingChecks(steps: CheckStep[]) {
  const n = new Set(steps.map((v) => v.id)).size
  const boxes = steps.filter((s) => s.box !== -1).length
  const lines = steps.length - boxes
  return [
    n + (n === 1 ? ' name left' : ' names left'),
    boxes ? boxes + (boxes === 1 ? ' box to check' : ' boxes to check') : '',
    lines ? lines + (lines === 1 ? ' full name to check' : ' full names to check') : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** F8 moves without approving what it skips. Preserve the displayed order,
 * including the current row when both of its boxes need attention. */
export function nextStepInReview(steps: CheckStep[], ids: string[], current?: CheckStep) {
  if (!current) return steps[0]
  const here = steps.findIndex((s) => s.id === current.id && s.box === current.box)
  if (here >= 0) return steps[(here + 1) % steps.length]
  const line = steps.findIndex((s) => s.id === current.id && (current.box === -1 || s.box === -1))
  if (line >= 0) return steps.slice(line + 1).find((s) => s.id !== current.id) ?? steps[0]
  const after = new Set(ids.slice(ids.indexOf(current.id) + 1))
  return steps.find((s) => s.id === current.id) ?? steps.find((s) => after.has(s.id)) ?? steps[0]
}

export function selectBox(input: HTMLInputElement, r: Reading | undefined, box: CheckBox) {
  if (box === -1 || !r?.parts) return input.select()
  const n = r.parts[0].readings[0]?.split(' ').length
  const value = input.value
  const words = value.split(' ')
  // An edited name can have a different number of words. Only narrow the
  // selection if the untouched part still identifies a reliable boundary.
  if (!n || n >= words.length) return input.select()
  let boundary = words.slice(0, n).join(' ').length
  const first = r.parts[0].readings[0],
    last = r.parts[1].readings[0]
  if (!first || !last) return input.select()
  if (value.toUpperCase() !== (first + ' ' + last).toUpperCase()) {
    if (value.toUpperCase().endsWith(' ' + last.toUpperCase())) boundary = value.length - last.length - 1
    else if (!value.toUpperCase().startsWith(first.toUpperCase() + ' ')) return input.select()
  }
  if (box === 0) input.setSelectionRange(0, boundary)
  else input.setSelectionRange(boundary + 1, value.length)
}
