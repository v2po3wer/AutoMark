/** Collect notices for the packages, models, fonts and PDF resources shipped with AutoMark. */
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

async function read(path) {
  const text = await readFile(path, 'utf8')
  if (!text.trim()) throw new Error('Empty notice input ' + path)
  return text
}
const { packages } = JSON.parse(await read('package-lock.json'))
const blocks = [
  'AutoMark · Third-party notices',
  'The Windows runtime includes Electron and Chromium. Their notices are in LICENSE and LICENSES.chromium.html beside AutoMark.exe.',
]
function license(name, text) {
  blocks.push('='.repeat(72) + '\n' + name + '\n' + '='.repeat(72) + '\n\n' + text.trim())
}
// The web bundle and the Windows CPU binding use the same upstream notices.
// The latter is a devDependency copied into the Windows package explicitly.
const ort = ['onnxruntime-common', 'onnxruntime-web', 'onnxruntime-node']
const ortVersion = '1.22.0'
for (const name of ort) {
  if (packages['node_modules/' + name]?.version !== ortVersion)
    throw new Error('Review the bundled ONNX Runtime notices for ' + name)
}
for (const [path, pkg] of Object.entries(packages)) {
  if (!path || pkg.dev || pkg.optional || path.includes('@types/') || path.endsWith('/csstype')) continue
  const name = path.split('node_modules/').at(-1)
  if (ort.includes(name)) {
    if (pkg.version !== ortVersion) throw new Error('Review ONNX Runtime notices for ' + path)
    continue
  }
  const files = (await readdir(path))
    .filter((f) => /^(licen[cs]e|notice|copyrightnotice|ofl)\b/i.test(f))
    .sort()
  const contents = await Promise.all(files.map((f) => read(join(path, f))))
  if (name === 'pako') {
    // The package's root LICENSE contains only the MIT half of MIT AND Zlib.
    const source = await read(join(path, 'lib/zlib/inflate.js'))
    const notice = source
      .split(/\r?\n\r?\n/)
      .find((part) => part.includes('Jean-loup Gailly') && part.includes('source distribution.'))
    if (!contents.length || !notice) throw new Error('Review pako MIT and Zlib notices')
    contents.push(notice.replace(/^\/\/ ?/gm, ''))
  }
  if (name === 'guid-typescript') {
    contents.push(await read('docs/guid-typescript-LICENSE.txt'))
  }
  if (name === '@pdf-lib/fontkit') {
    contents.push(
      `The fork by Andrew Dillon credits Devon Govett and uses the MIT licence.
The same licence covers the following components in the PDF libraries.

Node.js string decoder in @pdf-lib/fontkit
Copyright Joyent, Inc. and other Node contributors.

base64-arraybuffer in pdf-lib, @pdf-lib/fontkit and @pdf-lib/standard-fonts
Copyright (c) 2012 Niklas von Hertzen

PDFKit SVG path code adapted for pdf-lib by Jeremy Messenger
Copyright (c) 2014 Devon Govett

` + (await read('docs/fontkit-LICENSE.txt'))
    )
  }
  if (!contents.length) throw new Error('Review notices for ' + name)
  if (name === 'pdfjs-dist') {
    contents.unshift(`PDF.js and the following components are covered by the Apache License, Version 2.0.

PDF.js
Copyright 2024 Mozilla Foundation

PDF.js stream decoders ported to TypeScript in pdf-lib, including the XPDF flate implementation
Copyright 2012 Mozilla Foundation
Copyright 1996-2003 Glyph & Cog, LLC

Brotli code in @pdf-lib/fontkit
Copyright 2013 Google Inc. All Rights Reserved.`)
  }
  license(name + ' ' + pkg.version + ' · ' + pkg.license, contents.join('\n\n'))
}
license(
  'Classic · Microsoft TrOCR Small handwritten · ONNX conversion by Xenova',
  `https://huggingface.co/microsoft/trocr-small-handwritten
https://huggingface.co/Xenova/trocr-small-handwritten/tree/02bea33ca09a70e2e2d91140a7e6e1a729606a5b
The Xenova model card lists the MIT licence. Classic uses the quantized encoder and merged decoder, with token strings extracted from tokenizer.json.

` + (await read('docs/trocr-LICENSE.txt'))
)
license(
  'Microsoft TrOCR Base handwritten vision encoder · ONNX conversion by Xenova',
  `https://huggingface.co/microsoft/trocr-base-handwritten
https://huggingface.co/Xenova/trocr-base-handwritten/tree/e301d1c4c4d4ece88f164518eb7aee07062eaca2
The Microsoft model card lists the MIT licence. AutoMark adapts the positional grid of the quantized image encoder and uses its own CTC name decoder.

` + (await read('docs/trocr-LICENSE.txt'))
)
license(
  'AutoMark handwritten name recognisers · training data',
  `AutoMark's compact and large name recognisers use the training split of Handwriting Recognition, version 1 (landlord, 2020).
https://www.kaggle.com/datasets/landlord/handwriting-recognition
The publisher lists the dataset under CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/
The training tools also render typeset examples from training labels using Liberation fonts.
Training images and transcription lists are excluded from the application.`
)
license(
  'ONNX Runtime Node and Web · ' + ortVersion + ' · MIT',
  ort.join(', ') +
    '\nhttps://github.com/microsoft/onnxruntime/tree/v' +
    ortVersion +
    '\n\n' +
    (await read('docs/onnxruntime-LICENSE.txt'))
)
license('ONNX Runtime third-party notices', await read('docs/onnxruntime-notices.txt'))
license('Liberation Serif and Liberation Sans', await read('src/assets/fonts/LICENSE.txt'))
const pdfResources = {
  cmaps: ['LICENSE'],
  standard_fonts: ['LICENSE_FOXIT', 'LICENSE_LIBERATION'],
  wasm: [
    'LICENSE_JBIG2',
    'LICENSE_OPENJPEG',
    'LICENSE_PDFJS_JBIG2',
    'LICENSE_PDFJS_OPENJPEG',
    'LICENSE_PDFJS_QCMS',
    'LICENSE_QCMS',
  ],
}
for (const [folder, required] of Object.entries(pdfResources)) {
  const base = join('node_modules/pdfjs-dist', folder)
  const files = (await readdir(base)).filter((file) => file.startsWith('LICENSE')).sort()
  for (const file of required) {
    if (!files.includes(file)) throw new Error('Missing PDF.js notice ' + join(base, file))
  }
  for (const file of files) license('PDF.js / ' + folder + ' / ' + file, await read(join(base, file)))
}
await writeFile('THIRD-PARTY-NOTICES.txt', blocks.join('\n\n').replace(/\r?\n/g, '\r\n') + '\r\n')
console.log('Collected ' + (blocks.length - 2) + ' licence records.')
