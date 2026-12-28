import type { Page } from './common'
import type { Project } from '../core/types'
import { verificationAdvice } from '../verification/advice'
import { nameQueue } from '../names/entry'
import { unresolved } from '../rounds/model'

export interface Step {
  title: string
  info: string
  label: string
  page: Page
  id?: string
  tab?: string
}

export function uniformKey(p: Project) {
  return p.preset.papers.some((paper) => {
    const keys = paper.questions.filter((q) => !q.voided && q.mode !== 'written')
    return keys.length > 3 && keys.every((q) => q.correct === keys[0].correct)
  })
}

export function nextStep(p: Project, pending: number, scored: number, uniform = uniformKey(p)): Step {
  if (p.importWarnings?.length)
    return {
      title: 'Check incomplete scans',
      info: 'Review the files in the inbox and check that all intended pages have been read.',
      label: 'Check files',
      page: 'scan',
    }
  if (pending) {
    const handwriting = nameQueue(p).length
    const manual = p.scripts.find((s) => s.manual && s.status === 'pending')
    if (manual && !p.scripts.some((s) => !s.manual && s.status === 'pending'))
      return {
        title: pending === 1 ? 'One entry needs attention' : pending + ' entries need attention',
        info: 'Complete outstanding responses and check pupil details. Enter a zero for an awarded zero.',
        label: 'Continue mark entry',
        page: 'marking',
        id: manual.id,
      }
    return {
      title: pending + (pending === 1 ? ' script needs review' : ' scripts need review'),
      info: handwriting
        ? (handwriting === 1 ? 'One name needs' : handwriting + ' names need') +
          ' checking. Start with the names or review the flagged responses.'
        : 'Check flagged details and responses. Results update as you approve each script.',
      label: 'Continue review',
      page: 'review',
    }
  }
  if (
    !scored &&
    p.preset.papers.every((paper) => paper.questions.every((q) => q.mode === 'written' || q.voided))
  )
    return {
      title: 'Ready to enter marks',
      info: 'Mark each response by hand, then enter the awarded marks or import your marksheet. Set attendance separately.',
      label: 'Open mark entry',
      page: 'marking',
    }
  if (!scored)
    return uniform
      ? {
          title: 'Check the answer key',
          info: 'At least one paper has the same answer throughout. Check the answers and scoring rules before printing.',
          label: 'Check papers',
          page: 'papers',
        }
      : {
          title: Object.keys(p.issuedSheets ?? {}).length ? 'Ready for responses' : 'Prepare the sitting',
          info: 'Check paper layouts and print at actual size. You can also record answers and written marks directly without scans.',
          label: 'Sheet designer',
          page: 'sheets',
        }
  const advice = verificationAdvice(p)
  if (advice.block)
    return {
      title: 'Check before confirming',
      info: advice.block,
      label: 'Open verification',
      page: 'verification',
      tab: advice.tab,
    }
  if (p.confirmed) {
    const active = p.progression?.rounds.find((r) => !r.confirmedAt)
    if (active) {
      const left = active.entries.filter(unresolved).length
      return {
        title: active.title + (left ? ' · Marking in progress' : ' · Check the marks'),
        info: left
          ? left +
            (left === 1 ? ' entrant still needs' : ' entrants still need') +
            ' marks or an attendance decision.'
          : 'Check the marks and attendance, then confirm the round to finalise its results.',
        label: left ? 'Continue marking' : 'Check marks',
        page: 'rounds',
        id: active.id,
        tab: 'marks',
      }
    }
    if (p.roundLink)
      return {
        title: 'Scan results confirmed',
        info: 'Reopen ' + p.roundLink.parentName + ' to transfer these results from the linked project.',
        label: 'Review link',
        page: 'rounds',
      }
    return {
      title: 'Results confirmed',
      info: 'Prepare reports, certificates and invitations, or review the performance of the cohort.',
      label: 'Prepare documents',
      page: 'delivery',
    }
  }
  if (advice.warn)
    return {
      title: 'Check attendance and marking',
      info: advice.warn,
      label: 'Open verification',
      page: 'verification',
      tab: advice.tab,
    }
  return {
    title: 'Ready to check the results',
    info: 'Check the attendance list, explore scores and review award boundaries before confirming.',
    label: 'View results',
    page: 'results',
  }
}
