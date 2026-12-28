import test from 'node:test'
import assert from 'node:assert/strict'
import { capitaliseSuggestion, nameOptions } from '../src/handwriting/capitalise'

test('smart capitalisation covers first, middle and last words in block capitals or lowercase', () => {
  for (const [raw, expected] of [
    ['nell Calder', 'Nell Calder'],
    ['LI MEI CHEN', 'Li Mei Chen'],
    ['sam chris alex taylor', 'Sam Chris Alex Taylor'],
    ['MARCUS JOSEPH ellis WOOD', 'Marcus Joseph Ellis Wood'],
    ['élise JOËLLE MARTÍNEZ', 'Élise Joëlle Martínez'],
    ['ΣΤΑΥΡΟΣ ΝΙΚΟΣ', 'Σταυρος Νικος'],
    ['张 伟', '张 伟'],
  ]) {
    assert.equal(capitaliseSuggestion(raw), expected)
    assert.equal(capitaliseSuggestion(expected), expected)
  }
})

test('hyphens, apostrophes, accented letters and initials retain their punctuation', () => {
  assert.equal(capitaliseSuggestion("anne-marie o'neill"), "Anne-Marie O'Neill")
  assert.equal(capitaliseSuggestion('LOÏC D’ANGELO-SMITH'), 'Loïc D’Angelo-Smith')
  assert.equal(capitaliseSuggestion('j.r.r. tolkien'), 'J.R.R. Tolkien')
  assert.equal(capitaliseSuggestion('A J d’arcy'), 'A J D’Arcy')
  assert.equal(capitaliseSuggestion('AJ Smith III'), 'AJ Smith III')
  assert.equal(capitaliseSuggestion('İPEK İNAN'), 'İpek İnan')
})

test('retain mixed case, lowercase particles and spellings which would gain letters', () => {
  assert.equal(capitaliseSuggestion('alex McKenzie'), 'Alex McKenzie')
  assert.equal(capitaliseSuggestion('Álvaro de la Cruz'), 'Álvaro de la Cruz')
  assert.equal(capitaliseSuggestion('maria van derMeer'), 'Maria van derMeer')
  assert.equal(capitaliseSuggestion('eE deVries LeBlanc'), 'eE deVries LeBlanc')
  assert.equal(capitaliseSuggestion('John Van Allen'), 'John Van Allen')
  assert.equal(capitaliseSuggestion('ßam Schön'), 'ßam Schön')
})

test('switching smart capitalisation off shows the original reader spellings without a new pass', () => {
  const readings = ['sam taylor', 'SAM TAYLOR']
  assert.deepEqual(nameOptions(readings, true), ['Sam Taylor'])
  assert.deepEqual(nameOptions(readings, false), ['sam taylor', 'SAM TAYLOR'])
  assert.deepEqual(readings, ['sam taylor', 'SAM TAYLOR'])
})

test('keep a valid first result and add only distinct, usable readings in order', () => {
  assert.deepEqual(nameOptions(['anna smith'], true), ['Anna Smith'])
  assert.deepEqual(nameOptions(['anna smith', 'anna smith', 'anne smith'], true), [
    'Anna Smith',
    'Anne Smith',
  ])
  assert.deepEqual(nameOptions(['José López', 'Jose\u0301    Lo\u0301pez'], false), ['José López'])
  assert.deepEqual(nameOptions(['', 'BAD 5', 'jane smith'], true), ['Jane Smith'])
  assert.deepEqual(nameOptions(['jen smith', ''], true), ['Jen Smith'])
  assert.deepEqual(nameOptions(['', 'oneword', '?? ?'], true), [])
})
