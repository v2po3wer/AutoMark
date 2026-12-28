import { marks } from '../../analysis/metrics'
import type { ScoreBand } from './cohort'

export const empty = '—'
const rounded = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 })
const fourPlaces = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 4 })

export function meanMark(value: number | null | undefined) {
  return value == null ? empty : Math.abs(value) < 0.00005 ? metric(value) : fourPlaces.format(value)
}
export function metric(value: number | undefined | null) {
  if (value == null) return empty
  if (value === 0) return '0'
  if (Math.abs(value) < 0.00005) return value.toExponential(1)
  if (Math.abs(value) < 0.05) return fourPlaces.format(value)
  return rounded.format(value)
}
export function rate(n: number | null | undefined) {
  return n == null ? empty : metric(n) + '%'
}
export function fraction(n: number, d: number) {
  if (n > 0 && n < d && (100 * n) / d >= 99.95) return '<100%'
  return rate(d ? (100 * n) / d : null)
}
export function pp(n: number | null | undefined) {
  if (n == null) return empty
  return (n > 0 ? '+' : '') + metric(n) + ' pp'
}
export function correlation(n: number | null) {
  return n === null ? empty : Number(n.toFixed(2)).toFixed(2)
}
export function bandLabel(bin: Pick<ScoreBand, 'low' | 'high' | 'exclusive'>) {
  if (bin.low === bin.high) return marks(bin.low)
  return marks(bin.low) + (bin.exclusive ? ' to <' : ' to ') + marks(bin.high)
}
