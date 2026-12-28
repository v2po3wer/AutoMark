/** Build a self-contained offline guide and its A4 print edition from README.md. */
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { marked } from 'marked'
import { chromium } from 'playwright'
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
const get = (path) => readFile(path, 'utf8')
const uri = async (path, mime) => 'data:' + mime + ';base64,' + (await readFile(path)).toString('base64')
const icon = await uri('public/icon.svg', 'image/svg+xml')
const inter = await uri(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'font/woff2'
)
const license = await get('node_modules/@fontsource-variable/inter/LICENSE')
const { version } = JSON.parse(await get('package.json'))
const md = (await get('README.md')).trim().split(/\r?\n(?=## )/)
const logo = '<span class="branding"><img src="' + icon + '" alt="">AutoMark</span>'
const pad = (n) => String(n).padStart(2, '0')
const nav = [],
  parts = []
for (const [i, page] of md.entries()) {
  const id = 'section-' + (i + 1),
    n = pad(i + 1)
  const title = page
    .split('\n')[0]
    .replace(/^##?\s*/, '')
    .trim()
  nav.push('<a class="step" href="#' + id + '"><i>' + n + '</i>' + title + '</a>')
  let body = marked.parse(page)
  body = body.replace(/<p>((?:<img [^>]+>\s*)+)<\/p>/g, (_, images) => {
    const shots = [...images.matchAll(/<img src="([^"]+)" alt="([^"]*)">/g)]
    return (
      '<figure class="' +
      (shots.length > 1 ? 'multi' : '') +
      '">' +
      shots
        .map(
          ([img, , alt]) =>
            '<button type="button" aria-label="Enlarge image">' + img + '<span>' + alt + '</span></button>'
        )
        .join('') +
      '</figure>'
    )
  })
  for (const [, source] of body.matchAll(/<img src="(docs\/images\/[^"]+.png)"/g)) {
    body = body.replace(source, await uri(source, 'image/png'))
  }
  parts.push(
    '<section id="' +
      id +
      '"><header>' +
      logo +
      '<span>Staff guide &nbsp; / &nbsp; ' +
      n +
      '</span></header><div class="copy">' +
      body +
      '</div>' +
      '<footer><span>Community edition &nbsp; · &nbsp; Windows x64 &nbsp; · &nbsp; ' +
      version +
      '</span><b>' +
      n +
      ' &nbsp; / &nbsp; ' +
      pad(md.length) +
      '</b></footer></section>'
  )
}
const css = await get('tools/guide.css')
const markup =
  '<!doctype html><html lang="en-GB"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="author" content="AutoMark">' +
  '<title>AutoMark for Windows · Community guide</title><link rel="icon" href="' +
  icon +
  '">' +
  '<!-- Font licence for Inter\n' +
  license.replaceAll('--', '- -') +
  '-->' +
  '<style>@font-face{font-family:Inter;font-weight:100 900;src:url(' +
  inter +
  ') format("woff2")}\n' +
  css +
  '</style></head>' +
  '<body><main><nav aria-label="Contents">' +
  logo +
  '<p>Staff guide &nbsp; · &nbsp; Community edition</p>' +
  nav.join('') +
  '</nav><article>' +
  parts.join('') +
  '</article></main>' +
  '<dialog aria-label="Enlarged image"><img alt=""></dialog><script>' +
  'const d=document.querySelector("dialog"),im=d.querySelector("img");d.onclick=()=>d.close();' +
  'for(const b of document.querySelectorAll("figure button")) b.onclick=()=>{const src=b.querySelector("img");im.src=src.src;im.alt=src.alt;d.showModal()};' +
  'const steps=[...document.querySelectorAll("a.step")];function highlight(){const idx=[...document.querySelectorAll("section")].findLastIndex(s=>s.getBoundingClientRect().top<=100);steps.forEach((s,i)=>s.classList.toggle("active",i===Math.max(0,idx)))};highlight();window.addEventListener("scroll",highlight)' +
  '</script></body></html>'
await mkdir('release', { recursive: true })
const html = resolve('release/README.html')
await writeFile(html, markup)
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, headless: true })
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 940 } })
  await p.setContent(await get(html))
  await p.evaluate(() => document.fonts.ready)
  const pictures = await p
    .locator('figure img')
    .evaluateAll((imgs) => imgs.map((im) => [im.naturalWidth, im.naturalHeight]))
  assert.ok(pictures.every(([w, h]) => w > 600 && h > 500))
  if (pictures.length) {
    await p.locator('figure button').first().click()
    assert.ok(await p.locator('dialog').isVisible())
    await p.keyboard.press('Escape')
  }
  await p.setViewportSize({ width: 390, height: 844 })
  const spill = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  console.log('Mobile overflow', spill)
  await p.setViewportSize({ width: 1280, height: 900 })
  await p.emulateMedia({ media: 'print' })
  const gaps = await p
    .locator('section')
    .evaluateAll((all) =>
      all.map((s) =>
        Math.round(
          s.querySelector('footer').getBoundingClientRect().top -
            s.querySelector('.copy').getBoundingClientRect().bottom
        )
      )
    )
  console.log('Guide clearances in CSS pixels', gaps)
  const pdf = await p.pdf({
    path: 'release/README.pdf',
    printBackground: true,
    preferCSSPageSize: true,
    outline: true,
    tagged: true,
  })
  const doc = await PDFDocument.load(pdf)
  console.log(doc.getPageCount(), 'pages', pictures.length, 'images', pdf.length, 'bytes')
  assert.equal(doc.getPageCount(), parts.length)
  assert.ok(gaps.every((n) => n > 6))
  assert.ok(spill < 2)
} finally {
  await browser.close()
}
