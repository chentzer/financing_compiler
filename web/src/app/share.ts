import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { UploadFile } from '../data/Backend'
import { go } from './router'
import { setStored } from './store'

/**
 * "Share to FinMerge": files shared from another app (a bank app's PDF, a
 * Splitwise CSV, an accounts workbook) open the Upload screen and upload by
 * themselves. Android app: ShareInPlugin (android/.../ShareInPlugin.java).
 * Installed web app: the share_target in manifest.webmanifest, through sw.js.
 * Android also takes shared text (a shop's product link): it opens a new
 * wishlist item, filled in, for you to check and add.
 */
interface ShareIn {
  take(): Promise<{ files: { name: string; data: string }[]; texts?: { text: string; subject?: string }[]; note?: boolean }>
  addListener(event: 'shared', listener: () => void): Promise<PluginListenerHandle>
}

const SHARE_CACHE = 'finmerge-share'

function bytes(base64: string): Uint8Array {
  const bin = atob(base64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** Put the files on Upload and start it (Upload runs it once the PIN gate is open). */
function upload(files: UploadFile[]): void {
  if (!files.length) return
  setStored('upload.picked', files)
  setStored('upload.results', [])
  setStored('upload.error', undefined)
  setStored('upload.auto', true)
  go({ name: 'upload' }, true)
}

export interface WishDraft {
  item: string
  link: string
  priceText: string
}

/** A shop's share text ("Check out Desk Lamp for RM59.90! https://...") as a wishlist item to check. */
export function wishDraft(text: string, subject = ''): WishDraft {
  const link = text.match(/https?:\/\/[^\s<>"']+/i)?.[0].replace(/[).,!?]+$/, '') ?? ''
  const price = text.match(/(?:RM|MYR)\s?([\d,]+(?:\.\d{1,2})?)/i)?.[1].replace(/,/g, '') ?? ''
  const rest = text
    .replace(link, '')
    .replace(/\s+/g, ' ')
    .replace(/^check (this )?out:?\s*/i, '') // shop wording around the name
    .replace(/\s*\(?\b(for )?(RM|MYR)\s?[\d,]+(\.\d{1,2})?\)?.*$/i, '')
    .trim()
    .replace(/[\s:,-]+$/, '')
  const item = (subject.trim() || rest).slice(0, 200)
  return { item, link, priceText: price }
}

/** Open Lists › Wishlist with the shared item filled in (nothing is saved until you tap Add). */
function wish(texts: { text: string; subject?: string }[]): void {
  if (!texts.length) return
  const last = texts[texts.length - 1]
  setStored<WishDraft | undefined>('wishlist.shared', wishDraft(last.text, last.subject))
  go({ name: 'wishlist' }, true)
}

/** Start listening; call once after sign-in. Returns a stop function. */
export function listenForShares(): () => void {
  if (Capacitor.isNativePlatform()) {
    const plugin = registerPlugin<ShareIn>('ShareIn')
    const pull = () =>
      plugin.take().then(({ files, texts, note }) => {
        upload(files.map((f) => ({ name: f.name, data: bytes(f.data) })))
        if (!files.length) wish(texts ?? [])
        if (note) {
          // The "Add note" shortcut: Home opens the note form.
          setStored('notes.open', true)
          go({ name: 'home' }, true)
        }
      }, () => undefined)
    void pull() // shared while the app was closed
    const handle = plugin.addListener('shared', pull)
    return () => void handle.then((h) => h.remove())
  }
  if (new URLSearchParams(location.search).has('shared') && 'caches' in window) {
    // Drop ?shared=1 so a reload doesn't upload again.
    history.replaceState(null, '', location.pathname + location.hash)
    void (async () => {
      const cache = await caches.open(SHARE_CACHE)
      const files: UploadFile[] = []
      for (const req of await cache.keys()) {
        const res = await cache.match(req)
        if (!res) continue
        files.push({ name: decodeURIComponent(res.headers.get('x-name') ?? 'shared.pdf'), data: new Uint8Array(await res.arrayBuffer()) })
        await cache.delete(req)
      }
      upload(files)
    })()
  }
  return () => undefined
}
