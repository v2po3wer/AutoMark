import type { Preset } from '../core/types'
import { createProject } from '../data/presets'
import { checkPreset } from '../core/archive'

export interface Rollover {
  season: string
  refreshCodes: boolean
}

/** Clone only the allowlisted preset. Participant histories, marks, distribution,
 * invitations sent and external backup preferences always stay with the old event. */
export function rollover(original: Preset, name: string, options?: Rollover) {
  const p = checkPreset(original)
  if (options) {
    const season = options.season.trim()
    if (!season || season.length > 32) throw new Error('Enter the new season, up to 32 characters.')
    p.season = season
    // Keep the suffix even when the old paper code is long. Old pages should never
    // align with a later year just because the questions look the same.
    if (options.refreshCodes) {
      const year = season.match(/\d{4}/)?.[0] || 'NEW'
      const stamp = crypto.randomUUID().slice(0, 4).toUpperCase()
      p.papers.forEach((paper, i) => {
        const suffix = '-' + year + stamp + '-' + (i + 1)
        paper.code = paper.code.slice(0, 18 - suffix.length) + suffix
      })
    }
    p.designs.certificate.date = ''
    for (const event of [p.designs.invitation.event, ...p.designs.invitation.overrides.map((v) => v.event)]) {
      event.date = ''
      event.time = ''
      event.replyBy = ''
    }
  }
  const fresh = createProject(checkPreset(p), name)
  if (options)
    fresh.log.push({
      at: fresh.created,
      message: 'Started a new season. Review keys, award boundaries and document dates before printing.',
    })
  return fresh
}
