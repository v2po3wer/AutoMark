import type { Preset, Project } from '../core/types'
import { compareScenario } from './calculations'
import { scenarioState } from './rules'

type ApplyIO = {
  current: () => Project
  flush: () => Promise<void>
  checkpoint: (project: Project, label: string) => Promise<void>
  check: (preset: Preset) => Preset
  update: (patch: Partial<Project>, message: string, invalidate: boolean) => void
}

// An approval always refers to the precise project and saved scenario seen
// in the confirmation dialog. Even a background import invalidates this review.
export function prepareApply(project: Project, id: string) {
  const scenario = project.scenarios?.find((s) => s.id === id)
  if (!scenario) throw new Error('Save this scenario before applying it.')
  if (scenarioState(project.preset, scenario.edits) !== 'pending')
    throw new Error('Review this scenario against the current rules first.')
  const comparison = compareScenario(project, scenario.edits)
  return { project, scenario, comparison }
}
export type ReviewPlan = ReturnType<typeof prepareApply>

export async function applyReviewed(plan: ReviewPlan, io: ApplyIO) {
  const { project, scenario, comparison } = plan
  function verify() {
    if (io.current() !== project || !project.scenarios?.includes(scenario))
      throw new Error('The project changed while reviewing. Check the updated preview and try again.')
  }
  verify()
  await io.flush()
  verify()
  // Whole-preset checks also cover the layout, award and tiebreak contracts.
  io.check(comparison.preset)
  await io.checkpoint(project, 'Before applying “' + scenario.name + '”')
  verify()
  io.update(
    { preset: comparison.preset },
    'Applied scenario “' + scenario.name + '”. ' + comparison.changed + ' scored scripts affected.',
    true
  )
  if (io.current() === project || scenarioState(io.current().preset, scenario.edits) !== 'inEffect')
    throw new Error('The rules could not be applied. Check your project and try again.')
  try {
    await io.flush()
  } catch (error) {
    throw new Error(
      'The rules changed in this session, but the local save failed. Export a project copy before closing. The recovery point holds the previous results.' +
        (error instanceof Error ? ' ' + error.message : '')
    )
  }
}
