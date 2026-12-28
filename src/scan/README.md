# Answer sheets and optical reading

`makeSheets` prints one A4 page per copy. A mixed run can contain different papers from the same project. Leave `marks` and `faint` unset for real copies. They draw simulated pencil marks for test PDFs. Omit a choice from `student.fields` to leave it available for the pupil to shade.

## Keeping printed sheets readable

- `layout.ts` defines the geometry in points from the top left. The PDF writer, reader and review crops all use that geometry. The public `layout` function returns fractions of the upright page.
- `sheets.ts` draws a reusable vector background for each paper. Only the two code strips, pupil details and optional simulated marks change between copies of the same paper.
- `routing.ts` includes the paper ID, printed code, question and option counts, and ordered field definitions in the layout tag. Changing an answer key or scoring rule leaves the tag intact. Changes to teaching instructions still require reprinting when pupils need to see them.
- Each strip carries a direction marker, a 32-bit layout tag, the format version, a 20-bit candidate number and a CRC-16 checksum. Zero means an unpersonalised copy. The strips detect accidental damage and mix-ups. They provide no authentication or confidentiality. Keep each scan batch with its original project and register.
- Before changing any physical coordinates, check compatibility with earlier forms. A breaking geometry change needs a distinct format version and an explicit choice of reader for each version.

## From scan to review

1. `registration.ts` finds filled squares, checks the surrounding margins, and compares the two strips. It corrects flat scans with a canvas transform where available and uses a projective transform for perspective. When a square is missing or visibly clipped, the reader retains the original image for manual transcription. Even a narrow crop can move the estimated centres enough to affect a partial response.
2. `read.ts` estimates local paper brightness, checks each printed ring and measures ink inside it. A wider window catches small dots and off-centre strokes for review only. All sensitivity settings use the same provisional answer threshold. They control how often a weak or partial mark enters review. A conflicting response to a single-answer question still enters review in every setting.
3. `readSheet` returns the page, provisional responses, ink measurements and any issues. The answer array and issue question indices start at zero. A missing or conflicting paper code leaves the assignment empty. A manual paper selection keeps any warning for the reviewer.
4. `../core/batch.ts` matches candidate numbers against the register. Unmatched text is transcribed from the scan. The scan stage only detects writing. In Rapid name entry, staff can opt into local name suggestions. The separate handwriting worker never infers email addresses or applies a name automatically.

## Regression tests

From the repository root, run `npx tsx --test tests/scan-pages.test.ts`. The tests render the generated PDF through PDF.js and pass only the resulting pixels to the reader. They cover mixed papers, rotated pages, low contrast, every supported question and option count, conflicting and damaged codes, cropped corners, independent pen strokes, and personalised sheets with and without a name field.

## Test scanner

The scanner check uses the real layout and patterns unrelated to the marking key. It prints a clearly labelled pair of sheets. Both strips carry a separate format version and an A or B identifier. Version 1 pupil codes and paper tags stay unchanged. Recognised test pages are rejected during ordinary ingestion and manual re-reading. The diagnostic uses the same optical worker, checks the paper tag, answers, choices and quality warnings, and discards the page images. A successful check only applies to the submitted pages. If both code strips are damaged the page can still need manual identification. Staff should keep the originals separate.
