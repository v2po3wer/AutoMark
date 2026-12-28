import { zipSync, strToU8 } from 'fflate'
import type { Project, Result } from '../core/types'
import { csv, resultsCSV } from '../core/io'
import { describeRule, maxScore, scoringSummary, tieLabel, total } from '../core/scoring'
import { reconcile } from '../workspace/counts'
import { itemTable, summary } from './metrics'

type Cell = number | string
const round = (x: number) => Number(x.toFixed(4))

/** Reuse the same results and item calculations as the charts. Always work
 * with the whole cohort. A filtered ranking can be saved separately.
 */
export function staffTables(project: Project, results: Result[], includePupils: boolean) {
  const files: Record<string, Uint8Array> = {}
  const preset = project.preset
  const status = project.confirmed ? 'Confirmed' : 'Provisional'
  const papers: Cell[][] = [
    [
      'Paper',
      'Year',
      'Status',
      'Scored',
      'Awaiting review',
      'Excluded',
      'Available marks',
      'Lowest',
      'Lower quartile',
      'Median',
      'Mean',
      'Upper quartile',
      'Highest',
      'Population SD',
      'Certificates',
      'Pupils invited',
      'Paper total rules',
      'Tie handling',
      'Tiebreaks in order',
    ],
  ]
  const boundaries: Cell[][] = [
    [
      'Paper',
      'Type',
      'Priority',
      'Name',
      'Rule',
      'Recipients',
      'Lowest score',
      'Highest score',
      'First rank',
      'Last rank',
    ],
  ]
  const questions: Cell[][] = []
  const adjustments: Cell[][] = [
    [
      'Paper',
      'Code',
      'Name',
      'Source',
      'Page',
      'Question total',
      'Adjustments',
      'Final score',
      'Rank',
      'Tiebreak comparison',
    ],
  ]
  for (const paper of preset.papers) {
    const cohort = results.filter((r) => r.paper.id === paper.id)
    const scripts = project.scripts.filter((s) => s.paperId === paper.id)
    const m = summary(cohort.map((r) => r.score))
    const rules =
      preset.ties === 'share'
        ? []
        : (preset.tieBreaks ?? []).filter((rule) => !rule.paperId || rule.paperId === paper.id)
    const tiePolicy = !rules.length
      ? 'Shared ranks'
      : preset.ties === 'first'
        ? 'First place only'
        : 'All ties'
    papers.push([
      paper.code,
      paper.year,
      status,
      m.count,
      scripts.filter((s) => s.status === 'pending').length,
      scripts.filter((s) => s.status === 'excluded').length,
      maxScore(paper),
      ...[m.min, m.lower, m.median, m.mean, m.upper, m.max, m.deviation].map((n) =>
        m.count ? round(n) : ''
      ),
      cohort.filter((r) => r.certificate).length,
      cohort.filter((r) => r.invites.length).length,
      scoringSummary(paper) || 'Sum of marks',
      tiePolicy,
      rules
        .map((t) => {
          if (t.kind !== 'order') return tieLabel(t)
          // A project-wide priority can include a cancelled item or a longer paper.
          const active = (t.order ?? []).filter(
            (n) => n <= paper.questions.length && !paper.questions[n - 1].voided
          )
          return tieLabel(t) + ' ' + (active.map((n) => 'Q' + n).join(', ') || '(none on paper)')
        })
        .join(' / '),
    ])
    for (const kind of ['awards', 'rounds'] as const) {
      for (const [index, rule] of preset[kind].entries()) {
        if (rule.paperIds.length && !rule.paperIds.includes(paper.id)) continue
        const matched = cohort.filter((row) =>
          kind === 'awards' ? row.certificate?.id === rule.id : row.invites.some((t) => t.id === rule.id)
        )
        const scores = matched.map((r) => r.score),
          ranks = matched.map((r) => r.rank)
        boundaries.push([
          paper.code,
          kind === 'awards' ? 'Certificate' : 'Follow-on round',
          kind === 'awards' ? index + 1 : '',
          rule.label,
          describeRule(rule),
          matched.length,
          ...(matched.length
            ? [Math.min(...scores), Math.max(...scores), Math.min(...ranks), Math.max(...ranks)]
            : ['', '', '', '']),
        ])
      }
    }
    const [header, ...table] = itemTable(paper, cohort)
    if (!questions.length) questions.push(header)
    else if (header.length > questions[0].length) questions[0] = header
    for (const row of table) questions.push(row)
    if (includePupils)
      for (const r of cohort) {
        const adjusted = r.adjustments?.map((a) => a.label + ' (' + a.points + ')').join(' / ') || ''
        adjustments.push([
          paper.code,
          r.script.studentCode,
          r.student,
          r.script.source,
          r.script.page,
          total(r.marks),
          adjusted,
          r.score,
          r.rank,
          r.tieNotes?.join(' / ') || '',
        ])
      }
  }
  const width = questions[0]?.length ?? 0
  for (const row of questions) while (row.length < width) row.push('')
  files['01 Papers.csv'] = csv(papers)
  files['02 Cutoffs.csv'] = csv(boundaries)
  files['03 Questions.csv'] = csv(questions)
  if (includePupils) {
    files['04 Results.csv'] = resultsCSV(results, false)
    files['05 Score checks.csv'] = csv(adjustments)
  }
  files['Read me.txt'] = strToU8(
    [
      project.name + ' · ' + status + ' results',
      'Private staff export. The questions file includes the working answer keys.',
      '',
      'All papers are included, independent of filters. Ranks are calculated within a paper.',
      'Cutoff scores are the lowest actual scores among qualifying pupils. They can coincide across awards after a tiebreak.',
      'Question counts describe original response outcomes after review, including any subsequently cancelled questions.',
      'Marks are per question before final adjustments. Selection counts overlap on multiple-answer questions.',
      'For written questions, Correct counts full marks. Wrong includes zero and partial marks. Blank means no response.',
      'Integer keys and responses are whole numbers. Selection columns only apply to multiple-choice items.',
      'Score checks list adjustments that changed the total. The papers table lists all active total rules.',
      '',
      'Scored scripts     ' + results.length,
      'Pending review     ' + project.scripts.filter((s) => s.status === 'pending').length,
      'Excluded scripts   ' + project.scripts.filter((s) => s.status === 'excluded').length,
      'Unassigned pages   ' + reconcile(project).unknown,
      'Import warnings    ' + (project.importWarnings?.length || 0),
      '',
      includePupils
        ? 'The individual results include pupil names and custom fields. School email columns are omitted.'
        : 'Individual pupil tables were omitted.',
    ].join('\r\n')
  )
  return zipSync(files, { level: 4 })
}
