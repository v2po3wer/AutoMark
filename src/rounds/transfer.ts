import type { Paper, Project, Question } from '../core/types'
import { createProject, customPreset, nameField } from '../data/presets'
import { countedDuplicate } from '../core/integrity'
import { standardScoring, studentName } from '../core/scoring'
import { layout } from '../scan/layout'
import { diffEntries } from './actions'
import { type Round, type Response, type RoundEntry, type RoundLink, roundLinkSchema } from './model'

function issuedEntries(r: Round) {
  return r.entries.filter((e) => e.status !== 'withdrawn' && e.status !== 'absent')
}
function scanPaper(r: Round, code: string): Paper {
  const mixed = r.questions.some((q) => q.mode === 'integer' || q.mode === 'written')
  return {
    id: r.id,
    title: r.title,
    year: '',
    code,
    fields: [nameField()],
    options: r.options,
    questions: r.questions.map((q) => ({ ...q })),
    instructions: mixed
      ? 'Complete each question in its indicated format. Leave staff marking areas empty.'
      : 'Fill the chosen circles completely. Erase corrections fully.',
  }
}
export function scanProblem(round: Round) {
  if (!issuedEntries(round).length) return 'No candidates are available to sit this round.'
  if (issuedEntries(round).some((e) => e.name.length > 120))
    return 'Check candidate names in the opening round. A printed name is limited to 120 characters.'
  try {
    layout(scanPaper(round, 'F00000000000000'))
  } catch (error) {
    return (
      (error instanceof Error ? error.message : 'The sheet cannot be printed.') +
      ' Use the marksheet or CSV for this round.'
    )
  }
}

/** Independent project and routing code per issue. Reopening the original
 * project is the right way to mark previously printed sheets. */
export function makeChild(owner: Project, r: Round): Project {
  if (r.confirmedAt) throw new Error('Reopen the round before issuing new sheets.')
  const problem = scanProblem(r)
  if (problem) throw new Error(problem)
  const entries = issuedEntries(r)
  const paper = scanPaper(r, 'F' + crypto.randomUUID().replaceAll('-', '').slice(-14))
  const preset = {
    ...customPreset(),
    name: r.title,
    season: owner.preset.season,
    organisation: owner.preset.organisation,
    logo: owner.preset.logo,
    papers: [paper],
  }
  const child = createProject(
    preset,
    (r.title.slice(0, 72) + ' · ' + paper.code + ' · ' + owner.name).slice(0, 120).trim()
  )
  const link: RoundLink = {
    roundId: r.id,
    parentName: owner.name,
    paperCode: paper.code,
    participants: entries.map(({ code, scriptId }) => ({ code, scriptId })),
  }
  return {
    ...child,
    roundLink: link,
    sample: owner.sample,
    expectedScripts: { [paper.id]: entries.length },
    roster: entries.map((e) => ({
      code: e.code,
      name: e.name,
      email: '',
      paperId: paper.id,
      fields: { name: e.name },
    })),
    log: [
      ...child.log,
      {
        at: child.created,
        message:
          'Follow-on to “' +
          owner.name +
          '”. Confirm these results, then import them from Follow-on rounds in the opening project.',
      },
    ],
  }
}

function sameQuestion(a: Question, b: Question) {
  return (
    a.mode === b.mode &&
    a.correct === b.correct &&
    a.right === b.right &&
    a.blank === b.blank &&
    a.wrong === b.wrong &&
    a.voided === b.voided &&
    a.partial === b.partial &&
    (a.integerDigits ?? 3) === (b.integerDigits ?? 3) &&
    !!a.integerGrid === !!b.integerGrid &&
    !!a.integerSigned === !!b.integerSigned
  )
}
const canonical = (s: string) => s.trim().replace(/\s+/g, ' ').normalize('NFC').toLocaleLowerCase('en-GB')

export function importChild(round: Round, child: Project) {
  if (round.confirmedAt) throw new Error('Reopen this round before importing marks.')
  const linked = roundLinkSchema.safeParse(child.roundLink)
  const paper = child.preset.papers[0]
  if (
    !linked.success ||
    linked.data.roundId !== round.id ||
    child.preset.papers.length !== 1 ||
    paper.id !== round.id ||
    paper.code !== linked.data.paperCode
  )
    throw new Error('Select a scanning project created for this round.')
  if (!child.confirmed || child.importWarnings?.length || child.scripts.some((s) => s.status === 'pending'))
    throw new Error('Finish review and confirm results in the scanning project first.')
  const scoring = paper.scoring ?? standardScoring
  if (
    paper.questions.length !== round.questions.length ||
    paper.options !== round.options ||
    paper.questions.some((q, i) => !sameQuestion(q, round.questions[i])) ||
    (Object.keys(standardScoring) as (keyof typeof standardScoring)[]).some(
      (key) => scoring[key] !== standardScoring[key]
    )
  )
    throw new Error(
      'The answer key, paper or scoring settings differ. Resolve the differences before importing.'
    )
  if (countedDuplicate(child.scripts)) throw new Error('Resolve duplicate scans in the source project first.')
  const byCode = new Map<string, RoundEntry>(round.entries.map((e) => [e.code, e]))
  const link = new Map(linked.data.participants.map((p) => [p.code, p.scriptId]))
  const roster = new Map(child.roster.map((p) => [p.code, p]))
  if (roster.size !== child.roster.length)
    throw new Error('Two register entries have the same candidate code.')
  const responses = new Map<string, Response>()
  const retired = new Set(child.retiredCodes)
  for (const script of child.scripts) {
    if (script.status === 'excluded') continue
    const code = script.studentCode
    const candidate = byCode.get(code)
    const person = roster.get(code)
    const label = code ? 'Candidate ' + code : 'Page ' + script.page
    if (
      script.paperId !== paper.id ||
      !candidate ||
      !person ||
      person.paperId !== paper.id ||
      link.get(code) !== candidate.scriptId ||
      retired.has(code)
    )
      throw new Error(label + ' does not have a verified link to this round. Check the issued register.')
    if (
      canonical(studentName(paper, script)) !== canonical(candidate.name) ||
      canonical(person.name) !== canonical(candidate.name) ||
      (script.registerName && canonical(script.registerName) !== canonical(candidate.name))
    )
      throw new Error(
        label + ' has a different name. Check the register and the reviewed script before importing.'
      )
    if (candidate.status === 'absent' || candidate.status === 'withdrawn')
      throw new Error(label + ' is marked absent or withdrawn. Check attendance first.')
    if (script.unmarked?.length || script.absent) throw new Error(label + ' has incomplete marks.')
    if (responses.has(candidate.scriptId)) throw new Error(label + ' appears twice in the results.')
    responses.set(candidate.scriptId, {
      status: 'present',
      notes: candidate.notes,
      answers: [...script.answers],
    })
  }
  if (!responses.size) throw new Error('No reviewed scores were found.')
  return {
    received: responses.size,
    omitted: round.entries.length - responses.size,
    changes: diffEntries(round, responses),
  }
}
