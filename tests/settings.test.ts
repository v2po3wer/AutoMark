import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createProject, customPreset } from '../src/data/presets'
import { rememberMarking } from '../src/marking/resume'
import { rememberReview } from '../src/review/resume'
import { continuation, lastPage, nextAction, rememberPage } from '../src/settings/continuation'
import { navGroups, pageIcons } from '../src/settings/navigation'
import { defaultKeys, defaults, matchShortcut, parsePreferences, shortcut } from '../src/settings/preferences'
import {
  cleanText,
  excelCell,
  forgetLayouts,
  initialLayout,
  layoutKey,
  layoutPrefix,
  maximumLayouts,
  moveColumn,
  parseLayout,
  readLayout,
  rowsForView,
  saveLayout,
  tabText,
  toggleColumn,
  visibleColumns,
} from '../src/settings/table'
import { pages, titles } from '../src/ui/common'
import { actionItem, buildIndex, paletteSearch, registerIndex, search } from '../src/workspace/find'

function sample() {
  const p = createProject(customPreset())
  const paperId = p.preset.papers[0].id
  p.roster = ['Raúl Tay', 'Zoë Chen', "Laëla Mc'Leod"].map((name, i) => ({
    name,
    code: '000' + i,
    paperId,
    fields: { note: 'Private note' },
    email: 'private@example.test',
  }))
  p.scripts = p.roster.slice(0, 2).map((row, i) => ({
    id: 'record' + i,
    paperId,
    batchId: 'sample',
    page: i + 1,
    source: 'Hall 5.pdf',
    manual: i === 1,
    status: 'pending',
    studentCode: row.code,
    email: row.email,
    fields: { name: row.name },
    answers: ['123456789'],
    issues: [],
    image: i ? '' : 'privateimage',
  }))
  return p
}

function isolatedStorage(t: TestContext) {
  const store = new Map<string, string>()
  const stub = {
    get length() {
      return store.size
    },
    key: (n: number) => Array.from(store.keys())[n] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v)
    },
    removeItem: (k: string) => {
      store.delete(k)
    },
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: stub })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  return store
}

test('Preferences reject malformed scales, flag values and partial or duplicate bindings', () => {
  for (const invalid of [
    42,
    null,
    [],
    { zoom: 79 },
    { zoom: 140.5 },
    { zoom: '100' },
    { appearance: 'navy', contrast: 'true' },
    { keys: { scan: 'A' } },
    { keys: { ...defaultKeys, scan: 'S' } },
    { keys: { ...defaultKeys, focus: 'xx' } },
  ]) {
    assert.deepEqual(parsePreferences(invalid), defaults())
  }
  for (const zoom of [80, 110, 125, 140]) {
    const p = {
      ...defaults(),
      zoom,
      density: 'large',
      rail: 'icons',
      lowMemory: true,
      contrast: true,
      appearance: 'dark',
      keys: { ...defaultKeys, focus: '', table: '', resume: 'Q' },
    }
    assert.deepEqual(parsePreferences(p), p)
  }
  assert.deepEqual(parsePreferences({ contrast: true, keys: { overview: '#' } }), {
    ...defaults(),
    contrast: true,
  })
})
test('Shortcuts honour custom and disabled letters and leave IME, AltGr, repeat and handled events alone', () => {
  const keys = { ...defaultKeys, focus: '', settings: 'Q' }
  const e = {
    altKey: true,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    key: 'q',
    isComposing: false,
    repeat: false,
    defaultPrevented: false,
  }
  assert.equal(matchShortcut(keys, e), 'settings')
  assert.equal(shortcut(keys, 'settings'), 'Alt+Q')
  assert.equal(shortcut(keys, 'focus'), undefined)
  for (const ignored of [
    { key: 'S' },
    { key: 'f' },
    { key: '' },
    { key: 'ArrowDown' },
    { altKey: false },
    { ctrlKey: true },
    { metaKey: true },
    { repeat: true },
    { isComposing: true },
    { shiftKey: true },
    { defaultPrevented: true },
  ]) {
    assert.equal(matchShortcut(keys, { ...e, ...ignored }), undefined)
  }
})
test('Every navigation page has one command, a title and a single place on the project rail', () => {
  const links = ['overview', ...navGroups.flatMap((g) => g.pages), 'recovery', 'settings'].sort()
  assert.deepEqual(links, pages.slice().sort())
  assert.deepEqual(links, Object.keys(titles).sort())
  assert.deepEqual(links, Object.keys(pageIcons).sort())
  assert.deepEqual(
    links,
    buildIndex(sample(), titles)
      .flatMap(({ destination: d }) => (d.kind === 'page' ? [d.page] : []))
      .sort()
  )
})
test('Command results separate scanned scripts from mark entry and unstarted register rows', () => {
  const p = sample()
  const index = [...buildIndex(p, titles), ...registerIndex(p)]
  const actions = [actionItem('theme', 'Dark mode', 'Change display', 'night')]
  assert.equal(registerIndex(p).length, 1)
  assert.equal(registerIndex(p, '0000').length, 0)
  assert.deepEqual(search(index, '#0000 page 1').hits[0].destination, { kind: 'script', id: 'record0' })
  assert.deepEqual(search(index, 'zoe #0001').hits[0].destination, { kind: 'manual', id: 'record1' })
  assert.deepEqual(search(index, 'mcleod').hits[0].destination, { kind: 'roster', id: 'code:0002' })
  assert.equal(search(index, 'zoe p. 2').hits.length, 0)
  assert.equal(paletteSearch(index, actions, 'raul', 'tools').hits.length, 0)
  assert.equal(paletteSearch(index, actions, '', 'people').hits.length, 0)
  assert.equal(paletteSearch(index, actions, 'night', 'all').hits[0].destination.kind, 'action')
  assert.equal(paletteSearch(index, actions, 'P1', 'papers').hits[0].destination.kind, 'paper')
  assert.equal(paletteSearch(index, actions, 'P1', 'people').count, 3)
  assert.doesNotMatch(JSON.stringify(index), /privateimage\b|private note|123456789|@example/i)
})
test('Very large registers use targeted lookups without duplicate unstarted entries', () => {
  const p = sample()
  const target = p.roster[2]
  p.roster = Array(50001).fill(p.roster[0])
  p.roster.push(target)
  assert.deepEqual(registerIndex(p), [])
  assert.equal(registerIndex(p, target.code)[0].title, target.name)
  assert.deepEqual(registerIndex(p, p.scripts[0].studentCode), [])
  assert.deepEqual(registerIndex(p, '5999'), [])
})
test('Resume stays project-local, survives a visit to Settings and discards stale positions', (t) => {
  const store = isolatedStorage(t)
  const p = sample()
  assert.equal(continuation(p), undefined)
  rememberPage(p.id, 'review')
  rememberReview(p.id, { id: 'record0', focus: 'q:3', grid: true })
  rememberPage(p.id, 'overview')
  rememberPage(p.id, 'settings')
  assert.equal(lastPage(p.id), 'review')
  assert.equal(continuation(p)?.id, 'record0')
  assert.match(continuation(p)?.detail ?? '', /Q4/)
  assert.equal(continuation(p)?.tab, 'resume')
  assert.equal(continuation({ ...p, id: 'different' }), undefined)
  rememberPage(p.id, 'marking')
  rememberMarking(p, 'record1', 4)
  assert.match(continuation(p)?.detail ?? '', /Q5/)
  assert.equal(continuation(p)?.id, 'record1')
  assert.doesNotMatch(JSON.stringify([...store]), /private|Raúl|Zoë|Hall|123456789|0001/)
  assert.equal(continuation({ ...p, scripts: [] })?.id, undefined)
  store.set('automark.position.2.' + p.id, 'toString')
  assert.equal(lastPage(p.id), undefined)
})
test('Suggested next work respects import problems, pending marks, confirmation and uniform answers', () => {
  const p = sample()
  const suggestion = () =>
    nextAction(
      p,
      p.scripts.filter((x) => x.status === 'pending').length,
      p.scripts.filter((x) => x.status === 'reviewed').length
    )
  p.importWarnings = ['Check file']
  assert.equal(suggestion().page, 'scan')
  p.importWarnings = []
  assert.equal(suggestion().page, 'review')
  p.scripts[0].status = 'excluded'
  assert.equal(suggestion().page, 'marking')
  assert.equal(suggestion().id, p.scripts[1].id)
  p.scripts[1].status = 'reviewed'
  assert.equal(suggestion().page, 'verification')
  p.confirmed = true
  assert.equal(suggestion().page, 'delivery')
  p.confirmed = false
  p.scripts = []
  assert.equal(suggestion().page, 'papers')
})

test('Column moves, filters and sorting are independent of original row and ranking order', () => {
  const data = {
    headers: ['Name', 'Band', 'Score'],
    rows: [
      ['Marta', '', '1,200'],
      ['Téo', 'Blue', '-9.1'],
      ['Ali', 'Blue', '-10.2'],
    ],
  }
  const copy = structuredClone(data)
  const sorted = { ...initialLayout(3), sort: 2 }
  const moved = moveColumn(sorted, 2, -1)
  assert.deepEqual(visibleColumns(moved), [0, 2, 1])
  assert.deepEqual(
    rowsForView(data, moved, '').rows.map((r) => r[0]),
    ['Ali', 'Téo', 'Marta']
  )
  assert.deepEqual(rowsForView(data, moved, 'Teo').rows, [['Téo', '-9.1', 'Blue']])
  assert.deepEqual(rowsForView(data, { ...moved, column: 1, filter: 'blank' }, '').rows, [
    ['Marta', '1,200', ''],
  ])
  assert.deepEqual(
    rowsForView(data, { ...moved, column: 1, filter: 'filled', descending: true }, '').rows.map((r) => r[0]),
    ['Téo', 'Ali']
  )
  const hidden = toggleColumn({ ...moved, column: 2, filter: 'filled' }, 2)
  assert.equal(hidden.sort, null)
  assert.equal(hidden.column, null)
  assert.equal(hidden.filter, 'all')
  assert.equal(rowsForView(data, hidden, '-9').rows.length, 0)
  assert.equal(rowsForView(data, hidden, '').headers.length, 2)
  assert.deepEqual(data, copy)
})
test('Layouts never hide every column and fail safely on broken order, type and bounds', () => {
  const fresh = initialLayout(3)
  const hidden = toggleColumn(toggleColumn(fresh, 0), 1)
  assert.deepEqual(toggleColumn(hidden, 2), hidden)
  assert.deepEqual(moveColumn(fresh, 0, -1), fresh)
  for (const bad of [
    { hidden: [0, 1, 2] },
    { hidden: [8] },
    { hidden: ['1'] },
    { order: [0, 0, 2] },
    { order: [1, 2] },
    { column: -1 },
    { sort: 1, hidden: [1] },
    { order: null },
  ])
    assert.deepEqual(parseLayout({ ...hidden, ...bad }, 3), fresh)
  assert.deepEqual(parseLayout(hidden, 3), hidden)
})
test('Persisted table layouts contain validated settings only and stay separate from other app state', async (t) => {
  const store = isolatedStorage(t)
  const key = await layoutKey('project', 'register', 0, ['First name', 'Secret heading'])
  assert.match(key, /^automark\.table-view\.2\.[0-9a-f]{64}$/)
  assert.notEqual(await layoutKey('project', 'register', 0, ['Other', 'Secret heading']), key)
  assert.notEqual(await layoutKey('other', 'register', 0, ['First name', 'Secret heading']), key)
  const layout = { ...initialLayout(2), descending: true, sort: 1, pinFirst: true }
  const withExtra = { ...layout, query: 'private search' }
  assert.equal(saveLayout(key, withExtra), true)
  assert.deepEqual(readLayout(key, 2), layout)
  assert.doesNotMatch(JSON.stringify([...store]), /private|Secret|heading|project|register/)
  store.set(key, '{')
  assert.deepEqual(readLayout(key, 2), initialLayout(2))
  for (let i = 1; i < maximumLayouts; i++) store.set(layoutPrefix + String(i).padStart(64, '0'), '{}')
  assert.equal(saveLayout(layoutPrefix + 'f'.repeat(64), layout), false)
  assert.equal(saveLayout(key, layout), true)
  store.set('unrelated', 'ok')
  assert.equal(forgetLayouts(), true)
  assert.deepEqual([...store], [['unrelated', 'ok']])
})
test('Copying text protects spreadsheet labels, separators and codes while retaining negative scores', () => {
  for (const label of [
    '=1+2',
    '+1',
    '@SUM(A1)',
    '-1+3',
    '＝1',
    '\u200e=1',
    '\u034f=1',
    '  +42',
    '\t=1',
    '"=5',
    '0099',
    '011',
    '1234567890123456',
  ]) {
    assert.ok(excelCell(label).startsWith("'"), label)
  }
  for (const value of ['-2', '0', '-0.35', '19.75%', 'B+', '3.14']) assert.equal(excelCell(value), value)
  assert.equal(cleanText(' A  \nline\r\tbreak '), 'A line break')
  assert.equal(
    tabText({ headers: ['Name', 'ID'], rows: [['=\tHYPERLINK\ntext', '0005']] }),
    "Name\tID\r\n'= HYPERLINK text\t'0005"
  )
})
