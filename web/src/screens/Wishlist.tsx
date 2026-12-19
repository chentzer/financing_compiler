import { useEffect, useRef, useState } from 'react'
import { errorText, useData, useLoad } from '../app/context'
import { rm } from '../app/format'
import { CURRENCIES } from '../data/fx'
import { useStored } from '../app/store'
import type { WishDraft } from '../app/share'
import { askReminderPermission, daysLeft, dueSoon, planWishReminders } from '../app/wishReminders'
import type { WishItem } from '../data/Backend'
import { Empty, ErrorBox, Field, Loading, Sheet } from '../components/ui'

/** Things you want to buy: name, price (a number or a formula), link and photo, with the total. */
export function Wishlist() {
  const { backend, changed, later } = useData()
  const load = useLoad((b) => b.listWishlist())
  const [editing, setEditing] = useState<WishItem | 'new'>()
  // A link shared to FinMerge: opens as a new item once no other form is open.
  const [shared, setShared] = useStored<WishDraft | undefined>('wishlist.shared', undefined)
  const [draft, setDraft] = useState<WishDraft>()
  useEffect(() => {
    if (!shared || editing) return
    setDraft(shared)
    setShared(undefined)
    setEditing('new')
  }, [shared, editing, setShared])
  // Deleted: hidden at once, removed from the sheet a few seconds later unless undone.
  const [gone, setGone] = useState<string[]>([])
  useEffect(() => {
    if (load.data) planWishReminders(load.data)
  }, [load.data])

  if (load.error) return <ErrorBox message={load.error} retry={load.reload} />
  if (!load.data) return <Loading />
  const items = load.data.filter((w) => !gone.includes(w.key))
  const { total, broken } = wishTotal(items)
  const soon = items.filter(dueSoon).length

  function remove(w: WishItem) {
    setGone((g) => [...g, w.key])
    setEditing(undefined)
    later(`Removed ${w.item}`, () => backend.deleteWishItem(w.key).then(changed), () => setGone((g) => g.filter((k) => k !== w.key)))
  }

  return (
    <div className="stack">
      <section className="card summary-card" aria-label="Wishlist total">
        <div className="eyebrow">Wishlist</div>
        <div className="final">
          <span className="label">Total</span>
          <span className="amount neg">{rm(total)}</span>
        </div>
        <p className="muted small">
          {items.length} {items.length === 1 ? 'item' : 'items'}
          {soon > 0 && ` · ${soon} due within a week`}
          {broken > 0 && ` · ${broken} not counted (a formula that doesn't work, or no rate for its currency yet)`}
        </p>
      </section>
      <div className="btn-row">
        <button type="button" className="btn primary" data-tour="add-wish" onClick={() => setEditing('new')}>
          + Add item
        </button>
      </div>
      {items.length === 0 ? (
        <Empty title="Nothing on your wishlist">
          <p>Add things you want to buy, with the price, a link and a photo.</p>
        </Empty>
      ) : (
        <section className="card flush">
          <ul className="rows">
            {items.map((w) => (
              <li key={w.key}>
                <button type="button" className="row" onClick={() => setEditing(w)}>
                  <Photo photo={w.photo} className="wish-photo" />
                  <span className="row-main">
                    <span className="row-item">{w.item}</span>
                    <span className="wish-price">{w.price === null ? 'Check the formula' : money(w.price, w.currency)}</span>
                    {w.currency && w.price !== null && (
                      <span className="row-sub">{w.priceRm === null ? 'No RM rate yet' : `≈ ${rm(w.priceRm)}`}</span>
                    )}
                    {w.priceText.startsWith('=') && <span className="row-sub">{w.priceText}</span>}
                    {w.deadline && <Deadline date={w.deadline} />}
                  </span>
                </button>
                {w.link && (
                  <a className="wish-link" href={w.link} target="_blank" rel="noreferrer">
                    Open link ↗
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {editing && (
        <WishSheet item={editing === 'new' ? undefined : editing} draft={editing === 'new' ? draft : undefined}
          onClose={() => { setEditing(undefined); setDraft(undefined) }}
          onDelete={editing === 'new' ? undefined : () => remove(editing)} />
      )}
    </div>
  )
}

/** Total of every price that works out, and how many don't (a formula with an error). */
export function wishTotal(items: WishItem[]): { total: number; broken: number } {
  return {
    total: items.reduce((a, w) => a + (w.priceRm ?? 0), 0),
    broken: items.filter((w) => w.priceRm === null).length,
  }
}

/** "Buy by 20 Dec 2026", "3 days left" when it's within a week. */
function Deadline({ date }: { date: string }) {
  const d = daysLeft(date)
  if (d === null) return <span className="row-sub">Buy by {date}</span>
  const day = new Date(`${date}T00:00`).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' })
  if (d < 0) return <span className="row-sub">Deadline passed ({day})</span>
  if (d > 7) return <span className="row-sub">Buy by {day}</span>
  return <span className="row-sub due-soon">{d === 0 ? 'Due today' : d === 1 ? '1 day left' : `${d} days left`} · {day}</span>
}

/** "USD 1,299.00"; RM amounts as everywhere else. */
const money = (n: number, currency: string) =>
  currency ? `${currency} ${n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : rm(n)

/** A number, or a formula for Google Sheets to work out ("=1299*2"). */
const priceOk = (p: string) => (p.trim().startsWith('=') ? p.trim().length > 1 : p.trim() !== '' && Number(p) >= 0)

function WishSheet({ item, draft, onClose, onDelete }: { item?: WishItem; draft?: WishDraft; onClose(): void; onDelete?(): void }) {
  const { backend, changed, toast } = useData()
  const [f, setF] = useState({
    item: item?.item ?? draft?.item ?? '', priceText: item?.priceText ?? draft?.priceText ?? '', currency: item?.currency ?? '',
    link: item?.link ?? draft?.link ?? '',
    deadline: item?.deadline ?? '',
  })
  const [photo, setPhoto] = useState(item?.photo ?? '')
  const [picked, setPicked] = useState<{ blob: Blob; url: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const file = useRef<HTMLInputElement>(null)
  const valid = f.item.trim() !== '' && priceOk(f.priceText)

  async function pick(chosen?: File) {
    if (!chosen) return
    try {
      const blob = await shrink(chosen)
      setPicked({ blob, url: URL.createObjectURL(blob) })
    } catch (e) {
      setError(errorText(e))
    }
  }

  async function save() {
    setBusy(true)
    setError(undefined)
    try {
      const link = f.link.trim() && !/^https?:\/\//i.test(f.link.trim()) ? `https://${f.link.trim()}` : f.link.trim()
      const kept = picked ? await backend.uploadWishPhoto(picked.blob) : photo
      await backend.saveWishItem({ key: item?.key, item: f.item.trim(), priceText: f.priceText.trim(), currency: f.currency, link, photo: kept, deadline: f.deadline })
      if (f.deadline) askReminderPermission()
      toast(item ? 'Saved' : 'Added to your wishlist')
      changed()
      onClose()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  const shown = picked?.url ?? photo
  return (
    <Sheet title={item ? 'Edit item' : 'Add to wishlist'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) save() }}>
        <Field label="Item">
          <input value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })} autoFocus={!item} />
        </Field>
        <div className="two">
          <Field label="Price" hint="A number, or a formula like =1299*2">
            <input value={f.priceText} onChange={(e) => setF({ ...f, priceText: e.target.value })} placeholder="0.00"
              aria-invalid={f.priceText !== '' && !priceOk(f.priceText)} />
          </Field>
          <Field label="Currency" hint={f.currency ? "Counted in RM at Google's current rate" : undefined}>
            <select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>
              <option value="">RM</option>
              {[...new Set([...CURRENCIES, ...(f.currency ? [f.currency] : [])])].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
        </div>
        {f.priceText !== '' && !priceOk(f.priceText) && <p className="error-text">Type a number, or a formula starting with =.</p>}
        <Field label="Deadline" hint="Optional. The app reminds you a week before and on the day.">
          <input type="date" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} />
        </Field>
        <Field label="Link" hint="Optional">
          <input inputMode="url" autoCapitalize="off" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} placeholder="https://" />
        </Field>
        <div className="field">
          <span className="field-label">Photo</span>
          {shown && <Photo photo={shown} className="wish-preview" />}
          <div className="btn-row">
            <button type="button" className="btn" onClick={() => file.current?.click()}>
              {shown ? 'Change photo' : 'Add photo'}
            </button>
            {shown && (
              <button type="button" className="btn ghost" onClick={() => { setPicked(undefined); setPhoto('') }}>
                Remove photo
              </button>
            )}
          </div>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
        </div>
        {error && <p className="error-text">{error}</p>}
        <div className="btn-row end">
          {onDelete && (
            <button type="button" className="btn ghost danger push-left" disabled={busy} onClick={onDelete}>
              Delete
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !valid}>{busy ? 'Saving…' : item ? 'Save' : 'Add'}</button>
        </div>
      </form>
    </Sheet>
  )
}

/** A photo from Drive (or a web address), or an empty square. */
function Photo({ photo, className }: { photo: string; className: string }) {
  const { backend } = useData()
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    let live = true
    setUrl(undefined)
    if (photo) backend.wishPhotoUrl(photo).then((u) => live && setUrl(u), () => undefined)
    return () => { live = false }
  }, [photo, backend])
  return url ? <img src={url} alt="" className={className} /> : <span className={`${className} empty-photo`} aria-hidden />
}

/** Phone photos are big: keep at most 1280 px on the long side, as JPEG. */
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, 1280 / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  return new Promise((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(new Error("Couldn't read that picture."))), 'image/jpeg', 0.85))
}
