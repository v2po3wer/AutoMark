import type { Project } from '../core/types'
import { attendanceSignals } from './attendance'
import { sampleProgress } from './sample'
import { countText } from './model'

export type Advice = { block: string; warn: string; tab: 'attendance' | 'sample' | 'checklist' }

export function verificationAdvice(project: Project): Advice {
  const sample = sampleProgress(project)
  if (sample?.open.length)
    return {
      block:
        sample.open.length === 1
          ? 'Resolve the second-marking discrepancy before confirming.'
          : 'Resolve the ' + sample.open.length + ' second-marking discrepancies before confirming.',
      warn: '',
      tab: 'sample',
    }
  const report = attendanceSignals(project)
  if (report.conflicts)
    return {
      block: 'Check conflicting attendance records before confirming (' + report.conflicts + ').',
      warn: '',
      tab: 'attendance',
    }
  const messages: string[] = []
  if (report.missing) messages.push(report.missing + ' without a linked script')
  if (report.stale) messages.push(countText(report.stale, 'changed register record'))
  if (report.unmatched) messages.push(report.unmatched + ' without a register match')
  if (messages.length)
    return { block: '', warn: 'Check attendance · ' + messages.join(' · ') + '.', tab: 'attendance' }
  if (sample && (sample.waiting.length || sample.retired || sample.changed))
    return {
      block: '',
      warn: sample.waiting.length
        ? 'The optional second-marking sample is unfinished.'
        : 'The scanned cohort has changed since sampling.',
      tab: 'sample',
    }
  return { block: '', warn: '', tab: 'checklist' }
}
