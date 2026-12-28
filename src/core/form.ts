import type { Field } from './types'

/** Standard choice field for a school form. Keep the same ID when recreating a printed layout. */
export function addFormField(fields: Field[]): Field[] {
  if (fields.some((f) => /^form$/i.test(f.label.trim()))) return fields
  let id = 'form'
  for (let n = 2; fields.some((f) => f.id === id); n++) id = 'form' + n
  return [
    ...fields,
    {
      id,
      kind: 'choice',
      role: 'other',
      label: 'Form',
      required: true,
      options: ['A', 'B', 'C', 'D', 'E'],
    },
  ]
}
