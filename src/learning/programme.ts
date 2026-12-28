import { advice, feedback, norm, type Person } from './data'
// A short list of targets based only on the pupil's marked responses.
export function programme(x: Person) {
  const gaps = x.stages
    .flatMap((s) =>
      s.items
        .filter((i) => !i.q.voided && i.q.right > 0 && i.m < i.q.right)
        .map((i) => ({
          topic: i.tag.topic || (i.q.mode === 'written' ? 'Proof writing' : 'Problem solving'),
          skill: i.tag.sub || i.tag.technique,
          where: s.title + ' Q' + (i.i + 1),
          reason:
            feedback(i) ||
            i.comment ||
            (!i.a ? 'Left blank' : i.m > 0 ? 'Partial credit' : 'Check your method'),
          weight: 1 - Math.max(0, i.m) / i.q.right,
          tip:
            i.tag.practice ||
            advice({ ...s, items: [i] })[0] ||
            'Explain your reasoning in one clear sentence.',
        }))
    )
    .sort((a, b) => b.weight - a.weight)
  const grouped = new Map<string, typeof gaps>()
  for (const g of gaps) {
    const key = norm(g.topic)
    grouped.set(key, [...(grouped.get(key) ?? []), g])
  }
  const priorities = [...grouped.values()].sort((a, b) => b.length - a.length)
  const goals = priorities.map(([g]) => {
    const skill = g.skill || g.topic
    const tip = g.tip.replace(/^.*? · /, '').replace(/^Retry Q\d+[^.]*\. /, '')
    const target = skill + ' · ' + tip
    return target.length <= 120
      ? target
      : 'Check each step of your reasoning on ' + g.where.slice(0, 66) + '.'
  })
  goals.push(
    'Explain why your method works, including any special cases.',
    'Check your result using a second method.',
    'Leave time to review your reasoning before you hand in your paper.'
  )
  return { goals: x.targets ?? goals.slice(0, 3), gaps }
}
