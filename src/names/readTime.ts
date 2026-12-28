/** Estimate how long the remaining queue will take on this computer.
 * The first job may include loading a model. Ignore that job, very fast
 * cache hits and readings completed before a cancelled batch resumed. */
export class ReadingTime {
  private warmed = false
  private times: number[] = []

  add(milliseconds: number) {
    if (!Number.isFinite(milliseconds) || milliseconds < 10) return
    if (this.warmed) {
      this.times.push(milliseconds)
      if (this.times.length > 12) this.times.shift()
    }
    this.warmed = true
  }

  estimate(remaining: number) {
    if (this.times.length < 4 || remaining < 1) return ''
    const seconds = (this.times.reduce((s, n) => s + n, 0) * remaining) / (1000 * this.times.length)
    if (seconds < 10) return 'Under 10 seconds left'
    if (seconds < 60) return 'About ' + Math.ceil(seconds / 5) * 5 + ' seconds left'
    const minutes = Math.round(seconds / 60)
    return 'About ' + minutes + (minutes === 1 ? ' minute' : ' minutes') + ' left'
  }
}
