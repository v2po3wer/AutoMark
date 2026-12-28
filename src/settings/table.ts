/** The optional table view works on a one-time snapshot of rendered text.
 * Nothing here mutates the table, underlying data or the displayed ranking. */
export type TableData = { headers: string[]; rows: string[][] }
export type TableLayout = {
  order: number[]
  hidden: number[]
  sort: number | null
  descending: boolean
  filter: 'all' | 'blank' | 'filled'
  column: number | null
  fit: 'natural' | 'wrap'
  pinFirst: boolean
}
export const layoutPrefix = 'automark.table-view.2.'
export const maximumColumns = 400
export const maximumLayouts = 50
export function initialLayout(count: number): TableLayout {
  return {
    order: Array.from({ length: count }, (_, i) => i),
    hidden: [],
    sort: null,
    descending: false,
    filter: 'all',
    column: null,
    fit: 'natural',
    pinFirst: false,
  }
}
export function parseLayout(value: unknown, count: number): TableLayout {
  const fallback = initialLayout(count)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback
  const v = value as Partial<TableLayout>
  const column = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < count
  const valid = (list: unknown): list is number[] =>
    Array.isArray(list) && list.length <= count && list.every(column) && new Set(list).size === list.length
  if (!valid(v.order) || v.order.length !== count || !valid(v.hidden) || v.hidden.length >= count)
    return fallback
  const hidden = v.hidden
  if (v.sort != null && (!column(v.sort) || hidden.includes(v.sort))) return fallback
  if (v.column != null && (!column(v.column) || hidden.includes(v.column))) return fallback
  return {
    order: v.order,
    hidden,
    sort: v.sort ?? null,
    descending: v.descending === true,
    filter: v.column != null && (v.filter === 'blank' || v.filter === 'filled') ? v.filter : 'all',
    column: v.column ?? null,
    fit: v.fit === 'wrap' ? 'wrap' : 'natural',
    pinFirst: v.pinFirst === true,
  }
}
export function visibleColumns(layout: TableLayout) {
  return layout.order.filter((n) => !layout.hidden.includes(n))
}
export function moveColumn(layout: TableLayout, position: number, delta: -1 | 1): TableLayout {
  const order = [...layout.order]
  const dest = position + delta
  if (!Number.isInteger(position) || order[position] === undefined || order[dest] === undefined) return layout
  ;[order[position], order[dest]] = [order[dest], order[position]]
  return { ...layout, order }
}
export function toggleColumn(layout: TableLayout, column: number): TableLayout {
  if (!layout.order.includes(column)) return layout
  if (layout.hidden.includes(column)) return { ...layout, hidden: layout.hidden.filter((n) => n !== column) }
  if (layout.hidden.length === layout.order.length - 1) return layout
  return {
    ...layout,
    hidden: [...layout.hidden, column],
    ...(layout.sort === column ? { sort: null, descending: false } : {}),
    ...(layout.column === column ? { column: null, filter: 'all' as const } : {}),
  }
}
const collator = new Intl.Collator('en-GB', { sensitivity: 'base', numeric: true })
function compare(a: string, b: string) {
  const number = /^[+\-\u2212]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?%?$/
  const numeric = (s: string) => Number(s.replace(/[,%]/g, '').replace('\u2212', '-'))
  if (number.test(a) && number.test(b) && a.endsWith('%') === b.endsWith('%')) return numeric(a) - numeric(b)
  return collator.compare(a, b)
}
const folded = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
export function rowsForView(data: TableData, layout: TableLayout, query: string): TableData {
  const q = folded(query.trim())
  const columns = visibleColumns(layout)
  const filtered = data.rows.filter((row) => {
    if (
      layout.column !== null &&
      layout.filter !== 'all' &&
      !!row[layout.column].trim() !== (layout.filter === 'filled')
    )
      return false
    return (
      !q ||
      (layout.column == null ? columns : [layout.column]).some((column) => folded(row[column]).includes(q))
    )
  })
  const sort = layout.sort
  if (sort !== null) filtered.sort((a, b) => compare(a[sort], b[sort]) * (layout.descending ? -1 : 1))
  const select = (row: string[]) => columns.map((n) => row[n])
  return { headers: select(data.headers), rows: filtered.map(select) }
}
export function cleanText(value: string) {
  return value
    .replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
}
/** Keep plain negative numbers numeric. Protect formula-like labels, leading
 * zeros and strings containing invisible direction characters. Copied lines
 * never contain embedded spreadsheet separators. */
export function excelCell(value: string) {
  const clean = cleanText(value)
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?%?$/.test(clean) && clean.length <= 15) return clean
  const candidate = clean.normalize('NFKC').replace(/^[\s\p{Cf}\p{Mn}]+/u, '')
  return /^[=+@\-"']/.test(candidate) || /^0\d/.test(candidate) || /^\d{16}/.test(candidate)
    ? "'" + clean
    : clean
}
export function tabText(data: TableData) {
  return [data.headers, ...data.rows].map((row) => row.map(excelCell).join('\t')).join('\r\n')
}

/** Key columns by their shape and project. Only display options and the
 * digest are persisted. Never store rows, headings or free-form searches. */
export async function layoutKey(projectId: string, page: string, index: number, headers: string[]) {
  const source = JSON.stringify([projectId, page, index, headers])
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
  return (
    layoutPrefix + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  )
}
export function readLayout(key: string, count: number) {
  try {
    const text = localStorage.getItem(key)
    if (text && text.length <= 8192) return parseLayout(JSON.parse(text), count)
  } catch {
    /* Private browsing may disable persistent layouts. */
  }
  return initialLayout(count)
}
function savedKeys() {
  const keys: string[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key?.startsWith(layoutPrefix)) keys.push(key)
  }
  return keys
}
export function saveLayout(key: string, layout: TableLayout | null) {
  if (!key.startsWith(layoutPrefix) || !/^[0-9a-f]{64}$/.test(key.slice(layoutPrefix.length))) return false
  try {
    if (layout) {
      const keys = savedKeys()
      if (!keys.includes(key) && keys.length >= maximumLayouts) return false
      localStorage.setItem(key, JSON.stringify(parseLayout(layout, layout.order.length)))
    } else localStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}
export function forgetLayouts() {
  try {
    for (const k of savedKeys()) localStorage.removeItem(k)
    return true
  } catch {
    return false
  }
}
