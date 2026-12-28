import type { Project } from '../core/types'

export type ReviewPosition = { id: string; focus?: string; grid?: boolean }
const storageKey = (projectId: string) => 'automark.review.v2.' + projectId

// Position is a local preference only. Never keep a pupil name, the search
// text, answers, notes, or an uncommitted draft in the resume pointer.
export function rememberReview(projectId: string, position: ReviewPosition) {
  try {
    const { id, focus, grid } = position
    localStorage.setItem(storageKey(projectId), JSON.stringify({ id, focus, grid }))
  } catch {
    /* A locked-down profile may have no local storage. */
  }
}
export function readResume(project: Project): ReviewPosition | undefined {
  try {
    const saved = localStorage.getItem(storageKey(project.id))
    if (!saved || saved.length > 512) return
    const raw: unknown = JSON.parse(saved)
    if (!raw || typeof raw !== 'object' || !('id' in raw) || typeof raw.id !== 'string') return
    const s = project.scripts.find((s) => s.id === raw.id)
    if (!s) return
    const paper = project.preset.papers.find((p) => p.id === s.paperId)
    const proposed = 'focus' in raw && typeof raw.focus === 'string' ? raw.focus : ''
    const question = /^q:(?:0|[1-9]\d?)$/.test(proposed) && !!paper?.questions[Number(proposed.slice(2))]
    const focus = question || paper?.fields.some((f) => f.id === proposed) ? proposed : undefined
    const grid = question && 'grid' in raw && raw.grid === true && !s.manual && s.status !== 'excluded'
    return { id: s.id, focus, grid }
  } catch {
    return
  }
}
