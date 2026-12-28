import type { Block, Ink, Layout, ListBlock, StudioKind, TextBlock } from './model'
import { kinds } from './model'

export const palettes = [
  { name: 'Juniper', ink: '#132F35', accent: '#006F60', paper: '#FFFEF8' },
  { name: 'Navy', ink: '#162A46', accent: '#255397', paper: '#FCFDFF' },
  { name: 'Garnet', ink: '#3A2234', accent: '#973E55', paper: '#FFFAF5' },
  { name: 'Forest', ink: '#18342B', accent: '#48671D', paper: '#FCFDF7' },
  { name: 'Monochrome', ink: '#191A1B', accent: '#343638', paper: '#FFFFFF' },
] as const

export function words(
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  font: TextBlock['font'] = 'sans',
  colour: Ink = 'ink',
  align: TextBlock['align'] = 'left'
): TextBlock {
  return { type: 'text', text, x, y, w, h, size, font, colour, align }
}
function centre(
  text: string,
  y: number,
  h: number,
  size: number,
  font: TextBlock['font'] = 'serif',
  tone: Ink = 'ink',
  x = 24
) {
  return words(text, x, y, 297 - 2 * x, h, size, font, tone, 'center')
}
function shape(
  x: number,
  y: number,
  w: number,
  h: number,
  colour: Ink = 'accent',
  shape: Extract<Block, { type: 'shape' }>['shape'] = 'box'
): Block {
  return { type: 'shape', shape, x, y, w, h, colour }
}
const crest = (x: number, y: number, side: number): Block => ({
  type: 'logo',
  x,
  y,
  w: side,
  h: side,
  colour: 'accent',
  when: { token: 'logo', op: 'exists', value: '' },
})
const on = (b: Block, token: string, op: 'missing' | 'exists' = 'exists'): Block => ({
  ...b,
  when: { token, op, value: '' },
})

function citation(variant: boolean): Block[] {
  if (variant)
    return [
      shape(0, 0, 64, 210, 'accent', 'band'),
      crest(10, 12, 24),
      shape(78, 20, 192, 1),
      words('{{organisation}}', 78, 27, 192, 9, 13, 'sansBold', 'accent'),
      words('Certificate of achievement', 78, 48, 192, 15, 36, 'serifBold'),
      words('{{competition}}  ·  {{season}}', 78, 64, 192, 12, 16, 'sans', 'muted'),
      words('Presented to', 78, 86, 165, 9, 14, 'italic'),
      words('{{name}}', 78, 94, 192, 36, 40, 'serifBold', 'accent'),
      words('{{award}}', 78, 136, 192, 14, 23, 'sansBold'),
      words('{{title}}', 78, 151, 192, 10, 14, 'sans', 'muted'),
      shape(78, 181, 71, 1, 'ink'),
      words('{{signer}}', 78, 183, 100, 9, 11, 'sans'),
      words('{{date}}', 194, 182, 76, 9, 11, 'sans', 'ink', 'right'),
    ]
  return [
    shape(9, 9, 279, 192, 'ink', 'outline'),
    shape(12, 12, 273, 186, 'accent', 'outline'),
    crest(21, 21, 20),
    shape(135, 19, 27, 27, 'accent', 'medal'),
    centre('{{competition}}  {{season}}', 47, 12, 18, 'sansBold', 'accent', 36),
    centre('Certificate of achievement', 60, 18, 36, 'serifBold'),
    centre('Presented to', 83, 10, 16, 'italic', 'muted'),
    centre('{{name}}', 93, 31, 38, 'serifBold', 'ink', 26),
    shape(90, 125, 117, 1, 'accent'),
    centre('{{award}}', 130, 14, 24, 'sansBold', 'accent'),
    centre('{{title}}', 145, 10, 14, 'serif'),
    shape(28, 175, 69, 1, 'ink'),
    shape(200, 175, 69, 1, 'ink'),
    words('{{signer}}', 22, 177, 81, 11, 11, 'sans', 'ink', 'center'),
    words('{{role2}}', 194, 177, 81, 11, 11, 'sans', 'ink', 'center'),
    words('{{date}}', 105, 178, 87, 9, 12, 'italic', 'muted', 'center'),
  ]
}
function heading(title: string): Block[] {
  return [
    shape(0, 0, 210, 4),
    words('{{competition}}  {{season}}', 17, 16, 149, 11, 17, 'serifBold'),
    words('{{organisation}}', 17, 27, 149, 8, 10, 'sans', 'muted'),
    crest(173, 14, 20),
    shape(17, 41, 176, 1),
    words(title, 17, 51, 176, 15, 29, 'serifBold', 'accent'),
  ]
}
function footer(text = '{{paper}}'): Block[] {
  return [
    shape(17, 273, 176, 1, 'wash'),
    words('{{competition}}', 17, 276, 106, 8, 9, 'sans', 'muted'),
    words(text, 126, 276, 67, 8, 9, 'sansBold', 'accent', 'right'),
  ]
}
function slip(): Block[] {
  return [
    ...heading('Your result'),
    words('{{name}}', 17, 70, 176, 26, 26, 'serifBold'),
    words('{{title}}', 17, 96, 176, 9, 12, 'sans', 'muted'),
    shape(17, 119, 176, 47, 'wash'),
    words('SCORE', 25, 127, 67, 8, 10, 'sansBold', 'accent'),
    words('{{score}} / {{maximum}}', 25, 137, 72, 21, 29, 'serifBold'),
    words('RANK', 113, 127, 67, 8, 10, 'sansBold', 'accent'),
    words('{{rank}} of {{cohort}}', 113, 137, 72, 21, 29, 'serifBold'),
    on(words('Award', 17, 181, 50, 10, 12, 'sansBold', 'accent'), 'award'),
    on(words('{{award}}', 67, 181, 126, 10, 13, 'sansBold'), 'award'),
    on(words('Invitations', 17, 197, 50, 10, 12, 'sansBold', 'accent'), 'rounds'),
    on(words('{{rounds}}', 67, 195, 126, 16, 12), 'rounds'),
    words('Thank you for taking part. We hope you enjoyed the challenge.', 17, 226, 165, 20, 14, 'italic'),
    ...footer(),
  ]
}
function invitation(): Block[] {
  return [
    ...heading('You are invited'),
    words('{{name}}', 17, 69, 176, 23, 24, 'serifBold'),
    words(
      'Congratulations on your result in {{title}}. We are pleased to offer you a place in the next round.',
      17,
      95,
      176,
      23,
      13
    ),
    shape(17, 127, 176, 53, 'wash'),
    words('{{round}}', 24, 132, 162, 17, 19, 'serifBold', 'accent'),
    words('{{date}}   {{time}}', 24, 151, 162, 9, 13, 'sansBold'),
    words('{{venue}}', 24, 161, 162, 12, 12),
    words('{{details}}', 17, 187, 176, 41, 12),
    on(words('Please reply to {{replyTo}}', 17, 234, 176, 10, 12, 'sansBold', 'accent'), 'replyTo'),
    on(words('Reply by {{replyBy}}', 17, 245, 176, 10, 12), 'replyBy'),
    ...footer(),
  ]
}
function letter(): Block[] {
  return [
    ...heading('Competition results'),
    words('To the family of {{name}}', 17, 77, 176, 21, 17, 'serifBold'),
    words(
      'We are pleased to share the results of {{competition}}. Thank you for supporting {{name}}.\n\nThe score was {{score}} out of {{maximum}} in {{title}}. This placed {{name}} at rank {{rank}} among {{cohort}} candidates who completed this paper.',
      17,
      105,
      169,
      59,
      13
    ),
    on(
      words('We congratulate {{name}} on receiving {{award}}.', 17, 169, 169, 19, 13, 'sansBold', 'accent'),
      'award'
    ),
    on(words('Invitations for later rounds include {{rounds}}.', 17, 190, 169, 26, 13), 'rounds'),
    words('With best wishes,\n{{signer}}', 17, 229, 157, 25, 12, 'serif'),
    ...footer(),
  ]
}
function labels(): Block[] {
  return [
    shape(4, 5, 1.5, 28),
    words('{{name}}', 10, 4, 82, 15, 15, 'sansBold'),
    words('{{title}}', 10, 19, 82, 7, 10, 'sans', 'accent'),
    words('{{competition}}  {{season}}', 10, 26, 82, 7, 9, 'sans', 'muted'),
  ]
}
const columns: Record<string, [string, string, number][]> = {
  register: [
    ['seat', 'No.', 1],
    ['code', 'Code', 2],
    ['name', 'Candidate', 5],
    ['paper', 'Paper', 2],
    ['tick', 'Present', 2],
  ],
  seating: [
    ['seat', 'Desk', 2],
    ['name', 'Candidate', 5],
    ['code', 'Code', 2],
    ['paper', 'Paper', 2],
    ['empty', 'Room', 2],
  ],
  checklist: [
    ['name', 'Candidate', 5],
    ['paper', 'Paper', 2],
    ['award', 'Award', 3],
    ['tick', 'Packed', 2],
    ['tick', 'Issued', 2],
  ],
  order: [
    ['seat', 'No.', 1],
    ['name', 'Candidate', 5],
    ['paper', 'Paper', 2],
    ['award', 'Award', 4],
    ['tick', 'Given', 2],
  ],
  staff: [
    ['title', 'Paper', 5],
    ['count', 'Scored', 2],
    ['mean', 'Mean', 2],
    ['median', 'Median', 2],
    ['low', 'Lowest', 2],
    ['high', 'Highest', 2],
  ],
  houses: [
    ['rank', 'Rank', 2],
    ['house', 'House', 4],
    ['count', 'Entries', 2],
    ['counted', 'Counted', 2],
    ['points', 'Points', 3],
  ],
}
function list(kind: StudioKind): Block[] {
  const table: ListBlock = {
    type: 'table',
    x: 17,
    y: 82,
    w: 176,
    h: 183,
    colour: 'accent',
    rowHeight: kind === 'register' ? 11 : 10,
    columns: columns[kind].map(([token, title, parts]) => ({ token, title, parts })),
  }
  return [
    ...heading(kinds[kind]),
    words('{{group}}', 17, 67, 114, 10, 12, 'sansBold'),
    words('{{entryCount}}', 133, 67, 60, 10, 11, 'sans', 'muted', 'right'),
    table,
    ...footer('Page {{page}} of {{pages}}'),
  ]
}

export function starter(kind: StudioKind, variant = false): Layout {
  const palette = palettes[variant ? 1 : 0]
  const blocks =
    kind === 'certificate'
      ? citation(variant)
      : kind === 'report'
        ? slip()
        : kind === 'letter'
          ? letter()
          : kind === 'invitation'
            ? invitation()
            : kind === 'labels'
              ? labels()
              : list(kind)
  return {
    id: crypto.randomUUID(),
    kind,
    title: variant ? 'Ribbon certificate' : kinds[kind],
    landscape: kind === 'certificate',
    ink: palette.ink,
    paper: palette.paper,
    accent: palette.accent,
    awardColour: kind === 'certificate',
    blocks,
  }
}
