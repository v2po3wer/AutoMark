export const labels = ['teal', 'blue', 'gold', 'plum', 'rose'] as const
export const symbols = ['folder', 'award', 'book', 'science', 'maths', 'music'] as const
export type ProjectStyle = {
  colour: (typeof labels)[number]
  icon: (typeof symbols)[number]
  pinned: boolean
  archived: boolean
}
export const standardStyle: ProjectStyle = { colour: 'teal', icon: 'folder', pinned: false, archived: false }
// Never store names, register data or searches in library display preferences.
const key = (id: string) => 'automark.2.library.' + id
export function readPreference(id: string): ProjectStyle {
  try {
    const item = JSON.parse(localStorage.getItem(key(id)) || 'null')
    if (!item) return standardStyle
    return {
      colour: labels.includes(item.colour) ? item.colour : 'teal',
      icon: symbols.includes(item.icon) ? item.icon : 'folder',
      pinned: item.pinned === true,
      archived: item.archived === true,
    }
  } catch {
    return standardStyle
  }
}
export function writePreference(id: string, value?: ProjectStyle) {
  try {
    if (value) localStorage.setItem(key(id), JSON.stringify(value))
    else localStorage.removeItem(key(id))
    return true
  } catch {
    return false
  }
}
