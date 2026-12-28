import { masthead, runningFoot, slope, navy, slate, wine, wash } from '../print/candidate'
import { competitionName } from '../data/stationery'
import { PrintJob, type Sheet } from '../print/page'
import type { Project } from '../core/types'
import { zipSync, strToU8 } from 'fflate'
import type { Publication } from './publications'
import { fmt } from './data'
const blue = navy,
  grey = slate,
  pale = wash,
  dark = slate
export async function renderPDF(project: Project, doc: Publication) {
  const job = await PrintJob.create(
    doc.public
      ? { ...project.preset, organisation: '', name: doc.title, season: '', logo: '' }
      : project.preset
  )
  job.pdf.setTitle(doc.title)
  let sheet: Sheet,
    y = 900,
    n = 0
  const pupil = doc.title === 'Mathematical development'
  function next() {
    sheet = job.page()
    n++
    if (pupil) {
      const split = doc.subtitle.split('   /   ')
      masthead(
        sheet,
        competitionName(project.preset.name) + '    /    Progress',
        split[0],
        'Annual mathematical development report',
        split[1] ?? project.preset.season
      )
      runningFoot(sheet, competitionName(project.preset.name) + '    /    ' + split[0], n)
      y = 124
      return
    }
    sheet.box(0, 0, 596, 6, navy)
    if (job.logo) sheet.crest(40, 23, 38)
    const left = job.logo ? 90 : 40
    sheet.text(doc.title, left, 39, { font: 'serifBold', size: 20, width: 390, colour: blue })
    sheet.text(doc.subtitle, left, 58, { font: 'sansBold', size: 10, width: 460, colour: wine })
    sheet.line(40, 75, 555, 75)
    sheet.line(40, 794, 555, 794)
    sheet.text(
      doc.public ? 'ANONYMISED    /    COMPETITION RESULTS' : 'PRIVATE    /    ' + project.preset.name,
      40,
      813,
      { size: 8, width: 435, colour: grey }
    )
    sheet.text(String(n).padStart(2, '0'), 553, 813, {
      align: 'right',
      font: 'sansBold',
      size: 10,
      colour: blue,
    })
    y = 96
  }
  const room = (h: number) => {
    if (y + h > 784) next()
  }
  next()
  for (const b of doc.blocks) {
    if (b.kind === 'page' || b.kind === 'heading') {
      if (b.kind === 'page' && y > (pupil ? 280 : 128)) next()
      room(110)
      y += 7
      sheet!.text(b.text, 40, y, {
        font: 'serifBold',
        size: b.kind === 'page' ? 17 : 14,
        colour: blue,
        width: 515,
      })
      y += 23
    } else if (b.kind === 'text') {
      if (b.text.startsWith('____')) {
        room(27)
        sheet!.line(40, y + 7, 554, y + 7)
        y += 27
        continue
      }
      const lines = sheet!.wrap(b.text, 'sans', 10.5, 510)
      room(Math.min(4, lines.length) * 15)
      for (const l of lines) {
        room(14)
        sheet!.text(l, 40, y, { size: 10.5, width: 514, colour: dark })
        y += 15
      }
      y += 7
    } else if (b.kind === 'table') {
      const col = 515 / b.headers.length
      function row(r: string[], j: number) {
        const head = j < 0
        const lines = r.map((t) => sheet.wrap(t, head ? 'sansBold' : 'sans', 9, col - 13))
        const height = 11 + 12 * Math.max(1, ...lines.map((a) => a.length))
        if (y + height > 784 && !head) {
          next()
          row(bh, -1)
        }
        sheet.box(40, y - 11, 515, height, head ? blue : j % 2 === 0 ? pale : '#FFFFFF')
        lines.forEach((ls, i) =>
          ls.forEach((l, k) =>
            sheet.text(l, 46 + col * i, y + 2 + k * 12, {
              font: head ? 'sansBold' : 'sans',
              size: 9,
              colour: head ? '#FFFFFF' : dark,
              width: col - 12,
            })
          )
        )
        y += height
      }
      const bh = b.headers
      room(62)
      row(bh, -1)
      b.rows.forEach(row)
      y += 10
    } else if (b.kind === 'chart') {
      if (b.trend && b.rows.length > 1) {
        room(139)
        slope(sheet!, b.rows, y)
        y += 139
      } else {
        for (const t of b.rows) {
          room(24)
          sheet!.text(t.label, 40, y, { size: 10, width: 134, colour: blue, font: 'sansBold' })
          sheet!.box(181, y - 8, 310, 8, pale)
          if (t.value > 0) sheet!.box(181, y - 8, 3.1 * Math.min(t.value, 100), 8, navy)
          sheet!.text(fmt(t.value) + '%', 548, y, { align: 'right', size: 10, colour: wine })
          y += pupil ? 18 : 20
        }
        y += 4
      }
    }
  }
  return job.finish()
}
const xml = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
export function word(doc: Publication) {
  const ns = 'http://schemas.openxmlformats.org/'
  function para(
    t: string,
    size = 21,
    color = '23394E',
    bold = false,
    br = false,
    after = 130,
    heading = false
  ) {
    return (
      '<w:p><w:pPr>' +
      (heading ? '<w:keepNext/>' : '') +
      (br ? '<w:pageBreakBefore/>' : '') +
      '<w:spacing w:before="' +
      (heading ? 150 : 0) +
      '" w:after="' +
      after +
      '"/>' +
      (heading ? '<w:outlineLvl w:val="1"/>' : '') +
      '</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>' +
      (bold ? '<w:b/>' : '') +
      '<w:color w:val="' +
      color +
      '"/><w:sz w:val="' +
      size +
      '"/></w:rPr><w:t xml:space="preserve">' +
      xml(t) +
      '</w:t></w:r></w:p>'
    )
  }
  let content =
    para(doc.title, 40, '17324B', true) +
    para(doc.subtitle + (doc.public ? '' : '    /    PRIVATE'), 21, '00756B', true)
  for (const b of doc.blocks) {
    if (b.kind === 'chart' || b.kind === 'table') {
      const data =
        b.kind === 'table'
          ? [b.headers, ...b.rows]
          : b.rows.map((t) => [
              t.label,
              '▰'.repeat(Math.min(20, Math.max(0, Math.round(t.value / 5)))) + '   ' + fmt(t.value) + '%',
            ])
      const wid = Math.floor(9500 / data[0].length)
      content +=
        '<w:tbl><w:tblPr><w:tblW w:type="dxa" w:w="9500"/><w:tblCellMar><w:top w:type="dxa" w:w="60"/><w:left w:type="dxa" w:w="80"/><w:bottom w:type="dxa" w:w="40"/></w:tblCellMar></w:tblPr><w:tblGrid>' +
        data[0].map(() => '<w:gridCol w:w="' + wid + '"/>').join('') +
        '</w:tblGrid>'
      data.forEach((row, i) => {
        const head = b.kind === 'table' && !i
        content +=
          '<w:tr><w:trPr><w:cantSplit/>' +
          (head ? '<w:tblHeader/>' : '') +
          '</w:trPr>' +
          row
            .map(
              (t) =>
                '<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="' +
                wid +
                '"/><w:shd w:fill="' +
                (head ? '17324B' : i % 2 ? 'EAF4F3' : 'F7FAFB') +
                '"/></w:tcPr>' +
                para(t, 18, head ? 'FFFFFF' : b.kind === 'chart' ? '00756B' : '17324B', head, false, 40) +
                '</w:tc>'
            )
            .join('') +
          '</w:tr>'
      })
      content += '</w:tbl>' + para('', 3)
    } else
      content +=
        b.kind === 'text' ? para(b.text) : para(b.text, 28, '17324B', true, b.kind === 'page', 120, true)
  }
  const wrap = (v: string) => strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + v)
  return zipSync({
    '[Content_Types].xml': wrap(
      '<Types xmlns="' +
        ns +
        'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
    ),
    '_rels/.rels': wrap(
      '<Relationships xmlns="' +
        ns +
        'package/2006/relationships"><Relationship Id="rId1" Type="' +
        ns +
        'officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    ),
    'word/document.xml': wrap(
      '<w:document xmlns:w="' +
        ns +
        'wordprocessingml/2006/main"><w:body>' +
        content +
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1050" w:left="1200" w:right="1200" w:bottom="1050"/></w:sectPr></w:body></w:document>'
    ),
  })
}
