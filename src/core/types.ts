/** Shared plain-data contract. Coordinates for scan crops are fractions of the upright page. */
export type Field = {
  id: string
  label: string
  kind: 'text' | 'choice'
  options: string[]
  required: boolean
  role: 'name' | 'email' | 'other'
  /** Print a prompt above blank name lines unless explicitly disabled. */
  blockCapitals?: boolean
  /** Blank sheets use two independent boxes. Omitted on existing one-line presets. */
  splitName?: boolean
}
export type Question = {
  voided?: 'drop' | 'credit'
  partial?: 'subset' | 'balanced'
  mode: 'one' | 'all' | 'integer' | 'written'
  integerDigits?: number
  integerSigned?: boolean
  integerGrid?: boolean
  correct: string
  right: number
  wrong: number
  blank: number
}
export type Scoring = {
  start: number
  floor: number | null
  ceiling: number | null
  best: number | null
  scale: number
  rounding: 'none' | 'nearest' | 'up' | 'down'
  step: number
}
export type Adjustment = { label: string; points: number }
export type Paper = {
  sheet?: import('../sheets/design').SheetDesign
  scoring?: Scoring
  id: string
  code: string
  title: string
  year: string
  options: number
  fields: Field[]
  questions: Question[]
  instructions: string
}
export type Rule = {
  policy?: import('../awards/policy').AwardPolicy
  id: string
  label: string
  by: 'rank' | 'score' | 'percentile'
  min: number
  max: number | null
  color: string
  paperIds: string[]
  details?: string
}
export type TieBreak = {
  kind: 'highest' | 'rarest' | 'last' | 'range' | 'correct' | 'errors' | 'countback' | 'order' | 'rangeMarks'
  from: number
  to: number
  paperId?: string
  order?: number[]
}
export type Preset = {
  name: string
  season: string
  organisation: string
  logo?: string
  papers: Paper[]
  awards: Rule[]
  rounds: Rule[]
  ties: 'share' | 'first' | 'all'
  tieBreaks?: TieBreak[]
  designs: import('../print/design').Designs
}
export type Issue = {
  kind: 'answer' | 'field' | 'registration' | 'paper' | 'duplicate' | 'identity' | 'quality'
  message: string
  question?: number
  fieldId?: string
}
export type Box = { x: number; y: number; w: number; h: number }
export type RosterEntry = {
  code: string
  paperId: string
  name: string
  email: string
  fields: Record<string, string>
}
export type Script = {
  /** Layout actually detected on this scan, including older printed copies. */
  nameLayout?: 'single' | 'split'
  optical?: import('../scan/evidence').OpticalEvidence
  autoName?: 'clear' | 'uncertain'
  review?: import('../review/decisions').ReviewState
  scanMatch?: import('../imports/ledger').ScanMatch
  /** Manual records have no image. An intentional blank is distinct from an unmarked cell. */
  manual?: boolean
  absent?: boolean
  unmarked?: number[]
  id: string
  paperId: string
  source: string
  page: number
  image: string
  answers: string[]
  fields: Record<string, string>
  studentCode: string
  email: string
  issues: Issue[]
  registerName?: string
  status: 'pending' | 'ready' | 'reviewed' | 'excluded'
  rawAnswers?: string[]
  rawFields?: Record<string, string>
  notes?: string
  batchId: string
  ink?: number[][]
  rawImage?: string
  writtenFields?: string[]
  fingerprint?: string
}
export type Result = {
  script: Script
  paper: Paper
  student: string
  marks: number[]
  score: number
  adjustments?: Adjustment[]
  maximum: number
  rank: number
  percentile: number
  size: number
  certificate?: Rule
  invites: Rule[]
  correct: number
  wrong: number
  blank: number
  tieNotes?: string[]
}
export type Project = {
  /** Offline OCR proposals are separate from accepted identities and grades. */
  nameReadings?: import('../handwriting/saved').StoredReadings
  learning?: import('../learning/schema').Learning
  bookletScans?: { id: string; pages: string[] }[]
  imports?: import('../imports/ledger').ImportLedger
  progression?: import('../rounds/model').Progression
  roundLink?: import('../rounds/model').RoundLink
  scenarios?: import('../scenarios/model').Scenario[]
  verification?: import('../verification/model').VerificationState
  communications?: import('../delivery/preferences').Communications
  setup?: import('../setup/plan').SetupPlan
  issuedSheets?: Record<string, number>
  id: string
  name: string
  preset: Preset
  scripts: Script[]
  roster: RosterEntry[]
  houseSettings?: import('../houses/standings').HouseSettings
  addressRule?: import('../address/rule').AddressRule
  created: string
  updated: string
  confirmed: boolean
  log: { at: string; message: string }[]
  retiredCodes?: string[]
  importWarnings?: string[]
  expectedScripts?: Record<string, number>
  sent: Record<string, string>
  sample?: boolean
}
