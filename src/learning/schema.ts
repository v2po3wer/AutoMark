import { z } from 'zod'
const key = z
  .string()
  .regex(/^[\w-]{1,200}$/)
  .refine((s) => !['constructor', '__proto__', 'prototype'].includes(s))
const line = z.string().max(120)
const long = z.string().max(2500)
const dict = <T extends z.ZodType>(v: T) => z.record(key, v)
export const tagSchema = z.object({
  topic: line,
  sub: line,
  technique: line,
  difficulty: line,
  practice: long,
  solution: long,
  misconceptions: long,
})
export type Tag = z.infer<typeof tagSchema>
export const emptyTag: Tag = {
  topic: '',
  sub: '',
  technique: '',
  difficulty: '',
  practice: '',
  solution: '',
  misconceptions: '',
}
export const learningSchema = z.object({
  targets: dict(z.array(line).length(3)).optional(),
  estimates: dict(z.array(z.number().min(0).max(100).nullable()).max(500)).optional(),
  detached: dict(z.boolean()).optional(),
  generated: dict(z.string().max(80)).optional(),
  links: dict(
    z.object({
      sid: key,
      before: z.string().max(300),
      source: z.string().max(4000),
      target: z.string().max(4000),
      id: z.string().max(300),
    })
  ).optional(),
  ids: dict(z.string().trim().min(1).max(80)),
  tags: dict(z.array(tagSchema).max(500)),
  peers: z.array(key).max(100),
  year: line.optional(),
})
export type Learning = z.infer<typeof learningSchema>
export const scansSchema = z
  .array(
    z.object({
      id: key.max(90),
      pages: z.array(z.string().max(4000000).startsWith('data:image/jpeg;base64,/9j')).min(1).max(200),
    })
  )
  .max(20000)
const rating = z.number().min(0).max(10000)
const unit = z.number().min(0).max(1)
const stroke = z.object({
  page: z.number().int().min(0).max(199),
  tool: z.enum(['Pen', 'Highlight', 'Tick', 'Cross', 'Note', 'Arrow']),
  points: z
    .array(z.tuple([unit, unit]))
    .min(1)
    .max(2000),
  text: z.string().max(320),
  private: z.boolean(),
})
export type Stroke = z.infer<typeof stroke>
const benchmark = z.object({
  id: key,
  question: z.number().int().min(0).max(499),
  image: z.string().startsWith('data:image/jpeg;base64,/9j').max(2000000),
  expected: rating,
  max: rating,
  rationale: long,
  attempts: z.array(z.object({ marker: line, mark: rating, at: line })).max(500),
})
export type Benchmark = z.infer<typeof benchmark>
const decision = z.object({
  ink: z.array(stroke).max(500).optional(),
  first: rating,
  marker: line,
  comment: long,
  private: long,
  special: line,
  parts: z.array(rating).max(25),
  review: z.boolean(),
  second: rating.optional(),
  secondBy: line.optional(),
  final: rating.optional(),
  reason: long.optional(),
  resolvedBy: line.optional(),
})
const book = z.object({
  scan: key.optional(),
  routes: z.array(z.array(z.number().int().min(0).max(101)).max(100)).max(200),
  marks: dict(decision),
  summary: long,
})
export const proofSchema = z.object({
  standards: z.array(benchmark).max(80).optional(),
  books: dict(book),
  schemes: dict(long),
  bank: long,
  margin: z.number().min(0).max(100),
  threshold: z.literal(7),
  boundaries: line,
  double: z.boolean(),
  six: line,
  enabled: z.boolean(),
})
export type Proof = z.infer<typeof proofSchema>
export type Decision = z.infer<typeof decision>
export type Book = z.infer<typeof book>
export const emptyBook = (): Book => ({ routes: [], marks: {}, summary: '' })
export function initialProof(): Proof {
  return {
    books: {},
    schemes: {},
    bank: 'Clear, well-justified steps.\nExplain why the cases exhaust all possibilities.\nCheck the equality case.\nState what your calculation proves.',
    margin: 1,
    threshold: 7,
    boundaries: '',
    double: false,
    six: '',
    enabled: false,
  }
}
