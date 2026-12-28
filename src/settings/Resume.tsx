import { RotateCcw } from 'lucide-react'
import { useDesk } from '../ui/common'
import { continuation } from './continuation'
import { usePreferences, shortcut } from './preferences'

export function ResumeAction() {
  const { project, go } = useDesk()
  const { keys } = usePreferences()
  const target = continuation(project)
  if (!target) return null
  const key = shortcut(keys, 'resume')
  return (
    <button
      type="button"
      className="btn small am-resume"
      aria-label={'Continue where you left off · ' + target.detail}
      title={[target.label, key].filter(Boolean).join(' · ')}
      aria-keyshortcuts={key}
      onClick={() => go(target.page, target.id, target.tab)}
    >
      <RotateCcw aria-hidden="true" />
      {target.label === 'Continue where you left off' ? 'Resume' : target.label}
      <span className="am-resume-detail">{target.detail}</span>
    </button>
  )
}
