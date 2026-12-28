import { createProject, customPreset } from './presets'

export const edition = {
  brand: 'AutoMark Community',
  title: 'Community edition',
  heading: 'Set up your papers',
  kicker: 'NEW COMPETITION',
  description: 'Mix multiple choice, integers and written marks.',
  action: 'New competition',
  sample: 'Demo',
  sampleTitle: 'Explore a science quiz',
  sampleDescription: 'Check four fictional scripts, proofread their names and prepare results.',
  sampleAction: 'Open demo',
  blank: 'Quick start',
  showCustom: false,
}
export async function startDefault() {
  return createProject(customPreset())
}
export async function startSample() {
  return (await import('./demo')).demoProject()
}
