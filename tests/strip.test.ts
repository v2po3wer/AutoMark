import { fieldViews, nameRegion } from '../src/handwriting/field'
import { PAGE } from '../src/scan/layout'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frameStrip, readStrip } from '../src/handwriting/strip'

function sample(slope: number, separated = false) {
  const width = 300,
    height = 60
  const data = new Uint8ClampedArray(width * height * 4).fill(218)
  for (let i = 3; i < data.length; i += 4) data[i] = 255
  for (let x = 26; x < 220; x++) {
    if (separated ? x % 12 >= 5 : x > 95 && x < 110) continue
    for (let y = 0; y < 18; y++) {
      if (y > 3 && y < 15 && x % 15 > 2) continue
      const start = ((y + 12 + Math.round(slope * x)) * width + x) * 4
      data.fill(115, start, start + 3)
    }
  }
  return { width, height, data }
}

test('Both local views improve contrast while keeping every pixel of the original scan', () => {
  const image = sample(0)
  const original = image.data.slice()
  const strip = readStrip(image)!
  assert.ok(strip)
  assert.equal(strip.slope, 0)
  assert.equal(strip.gaps.length, 1)
  const first = frameStrip(strip, false)
  const second = frameStrip(strip, true)
  assert.ok(first.height > second.height)
  for (const frame of [first, second]) {
    assert.ok(frame.width > strip.w && frame.height > strip.h)
    assert.equal(frame.pixels.length, 4 * frame.width * frame.height)
    assert.ok(frame.pixels.includes(0))
    assert.ok(frame.pixels.includes(255))
    assert.equal(frame.pixels.filter((x) => x === 0).length, 3 * strip.tones.filter((x) => x === 0).length)
  }
  assert.deepEqual(image.data, original)
})

test('A tilted baseline is straightened in the second view without cutting any ink', () => {
  const strip = readStrip(sample(0.06))!
  assert.ok(Math.abs(strip.slope - 0.06) < 0.012)
  const second = frameStrip(strip, true)
  assert.equal(second.pixels.filter((x) => x === 0).length, 3 * strip.tones.filter((x) => x === 0).length)
})

test('An empty name strip yields no model input and spaced letters do not become extra words', () => {
  const image = sample(0, true)
  assert.deepEqual(readStrip(image)?.gaps, [])
  image.data.fill(233)
  assert.equal(readStrip(image), undefined)
})
test('the name field keeps the original Classic crop and a few additional rows for low letters', () => {
  const box = { x: 44, y: 130, w: 500, h: 27, labelWidth: 51 }
  for (const width of [800, 1240, 1680, 2480]) {
    const height = Math.round((width * PAGE.height) / PAGE.width)
    const region = nameRegion(box, width, height)
    const y = height / PAGE.height
    const bottom = box.y + box.h / 2 + 11
    assert.equal(region.classicHeight + region.top, Math.floor((bottom - 1.6) * y))
    assert.ok(region.classicHeight < region.height)
    assert.ok(region.height + region.top <= bottom * y)
  }
  const image = sample(0)
  const views = fieldViews(image, 27)!
  assert.ok(views.specialist.h > views.classic.h)
  assert.deepEqual(
    views.classic,
    readStrip({ ...image, height: 27, data: image.data.slice(0, image.width * 27 * 4) })
  )
  assert.deepEqual(fieldViews(image)!.specialist, readStrip(image))
  assert.throws(() => fieldViews(image, 200), /Invalid/)
})

test('extra rows cannot turn writing rules or blank pages into handwriting', () => {
  const image = sample(0)
  // A short, broken rule in the extra rows changes the ink width sharply.
  for (let y = 31; y < 34; y++)
    for (let x = 0; x < image.width; x++)
      if (x % 10 < 5) {
        const pos = (y * image.width + x) * 4
        image.data.fill(85, pos, pos + 3)
      }
  const views = fieldViews(image, 30)!
  assert.ok(readStrip(image)!.w > views.classic.w * 1.25)
  assert.equal(views.specialist, views.classic)
  image.data.fill(218, 0, 30 * image.width * 4)
  assert.equal(fieldViews(image, 30), undefined)
})
