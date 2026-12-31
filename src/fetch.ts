/** Downloads one of Pundit's own files, trying again after a brief fault. A file that isn't there fails straight away. */
export async function download(url: string, waits: readonly number[] = [500, 2000]): Promise<Response> {
  for (let n = 0; ; n++) {
    const last = n >= waits.length
    try {
      const r = await fetch(url)
      if (r.ok) return r
      if (last || (r.status < 500 && r.status !== 429)) throw new Refused(`${url}: ${r.status}`)
    } catch (e) {
      if (last || e instanceof Refused) throw e
    }
    await new Promise((ok) => setTimeout(ok, waits[n]))
  }
}
class Refused extends Error {}
