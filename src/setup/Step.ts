import type { Paper } from '../core/types'
import type { Draft, Step } from './draft'

export type StepProps = {
  draft: Draft
  paper: Paper
  change: (next: Draft) => void
  jump: (step: Step, paperId?: string) => void
}
