import { marks, number } from '../analysis/metrics'
import { percent } from './statistics'

export const empty = '—'
export function decimal(x: number) {
  return x !== 0 && Math.abs(x) < 0.05 ? marks(x) : number(x)
}
export const rate = (value: number | null) => (value === null ? empty : decimal(value) + '%')
export const part = (n: number, d: number) => rate(percent(n, d))
export const sign = (value: number) => (value > 0 ? '+' + decimal(value) : decimal(value))
export const difference = (value: number | null) => (value === null ? empty : sign(value) + ' pp')
export const strength = (value: number | null) =>
  value === null ? empty : (Math.abs(value) < 0.005 ? 0 : value).toFixed(2)
export const statusLabel = (confirmed: boolean) => (confirmed ? 'Confirmed' : 'Provisional')
