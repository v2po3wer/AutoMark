# Local handwriting readers

The desktop app has its own inference files in `public/handwriting`. No Python environment, training data, online account or advance pupil register is needed to read a scan. The models do not update themselves from corrections. Project names, registers and scans never enter these training commands.

## What the readers do

| Setting | How it reads a name | When to use it |
| --- | --- | --- |
| Enhanced | Compares the compact name reader, the adapted TrOCR Base reader and Classic. Usually tries two views per reader. | Start here for handwriting. Processing takes longer and uses more memory. |
| Fast | Uses the compact name reader alone. | A slower computer or many block-capital names. |
| Classic (1.3) | Uses the earlier general-purpose TrOCR Small handwriting recogniser, keeping the original order of the readings. | Mixed-case printing or a second opinion, especially for accents. |

The compact recogniser has 327,918 parameters. It uses convolutions to turn the image into a sequence of character scores. Connectionist temporal classification (CTC) learns the sequence from the complete label, without boxes around letters. The output alphabet is A–Z, space, hyphen and straight apostrophe, plus the CTC blank. It cannot infer arbitrary accents, scripts or internal capitals. Both specialist readers produce capitals. Smart capitalisation formats suggestions in the interface. Check every spelling against the original and type corrections directly.

The larger reader keeps the image encoder from [Microsoft TrOCR Base handwritten](https://huggingface.co/microsoft/trocr-base-handwritten) frozen. Microsoft fine-tuned that model on the IAM handwriting dataset. AutoMark replaces its general text decoder with a new name-specific CTC head. The positional grid is resampled to 3 × 24 patches for wide name lines. The head combines information from three transformer levels with fine strokes from the first five blocks of the compact reader. It learns to predict the transcribed names. No list of permitted names or nearest-name matching is used.

The two name models share some features. They can agree on the same error. A review flag reflects weak letters, a missing or incomplete reading, disagreement or a lack of corroboration. Optional borderline checks widen the queue without another pass. Flags do not estimate the probability of a correct identity. No score threshold confirms a name or sends a message.

## Training material and limits

The [Handwriting Recognition v1 dataset](https://www.kaggle.com/datasets/landlord/handwriting-recognition) was uploaded by landlord in 2020. Its publisher describes first-name and surname fields collected through charity projects and labels the dataset [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The listing provides no reliable writer identifiers or assurance that the writer and the named person are the same. Many labels use French spelling. This is a different population and format from a school competition.

The counts below refer to the files in the pinned archive. The preparation script removes form headings, invalid labels, explicit empty or unreadable entries and crops without adequate ink. It checks for identical normalised image bytes across the three splits in the order shown. There were no such exact repeats. A name can still occur more than once, and writers may overlap across splits.

| Original split | CSV rows | Retained name images | Use |
| --- | ---: | ---: | --- |
| Train | 330,961 | 327,789 | Optimisation and image feature calibration |
| Validation | 41,370 | 41,012 | Select checkpoints and evaluate proposed changes |
| Test | 41,370 | 40,984 | Final evaluation only |

The compact model sees handwriting with varying scale, tilt, slant, spacing, ink thickness and contrast. Some batches pair two separate training crops to practise full lines. The larger model uses 262,232 training lines formed from the 327,789 retained training images. The first 512 training lines calibrate a projection for its visual features. Mixed-case practice uses additional typeset examples rendered from shuffled training labels with the supplied Liberation fonts. No test labels supply synthetic training examples.

Treat all original material, transcriptions, feature arrays and checkpoints as sensitive. Use a private working directory with suitable access controls. Verify data rights and institutional requirements before training for a new purpose. Do not redistribute raw material or store working data with the app, in a project, or in version control. Remove it when evaluations are finished. The release includes the inference weights, code and aggregate evaluations. As with other learned models, no formal privacy guarantee is made about the weights.

## Reproducing the training run

The following example uses a POSIX shell in the source root, 64-bit Python 3.12 and CPU inference. Allow several hours, around 16 GiB of RAM and at least 12 GiB of free scratch space. Install the app dependencies first if you intend to run the line benchmark.

```sh
ROOT="$PWD"
T="$ROOT/tools/training"
mkdir -p .tmp/train-local
python -m venv .tmp/train-local/venv
. .tmp/train-local/venv/bin/activate
python -m pip install torch==2.9.1 --index-url https://download.pytorch.org/whl/cpu
python -m pip install -r "$T/requirements.txt"
cd .tmp/train-local
export OMP_NUM_THREADS=3 MKL_NUM_THREADS=3 OPENBLAS_NUM_THREADS=1 OMP_WAIT_POLICY=PASSIVE
```

The release training environment used Python 3.12.14, PyTorch 2.9.1+cpu, NumPy 2.2.6 and the other pinned packages. The seeds are fixed. Floating point details, font rasterisation, library builds and CPU features can change training results. Verify the distributed model bytes using the supplied checksums.

Obtain the original [version 1 ZIP](https://api.kaggle.com/v1/datasets/download/landlord/handwriting-recognition?dataset_version_number=1) and save it as `handwriting.zip` in the scratch directory. Obtain the quantised [TrOCR Base image encoder](https://huggingface.co/Xenova/trocr-base-handwritten/resolve/e301d1c4c4d4ece88f164518eb7aee07062eaca2/onnx/encoder_model_quantized.onnx) as `base.onnx`. This is the Base encoder from Xenova revision `e301d1c4c4d4ece88f164518eb7aee07062eaca2`, distinct from the existing Small model in the app. The scripts reject unexpected SHA-256 digests.

| Input | SHA-256 |
| --- | --- |
| handwriting.zip | `e775cb04116be0c669121ae0f7b2141489abe25902d2bc10c62e501ca69e4659` |
| base.onnx | `8689f7a6122816789922e2e4f1063646ab69396ad0d1144437bba95dcbab5c86` |

```sh
python "$T/prepare.py" handwriting.zip
python "$T/train.py" --bfloat
python "$T/mixed.py" best.pt --steps 1200 --bfloat --out mixed
python "$T/features.py" base.onnx --workers 2
```

The initial compact training runs for eight epochs. The extra adaptation writes a checkpoint every 400 steps. Compare validation accuracy on individual fields and paired lines against the original best checkpoint. Use the same selected compact weights for both specialist readers. You can omit `--bfloat` on processors without CPU BF16 support. The frozen feature pass may run concurrently with compact training after data preparation.

```sh
cp mixed-1200.pt compact.pt
python "$T/local.py" compact.pt
python "$T/typeset.py" base.onnx compact.pt --workers 2
python "$T/fusion.py" compact.pt --bfloat --epochs 8 --typeset --out fused
python "$T/export.py" compact.pt names.onnx
python "$T/export_large.py" base.onnx compact.pt fused.pt large-names.onnx
```

The large head fits the 262,232 handwriting lines and 16,384 typeset lines. It selects a checkpoint on 2,560 validation lines, giving extra weight to entries containing spaces. The exporters check graph validity, output dimensions and agreement with PyTorch. The large export includes the projection, the local feature branch and the character decoder, so it only needs the image tensor at inference.

To resume interrupted training, repeat `train.py` or `fusion.py` with `--resume` and the same inputs and options. Cache builders reuse completed chunks. Use a fresh directory after changing inputs or preprocessing. The local feature builder checks the compact checkpoint digest. A fresh training run should be evaluated separately before replacing any installed assets.

## Testing

The single-field test below measures an exact character sequence on all retained individual fields. It separately counts labels absent from the single-field training labels. A previously unseen whole label can still contain familiar components. This diagnostic uses a single view per specialist model, before the desktop filter that requires at least two words for a suggestion.

```sh
python "$T/benchmark_words.py" names.onnx large-names.onnx --workers 2 --split test
python "$T/lines.py" test 300 test-lines
python "$T/lines.py" test 300 test-scan --scan
```

The next commands use the **installed weights** under `public/handwriting`. To test a different pair, work in a separate source copy, install both exported files and update their entries in `checksums.json` there. Keep the two original Classic weights and vocabulary unchanged. Use the validation split while making changes. Freeze model choices and thresholds before evaluating the test split.

```sh
cd "$ROOT"
node tools/reader-weights.mjs
node --import tsx tools/evaluate-handwriting.mjs .tmp/train-local/test-lines
node --import tsx tools/evaluate-handwriting.mjs .tmp/train-local/test-scan
npm test
```

The paired benchmark compares all settings on the same labelled strips. Half are original fields containing multiple words. Half are synthetic pairs of different single-word images, with no attempt to identify the subjects. The second benchmark applies simulated rotation, blur, faint ink, noise and JPEG compression to these very same lines. Do not count those as 600 more independent examples.

A correct first suggestion must match the entire transcription after uppercasing. Spacing and punctuation count. Missing suggestions count as misses. The script also reports the top two, errors inside and outside the review queue, the adapted model alone and a comparison with that model removed. It uses the desktop decoding and decision code, Node canvas resizing and ONNX Runtime for CPU. Device-specific image resizing or arithmetic can occasionally change an output. None of these tests measure recognition accuracy on actual pupils in a school.

For licences covering the TrOCR weights, runtime and fonts, see the third-party notices in the source root.

## Release evaluation for 1.4.0

The compact model uses the best original checkpoint from epoch 8 of 8 with 1,200 mixed updates. We compared the original with three mixed checkpoints using validation data only. Fields and Pairs count exact greedy predictions on 4,096 fields and 2,048 pairs. The others count exact first suggestions from both compact views on 600 lines, 600 degraded copies, a 150-sheet subset and 20 printed development examples.

| Mixed updates | Fields | Pairs | Lines | Degraded | Sheets | Printed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 3399 | 1410 | 333 | 331 | 83 | 0 |
| 400 | 3344 | 1352 | 317 | 322 | 79 | 19 |
| 800 | 3338 | 1363 | 316 | 333 | 74 | 19 |
| 1200 | 3361 | 1374 | 325 | 335 | 75 | 19 |

We weighted the fractions in column order by 10%, 20%, 25%, 25%, 15% and 5%. Ties favoured fewer unflagged errors, then fewer updates. The combined score ranks models only. These validation sets overlap. The printed development cases and full-page templates are excluded from this source package.

The larger reader uses epoch 1 of 8. Its selection rule counts all exact matches on 2,560 validation lines and adds a second point for each correct line containing a space. We fixed the two exports and the review rules before running the held-out tests.

### Review flags

For Enhanced with two passes, the standard review queue flags a spelling if fewer than two readers agree, there are fewer than three matching observations, or the second strongest matching observation scores below 0.93. The readers score the characters or tokens they emit. Each observation uses 0.65 times the geometric mean of those scores plus 0.35 times their minimum. Disagreement between retained alternatives, missing results and incomplete checks also trigger review. The optional borderline queue adds weaker cases, using four matches and a threshold of 0.96. These figures are internal evidence scores, not calibrated probabilities.

On validation we compared this rule with the recovered thresholds. The stricter setting added 21 priority checks and found 5 more errors on 600 lines. On degraded copies it added 23 checks and found 7 more. On the 150 full sheets it added 8 checks and found 4 more. First suggestions, alternatives and the combined review queue were unchanged. We retained the individual reader and single-pass settings.

### Held-out fields

One view per field, direct decoding in Python with ONNX Runtime on CPU. The label comparison uses normalised spellings. The seen and unseen split depends on the presence of that exact label in the training fields. It says nothing about whether a particular person wrote another field. The rows are overlapping views of the same data. The test focuses on fields with 2 to 20 characters using A–Z, spaces, apostrophes and hyphens. It does not measure accented spellings.

| Fields | Count | Compact | Large | Both correct |
| --- | ---: | ---: | ---: | ---: |
| All | 40,984 | 33,754 | 34,388 | 32,634 |
| Label seen | 31,979 | 28,318 | 28,849 | 27,559 |
| Label unseen | 9,005 | 5,436 | 5,539 | 5,075 |
| One word | 39,851 | 33,137 | 33,821 | 32,107 |
| Multiple words | 1,133 | 617 | 567 | 527 |

### Whole-line suggestions

The application evaluation uses the desktop decision logic, two passes per reader and smart capitalisation, with case ignored for scoring. After normalisation, all letters, punctuation and word boundaries must match. Either counts the first two distinct options. Empty counts lines with no suggestion. Missed counts first-choice errors left outside the standard review flags. Extra checks and extra errors show the additional work and errors found when borderline readings are included.

The line test uses 900 of the 40,984 held-out fields. The simulated scans reuse the same 600 lines. The 150 full sheets use the first 150 lines. These groups overlap. Half of each group are naturally multiword fields. The other half join two separate images. The full-sheet trial includes optical alignment and field extraction before scoring. The comparisons labelled Large alone and Without large are diagnostic combinations. They are unavailable as separate controls.

#### Original and joined images

| Reader | First | Either | Empty | Flags | Missed | Extra checks | Extra errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Enhanced | 361/600 | 390 | 38 | 386 | 14 | 33 | 3 |
| Enhanced, multiword | 167/300 | 181 | 38 | 179 | 3 | 15 | 0 |
| Enhanced, joined | 194/300 | 209 | 0 | 207 | 11 | 18 | 3 |
| Fast | 335/600 | 361 | 49 | 359 | 24 | 85 | 16 |
| Classic | 123/600 | 159 | 96 | 594 | 0 | 5 | 0 |
| Large alone | 343/600 | 362 | 55 | 333 | 22 | 108 | 19 |
| Without large | 339/600 | 369 | 41 | 509 | 1 | 60 | 1 |

#### Simulated scans

| Reader | First | Either | Empty | Flags | Missed | Extra checks | Extra errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Enhanced | 358/600 | 394 | 44 | 370 | 12 | 41 | 2 |
| Enhanced, multiword | 173/300 | 186 | 44 | 180 | 2 | 17 | 0 |
| Enhanced, joined | 185/300 | 208 | 0 | 190 | 10 | 24 | 2 |
| Fast | 343/600 | 366 | 57 | 374 | 13 | 74 | 7 |
| Classic | 110/600 | 140 | 99 | 592 | 0 | 7 | 0 |
| Large alone | 337/600 | 361 | 68 | 363 | 20 | 102 | 15 |
| Without large | 348/600 | 370 | 46 | 519 | 1 | 39 | 0 |

#### Full sheets

| Reader | First | Either | Empty | Flags | Missed | Extra checks | Extra errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Enhanced | 90/150 | 98 | 7 | 119 | 5 | 5 | 4 |
| Enhanced, multiword | 44/75 | 47 | 7 | 55 | 2 | 3 | 2 |
| Enhanced, joined | 46/75 | 51 | 0 | 64 | 3 | 2 | 2 |
| Fast | 81/150 | 89 | 13 | 109 | 2 | 11 | 1 |
| Classic | 24/150 | 31 | 21 | 149 | 0 | 1 | 0 |
| Large alone | 82/150 | 85 | 14 | 99 | 7 | 17 | 5 |
| Without large | 82/150 | 91 | 7 | 138 | 0 | 4 | 0 |

The two specialist weight files are verified against the SHA-256 values in `public/handwriting/checksums.json`. The two specialist readers share a feature extractor, so agreement does not guarantee a correct spelling. Always compare the suggested name with the original sheet.
