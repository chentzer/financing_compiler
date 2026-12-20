import { useEffect, useState } from 'react'
import { errorText, useData, useLoad } from '../app/context'
import { rm } from '../app/format'
import { useStored } from '../app/store'
import type { Category, SpendNote } from '../data/Backend'
import { CategoryPicker } from './CategoryPicker'
import { Field, Sheet } from './ui'

const today = () => new Date().toLocaleDateString('en-CA') // YYYY-MM-DD, your own time zone

/** Home: notes typed when paying that no statement has matched yet, and "+ Note". */
export function NotesCard() {
  const { backend, changed, later } = useData()
  const load = useLoad((b) => b.listNotes())
  const [editing, setEditing] = useState<SpendNote | 'new'>()
  const [gone, setGone] = useState<string[]>([])
  // The Android "Add note" shortcut opens the form straight away.
  const [open, setOpen] = useStored('notes.open', false)
  useEffect(() => {
    if (!open) return
    setOpen(false)
    setEditing('new')
  }, [open, setOpen])

  const notes = (load.data ?? []).filter((n) => !gone.includes(n.key))
  function remove(n: SpendNote) {
    setGone((g) => [...g, n.key])
    setEditing(undefined)
    later('Note deleted', () => backend.deleteNote(n.key).then(changed), () => setGone((g) => g.filter((k) => k !== n.key)))
  }

  return (
    <section className="card flush" aria-labelledby="notes-title">
      <div className="notes-head">
        <h3 id="notes-title" className="list-title">Notes</h3>
        <button type="button" className="btn" data-tour="add-note" onClick={() => setEditing('new')}>
          + Note
        </button>
      </div>
      {notes.length === 0 ? (
        <p className="muted small notes-empty">
          Just paid? Note what it was for. When the statement comes, its To Update card fills itself in.
        </p>
      ) : (
        <ul className="rows">
          {notes.map((n) => (
            <li key={n.key}>
              <button type="button" className="row" onClick={() => setEditing(n)}>
                <span className="row-main">
                  <span className="row-item">{n.note}</span>
                  <span className="row-sub">
                    {shortDay(n.date)}
                    {n.category && ` · ${n.category}`} · waiting for its statement
                  </span>
                </span>
                <span className="row-amt">{rm(n.amount)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <NoteSheet note={editing === 'new' ? undefined : editing} onClose={() => setEditing(undefined)}
          onDelete={editing === 'new' ? undefined : () => remove(editing)} />
      )}
    </section>
  )
}

const shortDay = (d: string) => new Date(`${d}T00:00`).toLocaleDateString('en-MY', { day: 'numeric', month: 'short' })

function NoteSheet({ note, onClose, onDelete }: { note?: SpendNote; onClose(): void; onDelete?(): void }) {
  const { backend, changed, toast } = useData()
  const [f, setF] = useState({ date: note?.date ?? today(), amount: note ? String(note.amount) : '', note: note?.note ?? '' })
  const [category, setCategory] = useState<Category | ''>(note?.category ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const amount = Number(f.amount)
  const valid = f.note.trim() !== '' && f.amount.trim() !== '' && amount > 0 && !!f.date

  async function save() {
    setBusy(true)
    setError(undefined)
    try {
      await backend.saveNote({ key: note?.key, date: f.date, amount: Math.round(amount * 100) / 100, note: f.note.trim(), category })
      toast(note ? 'Note saved' : 'Noted: its card fills in when the statement comes')
      changed()
      onClose()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  return (
    <Sheet title={note ? 'Edit note' : 'What was it for?'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) save() }}>
        <div className="two">
          <Field label="Amount (RM)">
            <input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })}
              placeholder="0.00" autoFocus={!note} aria-invalid={f.amount !== '' && !(amount > 0)} />
          </Field>
          <Field label="Date">
            <input type="date" value={f.date} max={today()} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
        </div>
        {f.amount !== '' && !(amount > 0) && <p className="error-text">Type the amount you paid, e.g. 45.90.</p>}
        <Field label="What for">
          <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. Birthday gift for Mei Ling" />
        </Field>
        <div className="field">
          <span className="field-label">Category (optional)</span>
          <CategoryPicker value={category} onChange={setCategory} />
        </div>
        {error && <p className="error-text">{error}</p>}
        <div className="btn-row end">
          {onDelete && (
            <button type="button" className="btn ghost danger push-left" disabled={busy} onClick={onDelete}>
              Delete
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !valid}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Sheet>
  )
}
