interface Pickers {
  showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]>
}
/** Lets someone choose a file. Chrome and Edge also give a way to open it again next time. */
export async function choose(accept: Record<string, string[]>, what: string, remember: boolean): Promise<{ file: File; handle?: FileSystemFileHandle } | null> {
  const { showOpenFilePicker } = window as Pickers
  if (remember && showOpenFilePicker) {
    try {
      const [handle] = await showOpenFilePicker.call(window, { types: [{ description: what, accept }] })
      return handle ? { file: await handle.getFile(), handle } : null
    } catch (e) {
      if ((e as Error).name === 'AbortError') return null
      // Some embedded browsers have it but won't allow it.
    }
  }
  return new Promise((done) => {
    const i = document.createElement('input')
    i.type = 'file'
    i.accept = Object.entries(accept).flatMap(([k, v]) => [k, ...v]).join(',')
    i.onchange = () => done(i.files?.[0] ? { file: i.files[0] } : null)
    i.oncancel = () => done(null)
    i.click()
  })
}
export const videos = { 'video/*': ['.mp4', '.mov', '.m4v', '.webm', '.mkv'] }
