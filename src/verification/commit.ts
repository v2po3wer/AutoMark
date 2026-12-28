import type { Project } from '../core/types'
import type { Workspace } from '../ui/common'
import { verificationAdvice } from './advice'
import type { VerificationState } from './model'

/** Re-evaluate against the latest script set. The import queue may have
 * finished a batch while a confirmation dialog was open. */
export function commit(
  desk: Workspace,
  make: (p: Project, at: string) => VerificationState,
  message: string | ((v: VerificationState) => string)
) {
  try {
    const p = desk.current()
    if (p.id !== desk.project.id) throw new Error('The current project has changed.')
    const verification = make(p, new Date().toISOString())
    const block = p.confirmed && verificationAdvice({ ...p, verification }).block
    desk.update({ verification }, typeof message === 'string' ? message : message(verification), !!block)
    if (block) desk.notify('Results reopened. ' + block, 'info')
    return true
  } catch (error) {
    desk.notify(error instanceof Error ? error.message : 'Could not save this check.', 'error')
    return false
  }
}
