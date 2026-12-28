import { nextStep } from '../ui/nextStep'
import type { Project } from '../core/types'
import { readMarkingResume } from '../marking/resume'
import { readResume } from '../review/resume'
import { pages, titles, type Nav, type Page } from '../ui/common'

export type Suggestion = Nav & { label: string; detail: string }

const positionKey = (projectId: string) => 'automark.position.2.' + projectId
function remembered(page: Page) {
  return !['overview', 'settings', 'recovery'].includes(page)
}
export function rememberPage(projectId: string, page: Page) {
  if (!remembered(page)) return
  // Store only the page key. Review and Mark entry own their position hints.
  try {
    localStorage.setItem(positionKey(projectId), page)
  } catch {
    /* Optional convenience. */
  }
}
export function lastPage(projectId: string) {
  try {
    const raw = localStorage.getItem(positionKey(projectId))
    return pages.find((page) => page === raw && remembered(page))
  } catch {
    return undefined
  }
}

export function continuation(p: Project, page = lastPage(p.id)): Suggestion | undefined {
  if (!page || !remembered(page)) return
  if (page === 'review') {
    const saved = readResume(p)
    if (saved) {
      const question = saved.focus?.startsWith('q:') ? Number(saved.focus.slice(2)) + 1 : null
      return {
        page,
        id: saved.id,
        tab: 'resume',
        label: 'Resume review',
        detail: [saved.grid ? 'Question grid' : 'Last script', question ? 'Q' + question : '']
          .filter(Boolean)
          .join(' · '),
      }
    }
    if (!p.scripts.length) return
  }
  if (page === 'marking') {
    const saved = readMarkingResume(p)
    if (saved)
      return {
        page,
        id: saved.id,
        tab: 'resume',
        label: 'Resume mark entry',
        detail: 'Last entry · Q' + (saved.question + 1),
      }
  }
  return { page, label: 'Continue where you left off', detail: titles[page] }
}

export function nextAction(p: Project, pending: number, scored: number): Suggestion {
  const { page, id, tab, label, title } = nextStep(p, pending, scored)
  return { page, id, tab, label, detail: title }
}
