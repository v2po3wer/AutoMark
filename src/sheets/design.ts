import { z } from 'zod'
import { printableImage } from '../print/images'

// Check the image dimensions before a supplied template reaches PDF.js.
// JPEG artwork is embedded directly by the PDF library, then decoded by the
// preview, so its encoded byte length alone does not bound the pixel count.
export function sheetArtwork(value: string) {
  if (!printableImage(value)) return false
  const fits = (w: number, h: number) => w > 0 && h > 0 && w <= 12000 && h <= 12000 && w * h <= 20_000_000
  try {
    const payload = value.slice(value.indexOf(',') + 1)
    const png = value.startsWith('data:image/png;')
    const raw = atob(png ? payload.slice(0, 32) : payload)
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0))
    const v = new DataView(bytes.buffer)
    if (png) return fits(v.getUint32(16), v.getUint32(20))
    let i = 2
    while (i + 4 < bytes.length && bytes[i] === 0xff) {
      while (bytes[i] === 0xff) i++
      const marker = bytes[i++]
      if (marker === 0xd9 || marker === 0xda) break
      const length = v.getUint16(i)
      if (length < 2 || i + length > bytes.length) return false
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return length >= 8 && fits(v.getUint16(i + 5), v.getUint16(i + 3))
      i += length
    }
  } catch {
    return false
  }
  return false
}

/** Drawings use the same top-left origin in points as the optical reader. */
const whole = (lo: number, hi: number) => z.number().int().min(lo).max(hi)
const order = (count: number) =>
  z
    .array(whole(0, count - 1))
    .max(count)
    .refine((xs) => new Set(xs).size === xs.length, 'A sheet component may only appear once.')
const align = z.enum(['left', 'center', 'right'])
const item = z.strictObject({
  kind: z.enum(['text', 'line']),
  x: whole(42, 551),
  y: whole(110, 760),
  w: whole(25, 511),
  h: whole(3, 130),
  text: z.string().max(320),
  size: whole(8, 24),
  bold: z.boolean(),
  align,
})
const customSize = z
  .strictObject({
    width: whole(200, 330),
    height: whole(275, 470),
  })
  .refine(
    (x) => x.width / x.height >= 0.64 && x.width / x.height <= 0.81,
    'Use a portrait size close to A4 proportions.'
  )
export const sheetDesignSchema = z
  .strictObject({
    version: z.literal(2),
    size: z.enum(['a4', 'a3', 'letter', 'custom']).optional(),
    custom: customSize.optional(),
    columns: whole(0, 4).optional(),
    gutter: whole(10, 36).optional(),
    density: z.enum(['regular', 'compact', 'large']).optional(),
    // Percentage width of the printable body and position in the spare space.
    width: whole(40, 100).optional(),
    align: whole(0, 100).optional(),
    offsets: z.array(whole(0, 450)).max(4).optional(),
    order: order(4).optional(),
    fieldOrder: order(12).optional(),
    fieldOffset: whole(0, 140).optional(),
    instructionOffset: whole(0, 140).optional(),
    style: z.enum(['stripe', 'plain', 'lines']).optional(),
    heading: z.string().max(152).optional(),
    subtitle: z.string().max(140).optional(),
    fieldHeading: z.string().trim().min(1).max(32).optional(),
    font: z.enum(['serif', 'sans']).optional(),
    headingSize: whole(14, 27).optional(),
    headingAlign: align.optional(),
    logo: z.enum(['left', 'right', 'none']).optional(),
    artwork: z
      .string()
      .max(4_000_000)
      .regex(/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/)
      .refine(sheetArtwork, 'Choose a valid sheet logo up to 20 megapixels.')
      .optional(),
    colour: z.enum(['ink', 'blue', 'teal', 'plum']).optional(),
    scheme: z.boolean().optional(),
    items: z.array(item).max(10).optional(),
  })
  .refine((d) => d.size !== 'custom' || !!d.custom, 'Set both custom paper dimensions.')
export type SheetDesign = z.infer<typeof sheetDesignSchema>
export type SheetItem = z.infer<typeof item>
export const templateSchema = z.strictObject({
  format: z.literal('AutoMark sheet'),
  design: sheetDesignSchema,
  instructions: z.string().max(400),
})
export type SheetTemplate = z.infer<typeof templateSchema>
