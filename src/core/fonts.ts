const paths = {
  serif: new URL('../assets/fonts/LiberationSerif-Regular.ttf', import.meta.url),
  serifBold: new URL('../assets/fonts/LiberationSerif-Bold.ttf', import.meta.url),
  italic: new URL('../assets/fonts/LiberationSerif-Italic.ttf', import.meta.url),
  sans: new URL('../assets/fonts/LiberationSans-Regular.ttf', import.meta.url),
  sansBold: new URL('../assets/fonts/LiberationSans-Bold.ttf', import.meta.url),
}
const cache = new Map<string, Promise<Uint8Array>>()
async function load(url: URL) {
  if (typeof window === 'undefined' && typeof process !== 'undefined' && process.versions?.node) {
    const fs = await import(/* @vite-ignore */ 'node:fs/promises')
    return new Uint8Array(await fs.readFile(url))
  }
  const r = await fetch(url)
  if (!r.ok) throw new Error('Unable to read bundled print font.')
  return new Uint8Array(await r.arrayBuffer())
}
export async function fontBytes(name: keyof typeof paths): Promise<Uint8Array> {
  if (!cache.has(name)) cache.set(name, load(paths[name]))
  return (await cache.get(name)!).slice()
}
