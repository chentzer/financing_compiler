import { Capacitor } from '@capacitor/core'

/** Hands a file to the user: a download in a browser; on Android the share sheet (Files, Drive, email…),
 * since the app's WebView has no downloads. */
export async function saveFile(name: string, blob: Blob): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(blob)
    const a = Object.assign(document.createElement('a'), { href: url, download: name })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return
  }
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')])
  const data = await new Promise<string>((ok, fail) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result).split(',')[1] ?? '')
    r.onerror = () => fail(r.error)
    r.readAsDataURL(blob)
  })
  const { uri } = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache })
  try {
    await Share.share({ title: name, files: [uri] })
  } catch (e) {
    // Closing the share sheet without picking anything isn't an error.
    if (!/cancel/i.test(String((e as Error)?.message ?? e))) throw e
  }
}
