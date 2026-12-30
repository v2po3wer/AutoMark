import { fixedRound } from '../data/follow'
import { commandNames, commands, shortcut, usePreferences } from '../settings/preferences'
import { useState, type ReactNode } from 'react'
import {
  ArrowRight,
  BookOpen,
  Milestone,
  ClipboardPenLine,
  ClipboardList,
  ChartNoAxesCombined,
  SlidersHorizontal,
  CalendarCheck2,
  ChartColumn,
  ClipboardCheck,
  FolderLock,
  Keyboard,
  NotebookPen,
  ScanText,
  Send,
} from 'lucide-react'
import { Modal, titles, type Page } from './common'
import './guide.css'

type Topic = {
  title: string
  heading: string
  icon: typeof BookOpen
  pages: Page[]
  steps: [string, ReactNode][]
  note: string
}
const topics: Topic[] = [
  {
    title: 'Set up',
    heading: 'Get ready for competition day',
    icon: NotebookPen,
    pages: ['setup', 'papers', 'sheets', 'register'],
    steps: [
      [
        'Enter the key',
        <>
          Use the Setup assistant for dates, papers and expected counts. Set keys and marks in Papers &amp;
          keys. Use <b>Check key</b> to compare an independent copy before printing.
        </>,
      ],
      [
        'Choose how to identify pupils',
        <>
          For handwriting, keep a text field with the <b>Name</b> role. Use blank sheets for pupils you don’t
          know in advance. A register lets you print personalised copies.
        </>,
      ],
      [
        'Check one printed page',
        <>
          Preview your layout in Sheet designer. Choose <b>Scan inbox → Test scanner</b>. Print at actual size
          and scan both pages. Keep the four corners and both strips visible.
        </>,
      ],
    ],
    note: 'Printing live sheets locks the positions of fields and questions. Withdraw unused copies in Sheet designer before changing the layout.',
  },
  {
    title: 'Mark entry',
    heading: 'Record marks without a scan',
    icon: ClipboardPenLine,
    pages: ['marking', 'papers'],
    steps: [
      [
        'Choose the question type',
        <>
          For multiple choice, enter letters. For an integer, enter the actual answer, including its sign if
          needed. For written work, read the response yourself and enter the marks you awarded.
        </>,
      ],
      [
        'Enter or paste',
        <>
          In <b>Mark entry</b>, choose a paper. Use register rows or add a candidate. Follow the on-screen key
          for blank responses. A zero is a recorded value. Leave work you have yet to mark unfinished.
        </>,
      ],
      [
        'Check before submitting',
        <>
          Save a draft to continue later. Check missing entries and absences before submitting for scoring.
          For scanned scripts, correct the responses in Review.
        </>,
      ],
    ],
    note: 'Integer grids can be read from scans. Boxed numbers and human-awarded marks require a decision in Review.',
  },
  {
    title: 'Names & scans',
    heading: 'Mark without a register',
    icon: ScanText,
    pages: ['scan'],
    steps: [
      [
        'Scan the papers',
        <>
          Ask pupils to write their full name in block capitals. Use greyscale at 150–300 dpi. Import the PDFs
          or page images in <b>Scan inbox</b>. Check failed files, repeated pages and alignment warnings. A
          paused job may need its original files to resume.
        </>,
      ],
      [
        'Import and mark',
        <>
          Ordinary imports read names locally in the background. Opening name entry reuses completed
          suggestions. Select <b>Import &amp; mark</b> to accept confident readings on new sheets and open
          draft results. Choose <b>Accept all readable names</b> to include doubtful spellings. Resolve any
          remaining checks in Scan inbox.
        </>,
      ],
      [
        'Choose a reader',
        <>
          In Scan inbox, select <b>Read and accept all</b> for one-click entry including uncertain spellings.{' '}
          <b>Accept confident readings</b> leaves doubtful names for you. <b>Review all</b> lets you decide
          each spelling. For reader settings select <b>Read names from sheets</b>. Adaptive checks each name
          box separately and spends longer on doubtful readings. On older sheets it uses Enhanced. Fast
          prioritises speed. Classic uses the earlier model. Choose <b>Rapid name entry</b> to type every name
          yourself.
        </>,
      ],
      [
        'Check the handwriting',
        <>
          New sheets have First name and Surname boxes. You can turn these off before printing. Use{' '}
          <b>Review saved suggestions</b> to reopen readings without waiting for recognition. Suggestions
          travel with the project and its backups. <b>Find uncertain names</b> prioritises doubtful readings.
          Compare each name with its scan. Press <b>Enter</b> to accept the first suggestion or save your
          correction. <b>Tab</b> moves between boxes. <b>Alt+2</b> copies an alternative. Use{' '}
          <b>Edit as one name</b> for a single name or writing across the boxes.
        </>,
      ],
      [
        'Proofread faster',
        <>
          Open <b>Check uncertain names</b> and choose <b>Edit names</b>. The count shows names left and
          doubtful boxes. The pinned scan follows your selection. Use <b>Compare names</b> for a side-by-side
          check of repeated spellings. Press <b>↓</b> or <b>↑</b> to visit doubtful boxes. Enter confirms the
          whole name. Ctrl+Z undoes typing or the last saved correction when there is no unfinished edit.
        </>,
      ],
    ],
    note: 'Undo a batch in Scan inbox before the next edit. Under Proofread names, choose Edit names to correct spellings beside the scans. Enter or Tab saves and advances. Shift moves back. Escape cancels the current change.',
  },
  {
    title: 'Review',
    heading: 'Resolve the remaining checks',
    icon: ClipboardCheck,
    pages: ['review', 'similarity'],
    steps: [
      [
        'Choose a group',
        <>
          In <b>Review</b>, narrow the queue to one paper, issue or question. Move between scripts without
          approving them using Alt and the left or right arrow.
        </>,
      ],
      [
        'Inspect the original',
        <>
          Compare the scan with the overlay. Work by question to compare similar marks or hold a script for
          later. Check pupil details and exclude verified duplicates. Approve only after checking the whole
          script.
        </>,
      ],
      [
        'Investigate patterns',
        <>
          Use <b>Answer similarity</b> for a private comparison of shared responses. Inspect the scans before
          drawing any conclusions.
        </>,
      ],
    ],
    note: 'Similar answers can reflect a common mistake. A shared response pattern cannot establish copying.',
  },
  {
    title: 'Verification',
    heading: 'Reconcile the sitting',
    icon: ClipboardList,
    pages: ['verification', 'overview'],
    steps: [
      [
        'Account for each paper',
        <>
          Compare registered candidates, absences, included scripts and headcounts. Investigate unlinked pages
          and conflicts before accepting the figures.
        </>,
      ],
      [
        'Take a second look',
        <>
          Use the optional sample to transcribe selected answers independently, with the first decisions
          hidden. Investigate discrepancies using the scan.
        </>,
      ],
      [
        'Record the checks',
        <>
          Review the checklist before confirmation. Revisit any sign-off affected by a later change to the
          marks or register.
        </>,
      ],
    ],
    note: 'A missing scan does not establish absence. Record attendance only when known.',
  },
  {
    title: 'Results & awards',
    heading: 'Understand the scores',
    icon: ChartColumn,
    pages: ['results', 'awards', 'houses'],
    steps: [
      [
        'Check the cohort',
        <>
          Choose <b>Script counts</b> in Overview to compare the number collected with included scans by
          paper. Resolve outstanding import warnings.
        </>,
      ],
      [
        'Explore the numbers',
        <>
          Open Results to inspect distributions and question performance. <b>What-if scoring</b> previews
          changes without editing the project. <b>Export results</b> offers spreadsheets and a staff PDF.
        </>,
      ],
      [
        'Set the awards',
        <>
          Check tie-breaks, certificates and invitations per paper. Use <b>Proofread names</b> to compare
          spellings with the scans before confirming. In <b>House standings</b>, combine marks, participation
          and points for certificates as needed.
        </>,
      ],
    ],
    note: 'Pending and excluded scripts have no rank. Filters keep the original paper ranks. Small groups can reveal individual results.',
  },
  {
    title: 'Booklet marking',
    heading: 'Read and mark written answers',
    icon: ScanText,
    pages: ['booklets'],
    steps: [
      [
        'Check the register',
        'Create the written round in Follow-on rounds. Use Marking rules to enter a rubric and choose whether to require a second mark.',
      ],
      [
        'Keep the pages in order',
        fixedRound
          ? 'Scan all 12 pages. Check the cover against the entrant. Pages 2 to 7 are individual proofs. Assign every used continuation on pages 8 to 12 and mark the rest unused.'
          : 'Scan in reading order with a cover first. Tell the app how many pages belong to each entrant and check each assignment.',
      ],
      [
        'Annotate and standardise',
        'Use the letter shortcuts on the scanned answer. Save ink with the mark. Purple notes stay private. Under Standardisation, crop an anonymous extract, agree a mark and compare independent attempts.',
      ],
      [
        'Mark and review',
        'Enter your initials. Mark one question across scripts or move between questions. Pupil comments appear on score reports. Keep internal notes in the private field. Resolve flagged marks in Moderate, then confirm the round.',
      ],
    ],
    note: 'Review the original scan for faint or missing work. Only assigned booklets are saved. Hidden names cannot conceal a signature on an answer page.',
  },
  {
    title: 'Progress & reports',
    heading: 'Compare seasons and give feedback',
    icon: ChartColumn,
    pages: ['growth'],
    steps: [
      [
        'Link events',
        'Confirm results to generate IDs. Select earlier events, then match pupils by name, year progression and house. Review uncertain links before saving.',
      ],
      [
        'Review tags',
        'Add a topic, response-specific advice and optional worked solution for each question. Save your edits and inspect the heatmaps.',
      ],
      [
        'Try a model',
        'Compare qualification rules on each paper separately. Later results exist only for competitors who actually took part.',
      ],
      [
        'Targets and development',
        'Choose Targets for individual feedback and three editable next steps. Directory shows earlier results and lets you merge or separate entries.',
      ],
      [
        'Analyse the competition',
        'In Question analysis check difficulty, distractors and item separation. Annual report provides anonymised and staff editions in PDF or editable Word format. Review small groups before sharing.',
      ],
      [
        'Return reports',
        'Choose the stage, check preview pages and save individual PDFs. Keep staff analysis private. Check identities again before sharing.',
      ],
    ],
    note: 'Only confirmed stages are included. History and worked solutions are optional. Separate reports for each pupil are available in a ZIP.',
  },
  {
    title: 'Analysis',
    heading: 'Check patterns and try scoring changes',
    icon: ChartNoAxesCombined,
    pages: ['insights', 'scenarios', 'results'],
    steps: [
      [
        'Choose a cohort',
        <>
          In Analysis, filter the paper or group before comparing scores. Inspect the counts behind
          percentages and keep small groups private.
        </>,
      ],
      [
        'Inspect questions',
        <>
          Compare distractors, frequent integer answers and written marks. Use an earlier local competition
          for context when the papers and cohorts are comparable.
        </>,
      ],
      [
        'Try the change first',
        <>
          Use Scenarios to compare changes to keys, marks, boundaries and ranks. Check the affected
          candidates. Applying a change reopens the results.
        </>,
      ],
    ],
    note: 'Percentage scores make different maxima easier to read. They do not adjust for differences in difficulty or who qualified.',
  },
  {
    title: fixedRound ? fixedRound.title + ' marks' : 'Follow-on rounds',
    heading: fixedRound
      ? 'Record ' + fixedRound.title + ' proof marks'
      : 'Link later rounds to the same candidates',
    icon: Milestone,
    pages: ['rounds', 'awards'],
    steps: [
      [
        'Choose the entrants',
        <>
          Check opening results and invitations. In <b>Follow-on rounds</b>, use the invitation list or select
          individuals. Check names and codes before creating the marksheet.
        </>,
      ],
      [
        'Record the outcome',
        fixedRound ? (
          <>
            After marking the proofs yourself, enter six marks from 0 to 10 per pupil. You can paste a block
            or import the marksheet CSV. <b>Save marks</b> calculates the total out of 60 for each complete
            row.
          </>
        ) : (
          <>
            Choose written totals, question marks, multiple choice, integer or mixed questions. Enter the
            results, import a marksheet CSV or prepare a linked scan project for machine-readable items.
            Confirm those scans and transfer them back here.
          </>
        ),
      ],
      [
        'Compare the rounds',
        <>
          Set attendance for non-participants. Check unfinished entries before confirming. Open{' '}
          <b>Round analysis</b> for linked results, question patterns and progress by candidate.
        </>,
      ],
    ],
    note: 'An empty cell still needs marking. Type 0 for an awarded zero. Absent and withdrawn candidates do not take a rank. Opening marks stay separate.',
  },
  {
    title: 'Print & email',
    heading: 'Prepare pupil documents',
    icon: Send,
    pages: ['designs', 'studio', 'delivery'],
    steps: [
      [
        'Preview the designs',
        <>
          Use Documents for standard designs or Design studio for custom layouts. Check the longest names,
          signers and dates before printing.
        </>,
      ],
      [
        'Confirm the results',
        <>
          In <b>Awards &amp; rounds</b>, check recipients before you confirm. Then choose the document types,
          filters and packet order in <b>Print &amp; email</b>.
        </>,
      ],
      [
        'Check recipients',
        <>
          Review a final PDF. Use the checklist to issue packets. For email, generate school addresses from a
          rule or enter them individually, check recipients and preview a draft.
        </>,
      ],
    ],
    note: 'Confirming results sends nothing. Use your school’s approved mail service. Each pupil should receive only their own documents.',
  },
  {
    title: 'Files & recovery',
    heading: 'Save, back up and recover',
    icon: FolderLock,
    pages: ['overview', 'recovery'],
    steps: [
      [
        'Check the save indicator',
        <>
          Applied edits save locally. Keep a project backup on approved school storage using{' '}
          <b>Export project</b>. It includes scans, pupil details and answer keys.
        </>,
      ],
      [
        'Recover an edit',
        <>
          Open <b>Overview → Activity</b> to search the log, undo recent changes or redo them. This is
          available during the current session, up to 20 changes.
        </>,
      ],
      [
        'Reuse or restore',
        <>
          In <b>Backups &amp; history</b>, open a recovery point as a new copy, export an encrypted file or
          set up a backup folder. Earlier projects are copied into the 2.1 library when opened.
        </>,
      ],
    ],
    note: 'Keep encrypted backup passwords safe. There is no password recovery. Ordinary project exports and the local library still contain readable pupil data.',
  },
  {
    title: 'Settings',
    heading: 'Adapt your workspace',
    icon: SlidersHorizontal,
    pages: ['settings'],
    steps: [
      [
        'Appearance',
        <>
          Choose system, light or dark colours, adjust the display density and zoom, or use high contrast and
          reduced motion.
        </>,
      ],
      [
        'Shortcuts',
        <>
          Change the project shortcuts or turn them off. Use Ctrl+K to find a tool, candidate, code or page.
        </>,
      ],
      [
        'Table view',
        <>
          Open a supported table in a separate view to filter, sort, rearrange or pin columns. Check what is
          visible before exporting.
        </>,
      ],
    ],
    note: 'Table view works on rows currently displayed. For the entire cohort use the relevant results or analysis export.',
  },
]
const shortcuts = [
  ['Ctrl + K', 'Find tools, names and scripts'],
  ['Ctrl + S', 'Export a project backup'],
  ['?', 'Open this guide'],
  ['Alt + 2', 'Copy the alternative into an empty name field'],
  ['Enter', 'Save your spelling or accept the first suggestion and advance'],
  ['Alt + ← / →', 'Previous or next script'],
  ['Alt + ↑ / ↓', 'Cycle through issues in Review'],
  ['Ctrl + Enter', 'Approve the current review'],
  ['Ctrl + + / −', 'Zoom the desktop app'],
  ['Ctrl + 0', 'Reset zoom'],
  ['Esc', 'Close a dialog'],
]

export function Guide({ close, go, here }: { close: () => void; go?: (page: Page) => void; here?: Page }) {
  const { keys } = usePreferences()
  const [index, select] = useState(() =>
    Math.max(
      0,
      topics.findIndex((t) => !!here && t.pages.includes(here) && here !== 'overview')
    )
  )
  const active = topics[index]
  return (
    <Modal title="Quick guide" width={825} onClose={close}>
      <div className="help-layout">
        <div className="help-nav" role="group" aria-label="Guide topics">
          {[...topics, { title: 'Shortcuts', icon: Keyboard }].map(({ title, icon: Icon }, i) => (
            <button type="button" key={title} aria-pressed={i === index} onClick={() => select(i)}>
              <Icon size={16} />
              {title}
            </button>
          ))}
        </div>
        <div key={index} className="help-main stack">
          {active ? (
            <>
              <h2>{active.heading}</h2>
              <ol>
                {active.steps.map(([name, detail]) => (
                  <li key={name}>
                    <b>{name}</b>
                    <p>{detail}</p>
                  </li>
                ))}
              </ol>
              <div className="help-note">
                <CalendarCheck2 size={17} />
                <span>{active.note}</span>
              </div>
              {go && (
                <div className="row gap12 wrap">
                  {active.pages.map((page) => (
                    <button
                      key={page}
                      className="link"
                      onClick={() => {
                        close()
                        go(page)
                      }}
                    >
                      {titles[page]} <ArrowRight size={14} />
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <h2>Keyboard shortcuts</h2>
              <div className="guide-keys">
                {[...shortcuts, ...commands.map((c) => [shortcut(keys, c) ?? 'Off', commandNames[c]])].map(
                  ([keys, label]) => (
                    <div key={keys} className="split">
                      <span>{label}</span>
                      <kbd>{keys}</kbd>
                    </div>
                  )
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
