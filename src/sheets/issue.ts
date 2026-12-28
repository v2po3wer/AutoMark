import type { Paper, Preset, Project } from '../core/types'
import type { Workspace } from '../ui/common'
import { paperTag } from '../scan/routing'

/** Mark layouts only after saving live sheets. Proofs and diagnostic scans never lock a project. */
export function recordIssue(desk: Pick<Workspace, 'current' | 'update'>, papers: readonly Paper[]) {
  const project = desk.current()
  const issuedSheets = { ...project.issuedSheets }
  const layouts = new Map(project.preset.papers.map((p) => [p.id, paperTag(p)]))
  const changed = new Map<string, Paper>()
  for (const paper of new Set(papers)) {
    const tag = paperTag(paper)
    if (layouts.get(paper.id) !== tag)
      throw new Error(
        'This paper changed while the PDF was being prepared. Discard that file and save the current sheets again.'
      )
    if (issuedSheets[paper.id] === tag) continue
    if (Object.hasOwn(issuedSheets, paper.id))
      throw new Error('The printed layout is protected. Discard that file and check the saved paper.')
    changed.set(paper.id, paper)
    issuedSheets[paper.id] = tag
  }
  if (changed.size)
    desk.update(
      { issuedSheets },
      'Locked printed layouts for ' +
        [...changed.values()]
          .map((p) => p.code)
          .join(', ')
          .slice(0, 1800) +
        '.',
      false
    )
}

/** A reprint with an edited key is safe. A different crop or circle location is not. */
export function sheetConflict(project: Project, next: Preset) {
  if (project.preset.papers === next.papers) return ''
  const laidOut = new Map(next.papers.map((p) => [p.id, p]))
  const scans = new Set(project.scripts.map((s) => s.paperId))
  for (const old of project.preset.papers) {
    const nextPaper = laidOut.get(old.id)
    const scanned = scans.has(old.id)
    const issued = Object.hasOwn(project.issuedSheets ?? {}, old.id)
    if (!issued && !scanned) continue
    if (nextPaper && paperTag(nextPaper) === (project.issuedSheets?.[old.id] ?? paperTag(old))) continue
    return scanned
      ? old.code + ' has scans. Create a new paper to change its printed layout.'
      : old.code +
          ' already has printed sheets. Withdraw those copies in Sheet designer before changing the layout.'
  }
  return ''
}
