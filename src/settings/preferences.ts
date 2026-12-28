import { useSyncExternalStore } from 'react'

export const defaultKeys = {
  overview: 'O',
  scan: 'I',
  marking: 'M',
  resume: 'R',
  focus: 'F',
  settings: 'S',
  table: 'T',
} as const
export type Command = keyof typeof defaultKeys
export const commandNames: Record<Command, string> = {
  overview: 'Overview',
  scan: 'Scan inbox',
  marking: 'Mark entry',
  resume: 'Continue where you left off',
  focus: 'Enter or leave focus mode',
  settings: 'Settings',
  table: 'Table view',
}
export type Preferences = {
  appearance: 'system' | 'light' | 'dark'
  zoom: number
  contrast: boolean
  reduceMotion: boolean
  density: 'compact' | 'comfortable' | 'large'
  lowMemory: boolean
  rail: 'auto' | 'open' | 'icons'
  keys: Record<Command, string>
}
export const commands = Object.keys(defaultKeys) as Command[]
const storageKey = 'automark.preferences.v2'
export function defaults(): Preferences {
  return {
    appearance: 'system',
    zoom: 100,
    contrast: false,
    reduceMotion: false,
    density: 'comfortable',
    lowMemory: false,
    rail: 'auto',
    keys: { ...defaultKeys },
  }
}
export function parsePreferences(value: unknown): Preferences {
  const base = defaults()
  if (!value || typeof value !== 'object' || Array.isArray(value)) return base
  const v = value as Partial<Preferences>
  for (const key of ['contrast', 'reduceMotion', 'lowMemory'] as const) base[key] = v[key] === true
  if (v.appearance === 'light' || v.appearance === 'dark') base.appearance = v.appearance
  if (v.density === 'compact' || v.density === 'large') base.density = v.density
  if (v.rail === 'open' || v.rail === 'icons') base.rail = v.rail
  if (typeof v.zoom === 'number' && Number.isInteger(v.zoom) && v.zoom >= 80 && v.zoom <= 140)
    base.zoom = v.zoom
  // Replace a corrupted key map as a unit. Partially restoring it could run
  // a different command with an existing key.
  if (v.keys && typeof v.keys === 'object') {
    const next = { ...base.keys }
    const used = new Set<string>()
    for (const name of commands) {
      const letter = v.keys[name]
      if (typeof letter !== 'string' || !/^[A-Z]?$/.test(letter) || used.has(letter)) return base
      next[name] = letter
      if (letter) used.add(letter)
    }
    base.keys = next
  }
  return base
}
export function shortcut(keys: Preferences['keys'], name: Command) {
  return keys[name] ? 'Alt+' + keys[name] : undefined
}
export function matchShortcut(
  keys: Preferences['keys'],
  e: Pick<
    KeyboardEvent,
    'altKey' | 'ctrlKey' | 'shiftKey' | 'metaKey' | 'isComposing' | 'defaultPrevented' | 'repeat' | 'key'
  >
) {
  if (
    !e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.shiftKey ||
    e.repeat ||
    e.isComposing ||
    e.defaultPrevented ||
    !/^[A-Za-z]$/.test(e.key)
  )
    return
  return commands.find((name) => keys[name] === e.key.toUpperCase())
}

function readStored() {
  if (typeof window === 'undefined') return defaults()
  try {
    const text = window.localStorage.getItem(storageKey)
    if (text && text.length <= 4096) return parsePreferences(JSON.parse(text))
  } catch {
    /* A restricted profile can still customise this session. */
  }
  return defaults()
}
let current = readStored()
const subscribers = new Set<() => void>()
const subscribe = (fn: () => void) => {
  subscribers.add(fn)
  return () => {
    subscribers.delete(fn)
  }
}
export const getPreferences = () => current
export function usePreferences() {
  return useSyncExternalStore(subscribe, getPreferences, getPreferences)
}

function applyAppearance() {
  const root = document.documentElement
  const dark =
    current.appearance === 'system'
      ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
      : current.appearance === 'dark'
  root.dataset.theme = dark ? 'dark' : 'light'
  root.dataset.density = current.density
  root.dataset.contrast = current.contrast ? 'high' : 'normal'
  root.dataset.motion = current.reduceMotion ? 'reduce' : 'system'
  root.dataset.memory = current.lowMemory ? 'low' : 'normal'
}
function cssZoom(percent: number) {
  document.documentElement.style.zoom = percent === 100 ? '' : String(percent / 100)
  document.documentElement.style.setProperty('--viewport-h', String(10000 / percent) + 'vh')
}
async function applyZoom() {
  const percent = current.zoom
  if (!window.vault?.setZoom) return cssZoom(percent)
  try {
    await window.vault.setZoom(percent)
    // A previous request may have needed the CSS fallback.
    if (current.zoom === percent) cssZoom(100)
  } catch {
    if (current.zoom === percent) cssZoom(percent)
  }
}
function accept(p: Preferences) {
  const prev = current
  current = p
  if (typeof document !== 'undefined') {
    applyAppearance()
    if (prev.zoom !== p.zoom) void applyZoom()
  }
  for (const fn of subscribers) fn()
}
export function changePreferences(value: Partial<Preferences>) {
  const next = parsePreferences({ ...current, ...value })
  accept(next)
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(next))
    return true
  } catch {
    return false
  }
}

/** Called once by the entry shell. Preferences apply to the library too,
 * without taking any pupil or competition data out of the project store. */
export function initialisePreferences() {
  if (typeof window === 'undefined') return
  applyAppearance()
  if (current.zoom !== 100) void applyZoom()
  const query = window.matchMedia?.('(prefers-color-scheme: dark)')
  const storage = (e: StorageEvent) => {
    if (e.key === storageKey || e.key === null) accept(readStored())
  }
  query?.addEventListener('change', applyAppearance)
  window.addEventListener('storage', storage)
  return () => {
    query?.removeEventListener('change', applyAppearance)
    window.removeEventListener('storage', storage)
  }
}
