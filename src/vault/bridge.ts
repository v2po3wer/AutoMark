export const intervals = [1, 5, 10, 15, 30, 60]
export const retentions = [3, 5, 10, 20, 50]
export type Folder = {
  binding: string
  label: string
  minutes: number
  keep: number
  check: Uint8Array<ArrayBuffer> | null
  last?: number
  revision?: string
  count: number
  extra?: boolean
}
export type Incoming = {
  token: string
  name: string
}
export type Preferences = { software: boolean; remember: boolean }
export type Diagnostics = Preferences & {
  version: string
  engine: string
  platform: string
  processors: number
  memory: number
  available: number | null
  softwareActive: boolean
  gpu: string
  gpuRestarts: number
}
export interface Vault {
  info(): Promise<Diagnostics>
  preferences(settings: Preferences): Promise<Diagnostics>
  setZoom(percent: number): Promise<void>
  folder(id: string): Promise<Folder | null>
  check(id: string, binding: string): Promise<void>
  choose(id: string, minutes: number, keep: number, check: Uint8Array | null): Promise<Folder | null>
  disconnect(id: string, binding: string): Promise<void>
  copy(id: string, binding: string, revision: string, bytes: Uint8Array): Promise<Folder>
  pending(): Promise<Incoming | null>
  read(token: string): Promise<Uint8Array<ArrayBuffer>[]>
  dismiss(token: string): Promise<void>
  onLaunch(handler: () => void): () => void
}
declare global {
  interface Window {
    vault?: Vault
  }
}
