/** Keeps projects in this browser, and packs them into one file for moving to another computer. */
import { pack, unpack, type Clip, type PackedTracking, type Project } from './model.ts'

const open = (): Promise<IDBDatabase> =>
  new Promise((ok, no) => {
    const r = indexedDB.open('pundit', 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('project')
      r.result.createObjectStore('files')
    }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })
let db: Promise<IDBDatabase> | null = null
async function run<T>(store: 'project' | 'files', mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await (db ??= open())
  return new Promise((ok, no) => {
    const t = d.transaction(store, mode)
    const r = work(t.objectStore(store))
    t.oncomplete = () => ok(r.result)
    t.onerror = t.onabort = () => no(t.error ?? r.error)
  })
}

type StoredClip = Omit<Clip, 'tracking'> & { tracking: PackedTracking | null }
type StoredProject = Omit<Project, 'clips'> & { clips: StoredClip[] }
const packed = (p: Project): StoredProject => ({ ...p, clips: p.clips.map((c) => ({ ...c, tracking: c.tracking && pack(c.tracking) })) })
const unpacked = (p: StoredProject): Project => ({ ...p, clips: p.clips.map((c) => ({ ...c, tracking: c.tracking && unpack(c.tracking) })) })

export const saveProject = (p: Project) => run('project', 'readwrite', (s) => s.put(packed(p), 'current'))
export async function loadProject(): Promise<Project | null> {
  const p = (await run('project', 'readonly', (s) => s.get('current'))) as StoredProject | undefined
  return p?.version === 1 ? unpacked(p) : null
}

/** Chrome and Edge can remember where a file is. Other browsers need a copy. */
export type Kept = Blob | FileSystemFileHandle
export const keepFile = (id: string, file: Kept) => run('files', 'readwrite', (s) => s.put(file, id))
export const dropFile = (id: string) => run('files', 'readwrite', (s) => s.delete(id))
export const findFile = (id: string) => run('files', 'readonly', (s) => s.get(id)) as Promise<Kept | undefined>
export const fileIds = () => run('files', 'readonly', (s) => s.getAllKeys()) as Promise<string[]>

type Permission = { queryPermission?: (o: { mode: 'read' }) => Promise<PermissionState>; requestPermission?: (o: { mode: 'read' }) => Promise<PermissionState> }
/** Opens a kept file. The browser may first need to ask, which it only allows after a click. */
export async function openKept(kept: Kept, mayAsk: boolean): Promise<Blob | 'ask'> {
  if (kept instanceof Blob) return kept
  const h = kept as FileSystemFileHandle & Permission
  if ((await h.queryPermission?.({ mode: 'read' })) !== 'granted') {
    if (!mayAsk) return 'ask'
    if ((await h.requestPermission?.({ mode: 'read' })) !== 'granted') return 'ask'
  }
  return h.getFile()
}

const MARK = 'PUNDIT1\n'
interface Header {
  project: StoredProject
  files: { id: string; name: string; type: string; size: number }[]
}
/** One line saying what it is, the length of the details, the details, then each video as it was. */
export function toFile(project: Project, videos: ReadonlyMap<string, { name: string; blob: Blob }>): Blob {
  const files = [...videos].map(([id, v]) => ({ id, name: v.name, type: v.blob.type, size: v.blob.size }))
  const text = new TextEncoder().encode(JSON.stringify({ project: packed(project), files } satisfies Header))
  return new Blob([MARK, new Uint32Array([text.length]), text, ...[...videos.values()].map((v) => v.blob)], { type: 'application/octet-stream' })
}
export async function fromFile(file: Blob): Promise<{ project: Project; videos: Map<string, Blob> }> {
  const wrong = () => new Error('This isn’t a Pundit project file.')
  if ((await file.slice(0, MARK.length).text()) !== MARK) throw wrong()
  const at = MARK.length
  const [size] = new Uint32Array(await file.slice(at, at + 4).arrayBuffer())
  let header: Header
  try {
    header = JSON.parse(await file.slice(at + 4, at + 4 + size!).text()) as Header
  } catch {
    throw wrong()
  }
  if (header.project?.version !== 1 || !Array.isArray(header.project.clips)) throw wrong()
  const videos = new Map<string, Blob>()
  let from = at + 4 + size!
  for (const f of header.files) {
    if (from + f.size > file.size) throw new Error('This project file is incomplete. Copy or download it again.')
    videos.set(f.id, file.slice(from, from + f.size, f.type))
    from += f.size
  }
  return { project: unpacked(header.project), videos }
}
