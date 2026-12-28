import type { Project } from '../core/types'

/** Never persist a name, roster number or row position. The order of the
 * register may change. Only saved scripts have a durable opaque key. */
const hintKey = (id: string) => 'automark.marking.resume.2.' + id

export function rememberMarking(project: Project, id: string, question: number) {
  try {
    if (!id.includes(':')) localStorage.setItem(hintKey(project.id), JSON.stringify({ script: id, question }))
  } catch {
    // Opening the project does not depend on local storage being available.
  }
}

export function readMarkingResume(project: Project): { id: string; question: number } | undefined {
  try {
    const hint = JSON.parse(localStorage.getItem(hintKey(project.id)) || 'null')
    if (!hint || !Number.isInteger(hint.question) || hint.question < 0 || hint.question > 99) return
    if (typeof hint.script === 'string' && project.scripts.some((s) => s.id === hint.script && s.manual)) {
      return { id: hint.script, question: hint.question }
    }
  } catch {
    // Stale positioning hints can be safely ignored.
  }
}
