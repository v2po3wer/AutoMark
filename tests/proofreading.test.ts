import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Result, Script } from '../src/core/types'
import { nameProof, proofList, returningView } from '../src/names/proof'

function row(page: number, saved = '', registered = '', paper = 'P1', status: Script['status'] = 'reviewed') {
  return {
    paper: {
      id: paper,
      code: paper,
      title: paper + ' title',
      fields: [{ kind: 'text', id: 'name', role: 'name' }],
    },
    script: {
      id: String(page),
      fields: { name: saved },
      page,
      status,
      source: 'Part 1.pdf',
      studentCode: String(page * 10),
      registerName: registered || undefined,
    },
    student: saved || registered || 'Pupil ' + page * 10,
    invites: [],
  } as unknown as Result
}
test('proofreading groups possible repeats without changing names or treating shared codes as evidence', () => {
  const rows = [
    row(1, 'O’Neil-Rae Zoë'),
    row(2, "o'neil rae zoe\u0308", '', 'P2'),
    row(3, 'oneilrae zoe'),
    row(4, 'Anne'),
    row(5, 'Anne', '', 'P1', 'excluded'),
    row(6, 'Anne', '', 'P1', 'pending'),
  ]
  const snapshot = structuredClone(rows)
  const proof = nameProof(rows)
  assert.deepEqual(
    proof.map((r) => r.repeat),
    [true, true, false, false]
  )
  assert.equal(proofList(proof, 'repeat', 'P2', '', 'name').length, 1)
  assert.deepEqual(rows, snapshot)
})
test('proofreading keeps report placeholders apart from recorded names and register matches', () => {
  const proof = nameProof([
    row(1),
    row(2),
    row(3, '', 'Ari Li'),
    row(4, 'Adi B.'),
    row(5, 'Nia', '', 'P1', 'ready'),
  ])
  assert.deepEqual(
    proofList(proof, 'missing', '', '', 'name').map((r) => r.result.student),
    ['Pupil 10', 'Pupil 20']
  )
  assert.equal(proofList(proof, 'typed', '', '', 'name').length, 4)
  assert.equal(proofList(proof, 'repeat', '', '', 'name').length, 0)
  assert.equal(proofList(proof, 'all', '', 'ari 30 part', 'name')[0].saved, 'Ari Li')
  assert.equal(proofList(proof, 'all', '', 'Pupil 10', 'name').length, 0)
})
test('recipient check includes invitations even without a certificate, with numeric page ordering', () => {
  const a = row(12, 'B L', '', 'P2'),
    b = row(2, 'C T'),
    c = row(3, 'A P')
  a.certificate = { label: 'Gold' } as NonNullable<Result['certificate']>
  b.invites = [{ label: 'Round 2' } as Result['invites'][number]]
  const proof = nameProof([a, b, c])
  assert.deepEqual(
    proofList(proof, 'recipients', '', '', 'source').map((r) => r.saved),
    ['C T', 'B L']
  )
  assert.deepEqual(
    proofList(proof, 'all', '', '', 'paper').map((r) => r.saved),
    ['A P', 'C T', 'B L']
  )
  assert.deepEqual(
    proofList(proof, 'all', '', '', 'name').map((r) => r.saved),
    ['A P', 'B L', 'C T']
  )
  assert.deepEqual(
    proof.map((r) => r.saved),
    ['B L', 'C T', 'A P']
  )
})

test('proofreading flags a different register spelling and searches both forms without overwriting either', () => {
  const rows = [
    row(1, 'Isla O’Neill', 'Isla O’Neil'),
    row(2, 'ZOË  LI', 'Zoe\u0308 Li'),
    row(3, '', 'Elsa Wu'),
  ]
  const copy = structuredClone(rows)
  const proof = nameProof(rows)
  assert.deepEqual(
    proof.map((r) => r.different),
    [true, false, false]
  )
  assert.equal(proofList(proof, 'different', '', 'isla', 'name')[0].saved, 'Isla O’Neill')
  assert.equal(proofList(proof, 'different', '', 'O’Neill', 'name').length, 1)
  assert.equal(
    proofList(nameProof([row(4, 'Alex Li', 'Alix Li')]), 'different', '', 'Alix', 'name')[0].saved,
    'Alex Li'
  )
  assert.deepEqual(rows, copy)
})

test('the current register is checked by code and paper, without filling a blank on the report', () => {
  const rows = [row(1, 'Ari Lee', 'Ari Lee'), row(2, 'Uma Roy', 'Uma Ray'), row(3), row(4, '', 'Max Yu')]
  const people = ['Ari Li', 'Someone Else', 'Jamie Ross', 'Max Wu'].map((name, i) => ({
    name,
    paperId: i === 1 ? 'P2' : 'P1',
    code: String((i + 1) * 10),
    fields: {},
    email: '',
  }))
  const before = structuredClone([rows, people])
  const proof = nameProof(rows, people)
  assert.deepEqual(
    proof.map((r) => r.registered),
    ['Ari Li', '', 'Jamie Ross', 'Max Wu']
  )
  assert.deepEqual(
    proof.map((r) => r.different),
    [true, false, false, true]
  )
  assert.deepEqual(
    proofList(proof, 'missing', '', '', 'name').map((r) => r.result.script.id),
    ['3']
  )
  assert.equal(proofList(proof, 'all', '', 'someone', 'name').length, 0)
  assert.deepEqual([rows, people], before)
})

test('returning from review keeps applicable filters and reveals a correction that no longer matches', () => {
  const rows = nameProof([row(1, 'Ari Lee', 'Ari Li'), row(2, 'Kai Wu')])
  const view = { order: 'source', filter: 'different', paper: 'P1', query: 'Ari' } as const
  assert.deepEqual(returningView(rows, '1', view), view)
  assert.deepEqual(returningView(rows, '2', view), { order: 'source', filter: 'all', paper: '', query: '' })
  assert.deepEqual(returningView(nameProof([row(1, 'Ari Li', 'Ari Li')]), '1', view), {
    order: 'source',
    filter: 'all',
    paper: '',
    query: '',
  })
})
