# AutoMark Community

AutoMark is a free desktop application for marking competitions from scanned answer sheets. It reads multiple-choice and integer answers, supports human marking of written work and keeps projects on your computer.

**[Download the Windows x64 installer](https://github.com/v2po3wer/AutoMark/blob/main/Downloads/AutoMark-Community-2.3.0-Setup-x64.exe?raw=true)** · [Guide (PDF)](https://github.com/v2po3wer/AutoMark/blob/main/Downloads/AutoMark-2.3.0-Guide.pdf?raw=true) · [Name shortcuts (PDF)](https://github.com/v2po3wer/AutoMark/blob/main/Downloads/AutoMark-2.3-name-shortcuts.pdf?raw=true) · [All release files](https://github.com/v2po3wer/AutoMark/tree/main/Downloads)

## Start with the demo

Install **AutoMark Community 2.3.0** on Windows 10 or 11 x64 and choose **Open demo**. Review the two incomplete names, check the answers and preview a [sample score report](https://github.com/v2po3wer/AutoMark/blob/main/Downloads/Example-score-report.pdf?raw=true). The demo uses fictional pupils and disables live email. The Windows installer is unsigned.

For your own competition, use **Setup assistant** to set the scoring rules, print answer sheets and check the scanner. You can mark offline, compare follow-on rounds and produce individual reports and certificates.

[Build from source](#build-and-test-the-app) · [MIT licence](LICENSE) · [Third-party notices](THIRD-PARTY-NOTICES.txt)

## First name and surname

**Print the right sheets**  New blank sheets have separate First name and Surname boxes. Use the same project to print and scan. Older single-line sheets still work with matching paper details. Pre-filled register names stay on one line. To print a single line, turn off Separate First name and Surname boxes before printing.

**Write inside the boxes**  Use clear block capitals. Leave a small margin around the writing. Keep a double first name in the first box and a compound family name in the surname box. If the pupil uses one name, record it through Edit as one name. There is no need to invent a surname.

**Let the reader check each part**  Adaptive is the default. It runs the small reader first, then gives harder boxes extra checks. One box may finish before the other. The original Enhanced reader handles older full lines. A clear reading can still be wrong. Check spellings against the scan before sending documents.

**Accept or edit**  Read and accept all keeps the first usable full name, including doubtful readings. Accept confident readings holds doubtful names for you. Neither option fills in a missing half. To check a name yourself, compare both boxes and press Enter to save. Tab changes boxes. Alt+2 uses an available alternative.

**Resume without reading again**  Completed suggestions, alternatives and check flags are kept in the project on this computer and in exported project copies. Treat them as pupil data. A changed scan or reader setting needs another read. A preset contains the competition settings only. Wait for Saved locally before closing.

## Check the doubtful spellings

**Review saved suggestions**  In Scan inbox choose Review saved suggestions. The sidebar lists the first guess for each sheet. Choose Flagged to concentrate on doubtful spellings. If you have already accepted the batch, choose Check uncertain names instead. That opens the scored scripts in Proofread names.

**Go straight to the next box**  The count gives names left and how many individual boxes need checking in this list. One pupil may have two doubtful boxes. Full-name checks include repeated names and older answer sheets. Use Down and Up to visit doubtful boxes. F8 also moves forward. Moving on leaves an untouched spelling unconfirmed.

**Read while you type**  Choose Edit names to work through the scored scripts. A larger strip stays above the list and follows the selected name. Use Unpin scan for more room. Click the scan for a closer look. Where only the surname needs checking, typing replaces just that surname.

**Check namesakes**  Choose Compare names to view both scans with the source page, year, printed code and any house or group details. If there are several matches, use Compare with. Check the original scripts before excluding a duplicate in Review. Nothing is merged automatically.

**Correct a mistake**  Enter confirms the whole name. Tab saves an edit and advances. Escape cancels typing. Ctrl+Z undoes typing or, with no pending edit, restores the previous spelling and review flag. Undo name batch in Scan inbox reverses a batch before the next edit. Recheck any affected reports.

## From scans to draft results

**One-click batch**  In Scan inbox, select Import & mark. Choose the PDFs or page images. AutoMark reads the sheets, checks the handwritten names, marks the answers and calculates provisional scores and ranks. Only the new import is eligible for automatic name entry. Nothing is sent or confirmed.

**Choose which spellings to accept**  Accept confident readings leaves doubtful and repeated names for you. Select Accept all readable names before importing to include them. Unreadable strips, identity conflicts and other unresolved checks still need review. Use Undo name batch in Scan inbox before your next edit to keep the scans and reverse the name entries.

**Check the draft**  A clear batch opens Results from the inbox. Otherwise, check the batch summary and import warnings. Resolve checks opens Review. View draft results shows scored scripts only. As you resolve the remaining issues, scores and ranks update automatically.

**Read ahead during ordinary imports**  Choose PDFs, images, a folder or drop scans into the inbox. The local reader prepares suggestions as pages are saved. It never accepts a name in an ordinary import. In low memory mode reading begins after scanning. Stop reading names at any time. Completed suggestions are saved with the project.

**Correct names in a grid**  In Awards & rounds, open Proofread names. Filter the list, then choose Edit names. Compare each spelling with its scan. Enter or Tab saves and advances. Hold Shift to go back. Escape cancels the current change. Leaving a cell also saves. Done editing refreshes the order. Use full Review for register links and contact details.

## Read handwritten names

**One click for the whole queue**  Open Scan inbox and choose Read and accept all. AutoMark reads the outstanding names locally and saves its first usable full name on each eligible sheet, including uncertain or repeated spellings. Sheets without a usable reading stay in the queue. Existing names and register matches are left alone.

**Leave doubtful spellings for review**  Choose Accept confident readings to leave uncertain, repeated or conflicting readings for manual checking. Either batch action keeps other scan issues open. Wait for the summary to see how many names were saved.

**Check every name yourself**  Choose Review all. Press Enter in the untouched name field to accept the first suggestion and move on. To correct it, type the name or click Use and edit it. Enter saves your text. Alt+2 copies the alternative into an empty field. Check repeated names before confirming.

**Undo in one step**  Use Undo name batch in the summary or Scan inbox before your next edit. Redo name batch restores the readings. Undo history is only available in this session. Cancelling during reading leaves the names unchanged.

**Proofread later**  In Scan inbox choose Proofread auto-accepted names. You can also use Awards & rounds and open Proofread names. Filter by Auto-accepted or Uncertain readings and compare names against the scans. Choose Review to correct a name. Sheets with unresolved checks stay in Review until approved.

## Mark a booklet

**Start on a copy**  Use Earlier projects for a 1.4, 2.0, 2.1 or 2.2 library on this computer. Opening an exported project also creates a new copy. Use 2.3 for new project files. Keep originals and make a protected backup before using real pupil data.

**Set up the round**  Use Follow-on rounds to create a written or mixed round and confirm its entrants. The booklet workflow applies to the written questions. Use the marksheet or linked scan workflow for the other items.

**Import in reading order**  In Booklet marking choose the round and set the number of pages per booklet. Load a PDF or images in reading order. Use a cover as page 1. Check the identity against the register, then check the page assignments.

**Check every continuation**  Use the page buttons to preview scans. Assign each answer page to one or more questions. Mark unused pages individually. Rotate or move pages if needed. Confirm the cover and assign the booklet. Unassigned pages only exist in the current queue.

**Keep originals**  Use legible, upright scans. Review faint pencil on the original. The app stores compressed pictures, so keep your original PDF. Replace an incorrectly assigned booklet before marking. If it was already marked, restore a clean checkpoint and check the affected marks again.

## Mark and moderate

**Decide how to mark**  Select the paper and question in Marking rules. Enter optional rubric criteria, one per line, such as "3 State the invariant". Values must sum to the maximum. Set reusable comments, the review margin and any additional total cutoffs. Save before marking.

**Mark proofs**  Choose First, enter your initials and mark from the numbered page and any assigned continuations. Save & next script keeps the same question. Zero records a mark. An unfilled cell remains outstanding. Hide names keeps the cover out of the marking view but cannot conceal writing on the proof.

**Write for two audiences**  Use Feedback for pupil and Overall message for pupil for text you intend to return. Private examiner notes, alternative methods and moderation reasons are staff-only. Comments are included in confirmed reports for that stage.

**Second read**  For independent marking enable the second-mark requirement, hand over the same computer and choose Second. Use different initials. The first mark is hidden in this view. Initials identify a decision, they do not authenticate a staff member. Disagreements require moderation.

**Confirm the results**  Set total cutoffs and a review margin to flag scripts near an award or qualification boundary. Open Review & collate, select a flagged mark, choose Moderate and record the decision and reason. Check absences and unfinished rows on the marksheet. Confirm after the opening results are final.

## Return useful feedback

**Link the right pupils**  When you confirm results, AutoMark gives each new pupil a permanent ID. Open Progress & reports, then School IDs & history. Check the season in each event. Select earlier confirmed events in the latest project. Choose Match pupils automatically.

**Check the links**  AutoMark links unique full names with matching house and expected year progression. Choose earlier entries for each flagged pupil or Keep separate. Save reviewed matches. Existing school IDs take priority. Check for duplicate events. Older events stay unchanged. Back up all linked projects together.

**Review each topic**  Tag your opening and follow-on questions by topic, subtopic, difficulty and technique. In Question topics enter advice or a resource link, optional worked solutions and feedback for particular responses, such as "C=Check your units". Save all edits. Recheck tags if you replace questions.

**Prepare pupil copies**  Choose Reports and select a pupil or filter the list. Choose the opening paper, one confirmed stage or all confirmed stages. Review rank, cohort, key, history and worked solution choices. Select Preview and check each page. Verify the recipients before exporting one PDF or a private ZIP of individual PDFs. Distribution remains manual.

**Protect staff information**  The examiner report is a separate staff file with private observations. Keep it away from the pupil ZIP. Standard archives, the local library, PDFs and ZIPs are not encrypted. Use protected backups, restricted folders and your usual school retention policy.

## Interpret the evidence

**Pupil development**  Use Profiles for scores, percentiles, awards, invitations and later results. Compare a pupil with their own previous entries. Most improved uses the change in opening percentile between the earliest and latest linked events. High finishes are at or above the 90th percentile. Changes reflect both the pupil and their peers.

**Topics and heatmaps**  Raw topic percentages divide the marks earned by the marks available. Penalties count. Voided items and overall score adjustments do not. Small samples can be misleading. Compare like papers and groups. Pupil reports suppress cohort details below five results.

**Qualification trials**  Modelling compares one event and opening paper at a time. Try different invitation counts or minimum scores, penalty multipliers, omitted items and topic weights. These experiments keep ties at the cutoff. Near misses use the lowest observed invited score. Original awards and invitations remain intact.

**Question influence**  Each removal independently replaces the item mark with zero. The table compares membership against observed invitations under the places rule. Award shifts use the last observed award rank as a reference. They are approximations for more complex award rules.

**Read correlations cautiously**  Only competitors with observed confirmed later marks contribute. Non-participants have unknown outcomes. Pearson measures linear association. Spearman compares ranks with tied values averaged. The approximate 95% intervals do not correct selection bias or multiple testing. A dash can mean too few pairs, no variation or missing data. No model predicts an absent pupil’s result.

## Return a marked paper

**Mark on the page**  Open Booklet marking and choose Mark proofs. Use P for a pen, H to highlight, T for a tick, X for a cross, A for an arrow and N for a numbered note. Choose a saved comment or enter your own. Place the note beside the relevant line. Use Ctrl+Z to undo.

**Keep staff notes separate**  Select Staff only for purple marks. Save the mark to keep your annotations. Use Moderate to revise a saved decision. The independent second pass hides the first annotations. Replacing a scan removes the old ink after confirmation.

**Agree a standard**  Select a question and entrant. Open Standardisation and Create example. Adjust all four crop edges until no identifying details are visible. Check handwriting and annotations yourself. Save a reference mark and a reason. Only the cropped image is added to the standardisation set.

**Compare decisions**  In Blind marking choose an anonymous example. Enter initials and a score. Use Submit and compare to see the agreed mark and rationale. Review consistency shows the differences for that example. These scores never alter the competition marks.

**Return the right pages**  In Progress & reports choose Reports, select the stage and turn on Return annotated answer pages. Preview page assignments and comments before exporting. Only assigned answer pages return. Writing on the original scan remains visible. Check for identifying or confidential details.

## Report progress

**Directory**  Select earlier events in School IDs & history. Use Directory to inspect changes by pupil and topic. Read library directory searches confirmed events in this edition on the same computer. Use separate backups for each linked project. After copying projects into a new library, reselect and match earlier events.

**Correct a link**  Choose a pupil and expand Merge or separate earlier records. Search for the earlier name or ID and check the details before merging. Separate an incorrect match first. These changes apply to the current project only.

**Review strengths**  A rise of at least 15 percentile points flags rapid progress. Consistent high finishes require a percentile of at least 90 each year. These comparisons need different seasons and groups of ten or more. A strong topic or later result can highlight work worth reviewing. These are prompts for a teacher, not ability judgements.

**Choose three targets**  Targets uses the marked work and feedback to suggest three priorities. Edit them for the pupil and save. The targets appear in the full report and the development report. Pupils can compare their marks with the group, see how they tackled each question and follow their progress in graphs and a topic table. Add question-specific feedback in Question topics.

**Send nothing automatically**  Save a single development PDF in Directory or export the filtered pupils as a ZIP. Reports can include a development report with all stages. It includes rankings and linked results. Preview the complete file first. Use your approved distribution process.

## Review the competition

**Question analysis**  Choose the paper and stage. Credit uses the item mark divided by the available marks, with negative marks counted as zero. Select a question to inspect individual responses, omissions, mark frequencies and the other marks earned by each group.

**Difficulty**  Set expected credit as a percentage. Foundation, Intermediate and Challenge default to 80, 55 and 30. A difference of 20 percentage points triggers review. The suggested order runs from most to least credit. It never alters a paper or changes results.

**Discrimination**  Upper and lower groups use 27% tails of the remaining raw score and retain ties. Their credit difference estimates discrimination. Item-rest correlation compares the item with the other marks. No flags appear below eight scripts. Small samples need caution.

**Reliability**  Cronbach’s alpha summarises the internal consistency of the raw marks. A low value can reflect a paper that deliberately tests several different skills. A dash indicates limited variation or insufficient data. Compare topic labels consistently across years.

**Annual report**  Choose Staff only for named information or Anonymised for generic labels and aggregate results. The latter needs ten entrants and withholds small breakdowns below five. Check the remaining aggregates for local identification risks. Save a PDF or an editable Word document. No uploads are made.

## Illustrated guide

# AutoMark Community

Mix multiple choice, integers and written questions, mark scans or enter results, and track entrants across linked rounds. AutoMark Community 2.3 can do all of this offline, with or without a register.

![Start a new competition, open a demo or come back to a saved project.](docs/images/home.png)

### Start on Windows 10 or 11 x64

- Run `AutoMark-Community-2.3.0-Setup-x64.exe`. Find **AutoMark Community 2.3** and this guide in the Start menu.

The installer is unsigned. Ask IT for approval if Windows blocks the app. For the source package, see **Build and test the app**.

> **Try it first.** Choose **Open demo** for a science quiz with four fictional pupils. Two scripts still need names. Try typing one and checking an offline suggestion for the other. The demo has live email disabled.

## Plan a new sitting

Choose **Setup assistant** and work through the event, papers, candidates, scoring, awards and checks. You can return to a step before applying the plan. In an existing project, read the proposed changes before accepting them.

![Record the event time, venue and the plan for each paper.](docs/images/setup.png)

1. Set the date and venue. Use the running order to check times, durations and papers. Export the timetable for staff.
2. Decide who needs personalised copies, blank sheets or both. Leave a count unset if you do not know it yet. Zero is an explicit target.
3. Check the points for a right answer, a wrong answer and a blank. Review award overlaps and the sample tie.

**Already ran this event?** From the library, use **Reuse setup** and choose a new season. Give it a new name and keep fresh paper codes to prevent accidental cross-year matches. This clears the old sitting, entrants and marks. Check artwork, keys and dates before printing.

## Set up a competition

Choose **New competition** to use the assistant. In **Papers & keys**, select **Heading** to add the event name, edition, organisation and logo. Add a paper for each group that needs its own answer key, layout, scoring rules or results.

### Enter and check the key

1. Give each paper a distinct code. Set 1–100 questions and 2–10 options. New questions start with A selected.
2. In **Answer key**, choose **One** for a single letter. **Any of** accepts any one listed letter. **All** requires the full set unless you allow partial credit.
3. **Paste key** accepts a continuous string for one letter per item. For multiple letters, separate questions with spaces, as in `B AC D`. Choose **All** on question 2 if pupils must shade both A and C.
4. Use **Check key** to enter a second copy independently from the final paper. Select **Compare answers** and inspect differences before editing. The comparison covers letters only and leaves the draft unchanged.

### Set the scoring rules

Use **Edit range** for a block of questions or select the points beside an answer to change one item. Set marks for correct, wrong and blank responses. You can drop an item or give everyone full credit. For **All**, you can award a fraction of the marks for a correct subset or let each extra shade cancel one correct choice.

AutoMark adds the marks, taking the best N if selected. It then adds starting points, multiplies, rounds and applies the minimum and maximum. When rounding to the nearest increment, exact halves round away from zero. For example, set a minimum of 0 to prevent negative totals.

Check the worked examples. **Copy to papers** shares selected marking rules while retaining each key. Choose **Apply changes** and check the A4 preview.

> **Export preset** saves the configuration, including answer keys and artwork. Keep it private. Use the same project or preset for printing and scanning. Duplicating a paper gives it a new layout code.

## Mix question types

In **Papers & keys**, choose the type for each position. Multiple-choice questions can require a single answer or a set of letters. The scoring rule for each item still applies.

![A mixed paper with choice questions and two signed integer grids.](docs/images/sheeteditor.png)

**Integer.** Set the correct whole number, allow a minus sign if needed, and choose one to nine digits. The sign is separate. A leading zero does not change the value. Decimal points, fractions and scientific notation are invalid. A grid uses shaded digits. A handwritten number in a box requires human transcription.

**Written.** Enter the maximum. Mark the solution yourself, then record the awarded score from zero to that maximum. Fractional marks can have up to four decimal places.

In **Sheet designer**, check the preview, move fields and notes, and try **Simulate scan**. Each paper must fit on one page. Printing live copies protects the layout. Withdraw unused copies before changing it.

## Mark without a scan

In **Mark entry**, select the paper. Start with the register or add a candidate. You can enter answers, paste a rectangular block or export the marksheet, fill it offline and import it after checking the preview.

![Review names, response columns and the status of each entry.](docs/images/manual.png)

- Enter the selected letters for choice items and the pupil’s answer for an integer. For written work, enter the marks you have awarded. A one-question written paper can hold a manually calculated total.
- **Space** records a deliberate blank. A typed **0** is a real value. Clear the cell to leave it unfinished. Use the attendance control to record a known absence.
- Use **Save progress** for a draft. Choose **Submit marks** when the entries are complete. Check the preview and resolve any warnings.

Use the one-question view to mark the same item down a column. If a row is linked to a scan, make corrections in **Review**.

## Print and scan the full sheet

Use AutoMark’s own A4 sheets. Keep the original project for scanning. If the layout changes, print fresh masters. For an existing batch, open the project or import the preset used to print it.

### Print blank sheets without a register

1. In **Papers & keys → Pupil fields**, set a text field’s **Use as** option to **Name** and tick **Require a response**. Add shaded choices for house, class or team. **Add form letters** starts with A–E. Edit the choices to suit the event.
2. Required fields prevent approval while blank. Choose **Apply changes** and check that all fields fit in the preview.
3. Use **Overview → Blank sheets** or **Papers & keys → All sheets**. Print at actual size, one A4 page per sheet. Ask pupils to write in BLOCK CAPITALS in the First name and Surname boxes, or on the single line where provided and shade the appropriate choices.

### Print personalised sheets with a register

In **Register**, download the **CSV template** or use **Add pupil**. Include Name and Paper. Keep each code unique from 1 to 999999, with no leading zeroes. Blank codes receive unused numbers. Email is optional.

Choose **Import CSV** and inspect the preview before applying it. **Export CSV** preserves assigned codes. Use **Named sheets** for the selection. You can pre-shade known choices. Keep this register for scanning. AutoMark matches the printed code and paper to the list. Reusing an old number risks attaching the wrong name or address.

### Import the completed pages

Run **Test scanner** before the event. Scan at 150–300 dpi in greyscale and keep all four corner squares, both code strips and every answer circle visible. Disable aggressive cropping, blank-page removal and heavy contrast filters.

In **Scan inbox**, select **Choose PDFs** or drop files together. Mixed papers and orientations are fine. Start at **Standard** sensitivity. **Cautious** requests extra checks and **Relaxed** requests fewer on new imports. These settings leave the scoring rules unchanged.

> Keep the originals. Reimport missing pages and use **Resolve warnings** once every intended script is accounted for.

## Test your printer and scanner

In **Scan inbox**, set the sensitivity you plan to use and choose **Test scanner**. Select the paper and **Pre-filled marks** to check the equipment. For a pencil test choose **Shade by hand**.

![Compare two scanned pages with the expected answers, blanks and shaded choices.](docs/images/scanner.png)

1. Select **Save test PDF**. Print A and B on the intended printer and paper at actual size on A4. Keep these staff sheets separate from pupil copies.
2. For a hand test, follow the marking pattern. Shade the choices and responses shown. Two letters mean shade both circles. A dash means leave the question blank. Leave the text lines empty.
3. Scan both pages in greyscale at 150–300 dpi. Choose **Check scans** in the test window and open the scanned PDF or PDFs in either order. Inspect any differences. Use **Save check CSV** to keep a record.
4. If a check fails, compare the shading with the pattern. Check paper selection, both strips, all four corners and scanner cropping. Repeat after any changes.

> Test patterns are independent of the key. No pages enter the project. Opening the original PDF checks only the digital file. Try a few ordinary sheets with real pencil marks and check the scores by hand.

## Enter names without a register

Ask pupils to write in BLOCK CAPITALS in the First name and Surname boxes, or on the single line where provided. You can turn off this prompt under **Papers & keys → Pupil fields**. Keep **Require a response** ticked for the **Name** text field.

### Type each name yourself

1. After importing the PDFs, choose **Rapid name entry** in **Scan inbox** to type every name yourself. For local suggestions, choose **Read names from sheets** or **Overview → Check names**.
2. Select **Enlarge** to zoom, pan or try **High contrast**. Check the paper and page. Type the full name, including accents, punctuation and unusual capitals.
3. Press **Enter** or choose **Save & next**. Saving approves the script if all other checks pass. Use **Alt+→** to skip an unclear name and **Alt+←** to go back. Choose **Revisit skipped** to finish the batch.
4. If a name repeats on the same paper, compare both originals. Confirm only if they belong to different pupils. Check suspected duplicates in **Review**.

### Try offline suggestions

![Check the suggested spelling against the printed demo sheet before saving.](docs/images/names.png)

You can switch **Offline suggestions** on or off in the same window. Wait for the first suggestion or keep typing. Select **Use** or **Another option** and check the highlighted differences against the scan. From an empty name field, **Enter** accepts the first suggestion and advances. **Alt+2** copies the alternative. Correct any errors before pressing **Enter**.

## Prioritise uncertain names

With **Offline suggestions** enabled, choose **Find uncertain names** before typing. The reader checks the remaining names on this device and estimates the time left. **Cancel pre-read** keeps completed suggestions available.

### Check the most difficult names first

1. Choose **Review flagged** for missing, weak, conflicting or incomplete readings. Include borderline readings for an extra check without running the reader again.
2. Select a name in the list and compare the suggested spellings with the scan. If the reader was unable to check the name, enter it manually.
3. Choose **Review all** to include unchecked pages. After the flagged list, select **Continue with all names**. If a page was skipped during reading, choose **Read this name** or type it.
4. Check every remaining spelling, including unflagged ones. Ask another organiser about unclear names. Return to **Review** for other issues.

### Try it in the science quiz

Open **Read names from sheets** in a fresh demo. Choose **Find uncertain names**, then **Review all (2)**. Check the printed name on page 3 of `Demo sheets.pdf`. It should read **Kim Vale**. Type the correct name if the suggestion differs. Press **Enter**, untick **Offline suggestions**, then type **Ivo Ash** from page 4 and save it. Choose **Done**.

### When a name is missing from the list

Only eligible pending scripts appear here. Check **Review** for paper and alignment issues, a previous register match or a code that needs checking. If the paper has no text field with the **Name** role, the reader has no line to inspect. Use the original layout for existing sheets.

An unmatched printed code can stay on the script. Typing a name leaves the register unchanged and creates no email link. Resolve uncertain paper, alignment, code or identity details in **Review**.

For a name you have already saved, go to **Awards & rounds → Proofread names** once the script has a score. Open **Review** from that list to correct the spelling.

> Closing the window clears suggestions and keeps saved names. Changing reader or number of passes also clears the reading queue.

## Choose a name reader

Use **Read names from sheets** in **Scan inbox**. AutoMark reads a strip of the scan locally. It uses no names dictionary and does not learn from your corrections. Turn off **Offline suggestions** at any time to type instead.

| Reader | What it does |
| --- | --- |
| Enhanced | Compares two readers trained on names with Classic. Start here for handwriting. |
| Fast | Uses the compact reader alone. Try it for block capitals or on a slower computer. |
| Classic (1.3) | Uses the original handwriting reader. Try it for mixed case, accents or a second opinion. |

### Check the exact spelling

**Multiple passes** tries two views per reader. Untick it for one faster pass. A first suggestion can appear while further checks run. You can keep typing while you wait.

**Smart capitalisation** formats suggested first, middle and last names. Untick it to see the raw spelling. It leaves registered names and your own typing alone. Check internal capitals such as McKenzie, spaces in compound surnames and the position of hyphens and apostrophes.

The two specialist readers use A–Z, spaces, apostrophes and hyphens. They can miss accents or misread joined writing. They share some visual features and can make the same mistake. AutoMark filters out single-word suggestions. For a pupil who uses one name, type it as written.

### If the reader is slow or unavailable

The first reading can take longer while the models load. If the native reader cannot start, AutoMark tries local WebAssembly. This can take longer. Ask IT to check the Microsoft Visual C++ v14 x64 Redistributable. If fewer checks are available, compare the original carefully. **Rapid name entry** remains available.

> A flag helps you choose where to start. It gives no probability of a pupil’s identity. Even an unflagged suggestion can be a convincing misspelling. Check the scan before saving every name.

## How to read the test results

For a handwritten line, a match requires the whole spelling, ignoring capitalisation. **First** checks the top suggestion after the reader finishes. **Either** also accepts a correct second choice. A missing suggestion counts as a miss.

| Handwritten lines | First | Either | No result | Flagged | Missed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original fields | 167/300 (55.7%) | 181 | 38 | 179 | 3 |
| Joined pairs | 194/300 (64.7%) | 209 | 0 | 207 | 11 |
| All lines | 361/600 (60.2%) | 390 | 38 | 386 | 14 |
| Simulated scans | 358/600 (59.7%) | 394 | 44 | 370 | 12 |
| Full sheets | 90/150 (60.0%) | 98 | 7 | 119 | 5 |

**Enhanced** with two passes per reader. **Missed** counts wrong or missing first suggestions outside the flagged list. On the 600 original and joined lines, including borderline readings added 33 checks and found 3 further errors.

On those lines, **Classic** matched 123/600 first suggestions and **Fast** matched 335/600. On 40,984 individual fields before filtering, the compact reader matched 33,754 and the larger reader matched 34,388. This field test shares images with the line test.

### What the examples represent

The handwriting comes from first-name and surname fields on charity forms. A writer may have filled in several forms or written someone else’s name. The same writer may appear in more than one group.

Half the test lines are original fields with several words. Half join two single-word images. The scan simulation adds defects to the same lines. The full-page trial reuses a subset. Keep these results separate. The individual-field check measures the specialist readers before the app filters suggestions.

> Handwriting, languages and equipment vary. Try representative examples with permission before the event. Keep the original sheets for checking. For the test method and model sources, see `tools/training/README.md` in the source package.

## Check the scan queue

Add PDF files, page images or a folder to **Scan inbox**. Keep the originals together. The queue runs while you work elsewhere in the same project.

1. Review the source list and page order. Check paper codes, corner marks and the year group before accepting a questionable match.
2. If interrupted, resume from the saved job. Select the original files again if requested. A changed file needs a new import. Completed pages stay recorded.
3. Check quarantined pages, missing scans and potential duplicates. Compare both copies and retain the best readable original. Verify candidate details before excluding either copy.

**Review by question.** Compare a group of crops without names. A decision about one response leaves other flags open. Use the scan overlay to locate the mark and inspect the original page before resolving an ambiguity. A hold or rescan request keeps that script out of the results.

Very faint erasures, incomplete number grids and distorted pages may need manual review. Check real paper, printer and scanner combinations before a live sitting.

## Review a script

Filter **Review** by paper, issue or question. **Alt+←/→** moves between scripts. **Alt+↑/↓** cycles through issues. Select a row to enlarge it, then check the original scan.

### Decide what the pupil marked

- **Faint marks.** Choose a letter or **Blank**. The undo arrow restores the original reading. Enlarge the original, zoom, pan or try **High contrast** before deciding.
- **Double marks.** On a one-answer question, keeping both scores it wrong. Choose one only if the intended answer is clear. Check whether the question accepts several answers.
- **Pupil details.** Type open text or use **Match register**. Matching a pupil copies the name, email and recorded fields. Check all of them against the scan before approving.
- **Unknown or duplicate pages.** Select the correct paper to re-read the scan. Verify every row. If corners are missing, turn the scan upright and enter it manually. **Exclude** keeps the scan available for restoration.

### Work through a group

Start with the unassigned pages so each script has the right layout. If many pages have the same flagged question, filter by that question and compare the original markings. Return to **All checks** to see outstanding issues outside the group.

A filtered queue can end while other scripts are still pending. Reconcile all papers in **Script counts** before finalising results. Reopen any script from the inbox or rankings for a second look.

> Use A–J for available letters, ↑ and ↓ for questions and Delete to clear. Check the whole script and add a note if useful. **Approve & next** or **Ctrl+Enter** saves the decision.

## Find work and check progress

Press **Ctrl+K** inside a project. Search for a tool, a saved pupil name, a printed code such as `#123` or a file and page such as `Hall 2.pdf page 6`. Use the arrow keys and **Enter** to open a result. Press **?** for the quick guide and shortcuts.

![Compare the number collected with the included scans on each paper.](docs/images/counts.png)

### Count scripts without a register

Open **Script counts** in **Overview** or **Scan inbox**. Enter the number collected for each paper. Leave unknown totals blank. If available, choose **Use register counts** and adjust for absences. **Save counts** stores the figures in this project. The CSV omits pupil names.

**Included** covers both scored and pending scripts. Check differences against the originals. A duplicate and a missing sheet can cancel each other out. Inspect unassigned scripts, exclusions and duplicate warnings even when totals agree.

### Find a previous competition

Search **Recent projects** by name or filter by progress. **Reuse setup** starts a fresh project with the same papers, rules and designs and an empty register and inbox. Check dates, signers and uploaded artwork.

## Check results and similar answers

**Read** and **Reviewed** scripts have scores and ranks. Pending and excluded scripts have neither. Compare the totals with attendance and finish outstanding reviews first. The list stays provisional until you confirm the assignments.

### Explore the results

1. In **Results**, choose a paper or group. Select a distribution bar or comparison group to find the pupils behind it. The cut-off curve counts scores at or above a value. Filters preserve paper ranks.
2. In **Question analysis**, choose a question and compare correct, wrong and blank responses. Look for an unexpected cluster on one option. Check the key before revising any results.
3. Reopen individual scripts from the rankings to compare the recorded responses with the originals. Check a few scores by hand, including any near an award boundary.

In the completed science quiz, Ari Moss scores 9, Zoe Lake 8, Kim Vale 7 and Ivo Ash 6. All four left the last question blank. Check the response breakdown for question 10.

### Compare similar answers privately

Use **Answer similarity** to compare scored scripts from the same paper.

1. Choose the paper and select **Run check**. The defaults look for at least three identical wrong answers, each chosen by at most 20% of included pupils.
2. The check ignores correct answers, blanks, invalid marks, void questions and partial-credit questions. It leaves out repeated scans or repeated pupil codes on the same paper.
3. The default view shows pairs with an adjusted p-value of 0.05 or less. This estimates how unusual the matches are under the assumptions in **How it works**. Use **Explore all matching pairs** to see less unusual matches too.
4. Choose **Compare** to check the individual answers. Names start hidden. Reveal the sources and compare the scans if needed. Leaving this page clears the findings.

> A match cannot establish copying. Pupils may share a misconception, or a scanner may misread a response. Check the original sheets and seek independent evidence. These checks never change marks, awards or pupil reports.

## Verify the sitting

Use **Verification** to reconcile the register, attendance, scanned pages and manual entries. A missing scan alone cannot tell you whether someone attended. Check any conflicting codes and duplicate scans.

![The checklist records which decisions have been checked.](docs/images/verification.png)

1. In **Attendance**, review missing, unlinked and conflicting records. If entering attendance in bulk, preview the candidate codes before applying changes.
2. For an independent check, draw a sample and enter what you read without seeing the initial decisions. Resolve discrepancies in Review and return to the sample.
3. Record the checks you completed. Revisit affected items if results or the register change. Use the staff summary for handover and keep it private.

Confirmation of opening results and confirmation of a later round are separate. Check both before relying on final rankings.

## Explore patterns in the cohort

Open **Analysis** and choose a paper. Check the population count with each filter. Use the question and group views to investigate unusual results.

![Review distributions, participation and questions that merit a closer look.](docs/images/insights.png)

For multiple choice, compare distractors and omissions. For integers, inspect frequent responses including zero. For written work, compare the points awarded against the maximum. Open a contributing script before deciding a key or marking decision needs changing.

**History** compares whole cohorts from saved competitions on this device. Check that the papers and groups are comparable. Use **Follow-on rounds** to track individuals within one event.

**Scenarios** stores alternative rules and keys. Compare who would gain or lose marks, awards or a place. The preview leaves the live results alone. Applying a change requires confirmation, saves a recovery point and reopens results.

## Compare scoring and export results

A disputed question can change who qualifies for an award. To see the effect before deciding, open **Results → What-if scoring**. Choose the paper and try one change at a time.

### Test a question or rule

1. Choose a question. Try dropping it, giving everyone full credit or changing the accepted letters. You can also try different starting points, a minimum total or a tie-break policy.
2. Check the changes in score, rank, certificate and invitations. Look at pupils just above and below each qualifying boundary. A change can affect someone whose own score stayed the same.
3. Search or filter to inspect individual changes. AutoMark recalculates the entire scored paper even when you look at only a few pupils. **Preview CSV** saves the comparison for the selected rows.
4. Close the preview to discard the trial. To adopt a decision, enter it in **Papers & keys** or **Awards & rounds**. Recheck the results and confirm them again.

For a worked example, open the completed science quiz and give everyone full credit for question 10. Everyone gains one mark. Ranks and awards stay the same. Close the preview and check that the original scores are still there.

### Choose the right export

| For | Use |
| --- | --- |
| A filtered list | **Export CSV** under **Rankings**. This may include pupil email addresses. |
| A spreadsheet | **Export results → Excel tables**. The ZIP contains CSVs for all papers, with score statistics, cut-offs and question data. Individual results and score checks are optional. |
| A staff meeting | **Export results → Annual staff report**. Choose one paper or all papers, then **Save staff PDF**. The report omits pupil details and answer keys. |

You can also save a chart as a PNG. Label provisional copies clearly. If results change, replace any copies already in circulation.

> Keep all exports private. Even a question-only CSV includes answer keys. A report for a small group can still reveal individual results.

## Assign awards and invitations

Go to **Awards & rounds → Rules**. Use certificate rules for awards and follow-on rounds for invitations. You can set different rules for each paper. Results are ranked within each paper.

1. Choose a rank, percentile or score interval. Bounds are inclusive. Leave the upper bound open for a minimum. A pupil’s percentile is 100 × (cohort size − rank + 1) ÷ cohort size. First place is 100.
2. Arrange certificates in priority order with the arrows. The first matching rule wins. For example, put a rank 1 certificate before one covering ranks 1–5. A pupil receives every matching invitation.
3. In **Assignments**, check each group of recipients and anyone without a certificate. The download button beside a round exports its follow-on register.

### Decide how ties work

The default is shared competition ranks, such as 1, 2, 2, 4. Every pupil tied at a qualifying rank gets the same entitlement. A rank limit can therefore admit extra pupils.

1. In **Tiebreaks**, select first-place ties only or all tied scores. A shortcut replaces the current comparison list.
2. **Final five correct** counts correct answers in the last five questions. For other lengths, change N. You can also use correct answers or marks within a specific range.
3. **Highest question solved** assumes later questions are harder. The cohort rule favours success on a question that fewer entrants solved. For a setter’s difficulty order, enter numbers such as `9, 6, 8`. The first difference in correctness decides the comparison.
4. Set each rule’s paper and use the arrows to change priority. Inspect **Tied scores** before confirming.

> Remaining ties share their rank. Names only set display order within a shared rank. Agree on the tie policy before running the event.

## Link the next round

Choose **Follow-on rounds**. Select an invitation list, a rank or score threshold, or individual entrants. Check each code against the opening results. Later rounds can select entrants from an earlier stage.

![A written final follows the mixed semi-final. One mark is still missing.](docs/images/proofround.png)

- For written papers enter per-question marks or one total. For multiple choice, integers or a mixture, enter the answers against a key. Record absences and withdrawals separately.
- Type or paste a block, or export and fill in the CSV. A missing value is unfinished. A dot records a deliberate blank. Zero is an entered value.
- Choose **Save marks**. Confirm earlier results first. Reconcile changed eligibility before locking the round. Reopening requires a reason.

**Try it.** Choose **Explore follow-on rounds**. Enter 4 in the unfinished final row. The total is 16.5 out of 20. Check the linked scores in Round analysis.

## Scan a later round

For a follow-on paper with machine-readable answers, open **Import & scan** in that round. Create a linked scan project and print its personalised pages. This gives each invited candidate a link back to the original project.

1. Use the linked project for this paper only. Collect and scan its pages in **Scan inbox**. Resolve flags, enter any human-awarded marks and confirm the results.
2. Reopen the original event. In **Follow-on rounds → Import & scan**, choose **Find local projects** or select an exported linked project. Use the original opening project so the participant links still match.
3. Check the proposed responses and any conflicts. Apply the transfer once. Return to the marksheet to enter other scores or account for absences. Confirm the round separately.

Do not rely on matching names. If a link, candidate or question format has changed, check the source and the destination before making any corrections. Keep linked projects until the transfer has been checked and backed up.

## Compare linked results

Open **Follow-on rounds → Round analysis**. Choose the earlier stage, then filter by paper or group. Start with participation. The denominator for attendance can differ from the number of people with two complete scores.

![Compare the same candidates on two papers with different maxima.](docs/images/progress.png)

- **Matched scores** compare only people with scores in both stages. Read the change in percentage points. A change from 70% to 80% is ten percentage points.
- Select a score band or a candidate to see who contributed. Review the question breakdown, awarded zeroes and blanks. Ranks are relative to the candidates in that round.
- Use the aggregate staff PDF for a summary. Export individual rows only when needed and restrict access to them.

**Interpret with care.** Qualifiers are a selected group. Paper difficulty can change between rounds. A percentage change alone cannot show how much a pupil learned.

## Proofread names before confirming

Open **Awards & rounds → Proofread names** or choose **Compare names with scans** when confirming. This list shows scored scripts only. Finish pending checks in **Review**.

![Both rows say Zoe Lake. On page 12 the scan and register show Zoë Lake.](docs/images/proof.png)

1. Choose **Missing names**, **Repeated names** or **Differs from register**. Use **Without a register name** for unmatched scripts and **Awards or invites** for recipients.
2. Search either spelling, the code, paper, PDF or page. Sort by name, paper or source. Select the scan to enlarge it. Here the scan confirms the accent on page 12. Leave page 11 unchanged.
3. For a correction, choose **Review** and edit the name. Use **Edit details** if needed. Verify the pupil code and email before saving. **Save review** returns to the list and highlights the corrected row. Use **Back to names** to return without saving.
4. Recheck **All results**. A correction can reopen confirmed results. Confirm again before issuing new documents.

> Repeats can span papers or belong to different pupils. The check ignores case, spacing, hyphens, apostrophes and full stops. It preserves accents and never changes a name.

## Score teams and design documents

If the event includes a team competition, add a house or team field before printing. In **House standings → Scoring rules**, select the field for each paper.

1. Add all scores or use the mean or top N per group on each paper. Including ties can count more than N scores. Points per entry reward participation.
2. Choose **Use certificates only** or add certificate points to the other rules. Set points for each award. Extra printed copies have no effect. Top N affects marks only. Counted entrants keep their certificate and entry points.
3. Weight each paper. Use 1 for the full contribution, 0.5 for half and 0 to omit it. Choose **Apply rules** and inspect the totals. Check missing groups and ties. **Export CSV** saves the standings. **Breakdown CSV** shows the calculation.

Team rules leave individual scores and awards unchanged.

### Design personal documents

Use **Documents** to choose a pupil and preview changes. The preview can illustrate a selected award even when that pupil did not earn it. The actual release follows the confirmed rules.

- **Score report.** Set the distribution chart threshold. The cut-off rounds up and includes tied ranks. Choose 0% for none or 100% for everyone.
- **Certificate.** Check award wording, colours, date and signers. Edit the defaults for all certificates or choose a specific award and paper.
- **Invitation.** Add the real date, time, venue, reply contact and deadline. Check the instructions for that round. Each paper and round can have different details.
- **Upload background.** Choose a PDF page, PNG or JPEG under 36 MB. Recognised form fields become movable text. Position text boxes and insert fields such as `{{name}}`, `{{score}}`, `{{award}}`, `{{round}}` or `{{field.House}}`.

> Check long names, ties and pupils without awards in the preview. Keep real pupil information out of background artwork. **Export preset** lets you reuse designs and event details.

## Design printable materials

Use **Documents** for standard designs. In **Design studio**, choose a starter for a certificate, letter, list or other staff material. Select the paper and award scope before deciding which pupils to preview.

![Start from a layout, then check the actual PDF with a candidate’s details.](docs/images/studio.png)

1. Select a block and move it with the pointer or arrow keys. Edit text and insert fields. Check the longest name, dates and letter spacing.
2. Preview the PDF and resolve fitting or missing-field warnings. Drafts and staff lists need different handling from confirmed pupil documents.
3. Save the design with the project. For reuse, export the design file. Check text and uploaded artwork for private information before moving it.

In presentation mode check the privacy settings before displaying names. Keep the operator screen away from pupils.

## Confirm and print

In **Awards & rounds**, check the paper totals, exclusions, awards and invitations. Choose **Confirm results**. Confirmation sends nothing.

### Prepare a packet for each pupil

1. In **Print & email**, select score reports, marked scripts, certificates and invitations as needed. Only eligible pupils receive awards or invitations. Marked scripts include the scan and reviewed responses.
2. Filter by paper, award or round. Check the selection, missing or shared names and event details. Use the eye button to preview a pupil’s final PDF.
3. Set **Packet order** by paper and rank, by name or by a group such as form. **Print checklist CSV** follows this order. Use the script references to distinguish pupils with the same name.
4. Choose **Save combined PDF** or **Separate PDFs in ZIP**. Print single-sided for mixed page counts or orientations. Keep each pupil’s pages together.

### Check the print run

In the completed science quiz, choose score reports and certificates only. Expect four reports and three certificates. The fourth pupil receives a report without a certificate.

Count pupils and documents separately. A pupil may have several documents and a single report may span more than one page. If the selection is empty, check which document types you chose, who qualifies and whether the filters or unticked pupils exclude everyone.

Open a final PDF for a pupil with a long name and one with several documents. Check the event details, names and page breaks. For a combined PDF, print at actual size. For separate PDFs, extract the ZIP first.

> Use the checklist to mark each packet as checked and handed out. It contains pupil names. Keep it with the authorised organisers. If you amend any results, confirm again and replace the old packets and checklist.

## Generate email addresses

A register is optional. **Print & email → Email → Generate addresses** fills missing recipients from checked pupil names. Existing addresses stay in place. You can export offline drafts before considering live mail.

### Set the address rule

Enter the domain without the @ sign, for example `example.org`. The default pattern is `{initial}{surname}_{form}{yy}`. For Alex Taylor, form 7B, joined 2025, the suggestion is `ataylor_b25@example.org`.

| Tag | What the rule uses |
| --- | --- |
| `{initial}`, `{first}`, `{surname}` | First initial, first name or surname |
| `{form}`, `{group}` | A single form letter or the complete group value |
| `{yy}`, `{year}` | Last two digits or all four digits of the joining year |
| `{code}` | Printed pupil code, when present |

1. Select the form field and enter a joining year for each paper or map a field on the sheet. Use the actual year of entry. A pupil joining late may have a different year.
2. A teaching set can contain several forms. If a form letter is unavailable, supply it in the preview. For future sheets, **Papers & keys → Pupil fields → Add form letters** creates editable A–E choices before printing.
3. Set surname order and hyphen options. Choose **Preview addresses**. Check compound surnames, punctuation, duplicates, pupils with common names and any other exceptions. Correct the details or override an address. Verify recipients against your organisation’s records and then apply. Repeated or unresolved addresses stay blank.
4. Applying the rule covers all valid addresses across all papers, including filtered rows. It sends nothing. The project saves the pattern and field settings. Generated addresses and overrides last for this visit to **Print & email**. Save drafts before leaving if you need to keep them.

> A plausible address can belong to another person. Resolve every exception before sending results. Skip anyone you cannot verify.

## Prepare email drafts

Use **Print & email → Email**. Demo projects can create unsent drafts. They cannot use live email. For a rehearsal use only fictional records and inspect the files offline.

### Prepare and inspect the files

1. Check the selected pupils and documents. Enter the sender address or leave it blank for drafts. Personalise the subject and body with `{{name}}`, `{{paper}}`, `{{rank}}`, `{{score}}`, `{{maximum}}`, `{{award}}` and `{{rounds}}`.
2. Check missing or shared names and addresses. A shared address can belong to another pupil elsewhere in the register, even one without a score. Preview each message and **View attachment**.
3. Correct or deselect invalid recipients. Save the ZIP of unsent `.eml` files and the **Draft checklist CSV**. Fill any blank recipient in a compatible mail client. Some clients open these files read-only.
4. Verify the recipient and personal PDF together before using your approved process. Withhold results from unverified addresses.

### Try a draft in the demo

In the completed science quiz, confirm results and include score reports. Under **Generate addresses**, use `example.org`, the default pattern, the form field and 2025 for the year joined. Check that the preview gives Kim Vale `kvale_a25@example.org`. These addresses are fictional. Use the files to check the contents offline.

### Keep track of the batch

Choose the packet order and record each check against the script reference. Recreate the draft ZIP and checklist together if you change the selected pupils, order, addresses or documents. Protect these files as carefully as the results themselves.

> The draft ZIP includes all selected pupils, even those previously accepted by a mail server. Check the delivery record to avoid duplicates.

## Check direct email delivery

Direct sending is optional and requires the desktop app. You can run the entire event with printed packets or offline drafts. For real recipients, use only a service and sender address approved by your organisation.

### Before connecting

1. Ask IT for permission to send from the chosen address, the SMTP host, port and authentication method. Confirm that the service permits SMTP access.
2. In **Print & email → Email**, choose **STARTTLS required**, typically on port 587, or **TLS on connect**, typically on port 465. Use an app password, a current SMTP OAuth access token or an authorised relay. AutoMark has no interactive Microsoft or Google sign-in.
3. **Check connection** contacts the server without sending email. Keep credentials private. They stay in memory while this page is open.

### Before releasing results

Check each recipient, subject and attachment. Direct sending blocks missing, invalid, example and shared addresses. Verify any exception against the original records before proceeding. Check the final recipient list and use your organisation’s approval process. Each pupil receives a separate message and personal PDF.

### If delivery stops

**Delivery record** shows server acceptance times. An accepted message can still fail to reach an inbox. The record excludes offline drafts and any mail sent from another application.

Check the server log before retrying, especially after an interrupted send or failed local save. AutoMark normally skips previously accepted scripts. **Include previously accepted messages** can send them again. Check each affected pupil before using it.

> An edit cannot withdraw a message already accepted by the server. If information goes to the wrong address, follow your organisation’s incident procedure immediately.

## Save, share and recover

Applied edits and approved scripts save to your Windows profile. Check the save indicator in the header. Use **Export project** or **Ctrl+S** to make a portable backup before a major change or handover. Keep the original PDFs separately.

| File | What travels with it |
| --- | --- |
| `.amproj` | Settings, keys, designs, register, scans, edits, decisions, activity and delivery records |
| `.ampreset` | Competition settings, keys, layouts, scoring, rules and artwork without the register or scripts |
| `.pdf` | Printed masters, incoming scans or finished personal documents |
| `.csv` | Register, rankings, question data, checklists or follow-on lists for spreadsheet software |

### Recover a recent edit

Use **Overview → Activity** to search the log and **Export CSV** for the matching entries. It can contain pupil details. **Undo last edit** and **Redo edit** cover up to 20 recent eligible edits in this session. A new edit after undo clears the redo list.

Closing the project, updating the register, confirming or reopening results and recording mail delivery clear the undo history. The activity log stays in the project. Undo cannot recall sent messages.

### Work with another organiser

Use **Open project** to import a local copy. Edits leave the original archive untouched. Agree who has the current copy, export a new version after marking and pass that on. There is no live synchronisation or automatic merging.

The installer and portable ZIP share the local library on the same Windows account. Projects normally live under `%APPDATA%\AutoMark Community`. Removing a local copy leaves exported files in place. Uninstalling keeps the library.

> Projects and presets are unencrypted. Store them on approved storage with appropriate access controls. Apply your retention policy to originals, working copies, backups and exports. Keep pupil information and credentials out of source control.

## Restore a project safely

In **Backups & history**, compare the current project with a recovery point. Use **Restore as copy** to inspect earlier marks without overwriting the active project.

![Choose a recovery point and read the differences before restoring.](docs/images/backup.png)

**Portable backup.** Use an encrypted `.amsecure` copy for sensitive records. Keep the passphrase in a separate approved place. There is no password reset. A regular `.amproj` and files exported for staff are readable without a password.

**Folder backup.** Choose an approved folder, confirm the interval and retention policy, and verify the latest copy. Unlock protected backups when you reopen a project. Disconnecting leaves previously written files in place.

**Moving from 1.4.** Choose **Earlier projects** or open an exported file. Version 2.0 saves a new copy in its own library. Keep older backups because earlier versions cannot read the new project format.

## Work with the keyboard

Open **Settings** for colour theme, contrast, motion, density, zoom and the side panel. Choose **Quick guide** or press **?** in a project for help with the current screen.

![Choose the appearance and shortcuts for this computer.](docs/images/settings.png)

**Ctrl+K** searches actions and candidates. Try a name, a candidate code with a leading # or a page number. **Ctrl+S** exports a project copy. Save the current editor first.

The default shortcuts include **Alt+M** for Mark entry, **Alt+R** to resume, **Alt+F** for focus mode and **Alt+T** for a table view. Adjust or disable them in Settings.

**Table view** lets you sort, rearrange, pin or hide columns. It uses the rows currently displayed. For all candidates, use the full export on the relevant results page.

## Resolve common problems

### The save indicator shows a failure

Keep the project open. Recent changes may exist only in memory. Choose **Retry save**. If saving fails again, export a backup to a writable approved folder before closing. Check free space and access permissions. Portable projects have a 768 MiB limit, including settings and scans. For a large event, plan separate projects for complete cohorts before scanning.

### A paper is wrong or nearly every answer is flagged

Compare the printed layout with the project or preset. Check all four corners and both strips. Rescan at 150–300 dpi in greyscale. A photocopied named sheet repeats its code. Check the original before excluding a page.

### A name or address conflicts

Open **Review → Edit details**. Compare the scan with the original records. Correct the details, use **Change match** to pick the right person or unlink the pupil code and email. Check any remaining fields before approving. Never identify a pupil from a name alone.

### Confirmation or export is unavailable

Resolve pending reviews and incomplete imports. Inspect repeated pages and pupil codes in **Scan inbox**. Check **Script counts**, then **Awards & rounds → Proofread names**. After confirming, check document types, eligibility and filters if no packets appear.

### A result changes after release

Check affected scripts, award boundaries and invitations. Confirm again, replace documents and check the delivery record before arranging corrections. Old exports and accepted messages remain unchanged.

> For help while marking, press **?** for the quick guide. Use **Ctrl+K** to find tools and scripts. Press **Ctrl** with **+** or **−** to zoom the desktop app. **Ctrl+0** resets the zoom.

## Build and test the app

AutoMark Community uses Electron, React and TypeScript. Use Node.js 22.12 or later and npm. From the source folder, install the pinned packages and the local desktop runtime.

```sh
npm ci --ignore-scripts
npx install-electron
node tools/reader-weights.mjs
npm test
npm start
```

Use `npm run dev` for the browser renderer on loopback. Browser development uses separate storage and has no desktop SMTP bridge. Use fictional data. Run `npm run typecheck` and `npm run format:check` before sharing changes. After building, run `npm run check:desktop`, `npm run check:proof`, `npm run check:library`, `npm run check:results` and `npm run check:fallback` for the demo, corrections, save recovery, staff exports and offline reading. The mail test uses OpenSSL and a local test server.

### Build Windows distributions

Use a clean working tree. Install Python 3.11 or later and an NSIS build with amd64-unicode target support for the installer. To build the guide, use `npx playwright install chromium` or set `CHROMIUM` to a compatible executable.

```sh
npm run guide
npm run package:win
python tools/distribute.py --installer
```

Packaging checks the Windows x64 Electron runtime against its pinned checksum. To use a local runtime ZIP, set `ELECTRON_ZIP` to its path. Find the source archive, portable ZIP, installer and checksums in `release`. For source alone, run `node tools/notices.mjs` and `python tools/distribute.py --only source`. Inspect the files and keep distributions private. The executables are unsigned. The native reader uses Microsoft Visual C++ x64 runtime libraries. If they are missing, the app tries local WebAssembly. Manual entry remains available.

### Licence and resources

Original code and documentation use the MIT licence in `LICENSE`. Keep `THIRD-PARTY-NOTICES.txt` and the supplied licence files with distributions. The readers include Microsoft TrOCR weights converted to ONNX by Xenova and two specialist models. See `tools/training/README.md` for sources, training, limitations and evaluation. The weight check covers four ONNX files and the vocabulary.
