import { useEffect, useState } from 'react'
import { errorText, useData, useLoad } from '../app/context'
import { matchNotes } from '../app/notes'
import { moveTagged, toInvestments } from '../app/investments'
import { useStored } from '../app/store'
import { rm, shortDate, signedRm } from '../app/format'
import { href } from '../app/router'
import { CategoryPicker } from '../components/CategoryPicker'
import { Chips, Empty, ErrorBox, Field, Loading } from '../components/ui'
import { IMPORTANCE, STATEMENT_SOURCES, isInvestCategory, type Card, type Category, type Importance, type SpendNote } from '../data/Backend'
import { BigButton } from './Month'

export function Cards() {
  const { later } = useData()
  const load = useLoad((b) => b.listCards())
  const notes = useLoad((b) => b.listNotes())
  // Cards passed with "Later" in this visit; they stay open for next time.
  const [passed, setPassed] = useState<string[]>([])
  // Cards answered: hidden at once; the answer is written a few seconds later unless undone.
  const [gone, setGone] = useStored<string[]>('cards.gone', [])

  /** Show the next card now; write this one's answer behind it (with Undo). */
  function done(card: Card, message: string, write: () => Promise<void>) {
    setGone((g) => [...g, card.key])
    const show = () => setGone((g) => g.filter((k) => k !== card.key))
    // A write that fails brings its card back, so the screen and the badge stay true.
    later(message, () => write().catch((e) => { show(); throw e }), show)
  }

  if (load.error) return <ErrorBox message={load.error} retry={load.reload} />
  if (!load.data) return <Loading />

  const cards = load.data.filter((c) => !gone.includes(c.key))
  const left = cards.filter((c) => !passed.includes(c.key))
  const card = left[0]

  if (!card) {
    return cards.length === 0 ? (
      <Empty title="All caught up">
        <p>Every recorded row has what it needs.</p>
        <a className="btn" href={href({ name: 'home' })}>
          Home
        </a>
      </Empty>
    ) : (
      <Empty title="That's all for now">
        <p>
          {cards.length} {cards.length === 1 ? 'card is' : 'cards are'} left for later. They stay in the To Update tab
          and come back next time.
        </p>
        <div className="btn-row center">
          <button className="btn" onClick={() => setPassed([])}>
            Go through them again
          </button>
          <a className="btn primary" href={href({ name: 'home' })}>
            Home
          </a>
        </div>
      </Empty>
    )
  }

  const matched = matchNotes(cards, notes.data ?? [])
  const n = cards.length - left.length + 1
  return (
    <div className="stack">
      <div className="progress" aria-label={`Card ${n} of ${cards.length}`}>
        <span>
          {n} of {cards.length}
        </span>
        <div className="bar">
          <div style={{ width: `${((n - 1) / cards.length) * 100}%` }} />
        </div>
      </div>
      <CardForm key={card.key} card={card} note={matched.get(card.key)} onLater={() => setPassed((p) => [...p, card.key])} onDone={(message, write) => done(card, message, write)} />
    </div>
  )
}

function CardForm({ card, note, onLater, onDone }: {
  card: Card
  /** What you noted when you paid: fills in the answers (you still check and Save). */
  note?: SpendNote
  onLater(): void
  onDone(message: string, write: () => Promise<void>): void
}) {
  const { backend, changed } = useData()
  const needsPurpose = card.needs.includes('purpose')
  const needsCategory = card.needs.includes('category')
  const isSpend = card.kind === 'spend'
  const [big, setBig] = useState(false)
  const markBig = () => (big ? backend.setBig({ key: card.key, date: card.date, item: (needsPurpose && item.trim()) || card.item, amount: Math.abs(card.amount) }, true) : Promise.resolve())

  const [item, setItem] = useState(needsPurpose && note ? note.note : '')
  const [category, setCategory] = useState<Category | ''>(card.category || (isSpend && note?.category) || '')
  // Other payments that day, to help you remember this one.
  const sameDay = useLoad((b) => {
    const [y, m] = card.date.split('-').map(Number)
    return b.monthRows(y, m).then((rows) => rows.filter((r) => r.date === card.date && r.key !== card.key))
  })
  /** A matched note is used up once its card is answered. */
  const dropNote = async () => {
    if (note) await backend.deleteNote(note.key)
  }
  const [importance, setImportance] = useState<Importance | ''>(card.importance)
  const [same, setSame] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [suggested, setSuggested] = useState<Category[]>([])
  // "Move to trip": trips whose dates hold this payment first.
  const trips = useLoad((b) => b.getSettings().then((s) => s.trips))
  const onTrip = (t: { start: string; end: string }) => card.date >= t.start && card.date <= t.end
  const tripList = [...(trips.data ?? [])].sort((a, b) => Number(onTrip(b)) - Number(onTrip(a)) || b.start.localeCompare(a.start))
  const [moving, setMoving] = useState(false)
  const [trip, setTrip] = useState('')
  // A Splitwise row that may also be on a statement: answered first (Same / Different).
  const [different, setDifferent] = useState(false)
  const twinOpen = !!card.twin && !different
  // A bank row that may be a Splitwise bill or payment, where only your share counts (the card is the bank row's).
  const settling = !!card.twin && card.source !== 'Splitwise'
  const twinOnly = !!card.twin && !needsPurpose && !needsCategory // nothing else to ask
  /** "Different" answered here: remembered along with whatever closes the card. */
  const keepTwin = async () => {
    if (card.twin && different) await backend.keepBoth(card.key, card.twin.key, false)
  }

  // Suggestions from your past rows and the shop name; they follow what you type.
  useEffect(() => {
    if (!needsCategory || !isSpend) return
    let live = true
    const t = setTimeout(() => {
      backend.suggestCategories(card.key, item.trim()).then((c) => live && setSuggested(c), () => {})
    }, item ? 300 : 0)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [backend, card.key, item, needsCategory, isSpend])

  const who = card.remarks ? card.remarks.replace(/^(To|From) /, '') : card.statement
  const direction = card.counterparty ? (isSpend ? 'to' : 'from') : 'at'
  const complete = (!needsPurpose || item.trim() !== '') && (!needsCategory || category !== '')

  async function act(what: 'save' | 'later' | 'notmine' | 'skip' | 'trip' | 'same' | 'different') {
    setError(undefined)
    if (what === 'same') {
      onDone(settling ? 'Removed: only your share in Splitwise counts'
        : `Removed: the ${card.twin?.text.replace(/^\S+ /, '').split(' RM ')[0] || 'bank'} row is kept`, () => backend.notMine(card.key))
      return
    }
    if (what === 'different') {
      if (needsPurpose || needsCategory) setDifferent(true)
      else onDone('Kept both', () => backend.keepBoth(card.key, card.twin!.key, true))
      return
    }
    if (what === 'trip') {
      const to = trip || tripList[0]?.name
      if (!to) return
      const answer = {
        item: needsPurpose && item.trim() ? item.trim() : undefined,
        category: isSpend ? category : undefined,
        importance: isSpend ? importance : undefined,
        sameForEvery: same && complete,
      }
      // Your answers so far go with it; the card is closed either way.
      onDone(`Moved to ${to}`, async () => {
        await keepTwin()
        if (complete) await backend.saveCard(card.key, answer)
        else await backend.keepAsIs(card.key)
        await backend.moveRow(card.key, to)
        await markBig()
        await dropNote()
        if (answer.sameForEvery) changed() // the new rule closed other cards too
      })
      return
    }
    if (what === 'later') {
      setBusy(true)
      try {
        await backend.skipCard(card.key) // this device only: instant
        onLater()
      } catch (e) {
        setError(errorText(e))
        setBusy(false)
      }
      return
    }
    // The next card shows straight away; the answer is written to Google behind it.
    if (what === 'save') {
      const answer = {
        item: needsPurpose ? item.trim() : undefined,
        category: isSpend ? category : undefined,
        importance: isSpend ? importance : undefined,
        sameForEvery: same,
      }
      const invest = isSpend && isInvestCategory(category) // off the month, onto the year's investment sheet
      onDone(`${same ? `Saved, and added a rule for ${who}` : 'Saved'}${invest ? ' · moved to investments' : ''}`, async () => {
        await keepTwin()
        await backend.saveCard(card.key, answer)
        await markBig()
        await dropNote()
        if (invest) {
          await toInvestments(backend, { key: card.key, date: card.date, item: answer.item || card.item, amount: card.amount, remarks: card.remarks })
          if (same) await moveTagged(backend) // the rule tagged other open cards' rows too
          changed()
        } else if (same) changed() // the new rule closed other cards too
      })
    } else if (what === 'skip') {
      onDone('Skipped: kept as recorded', async () => {
        await keepTwin()
        await backend.keepAsIs(card.key)
      })
    } else {
      onDone('Removed: not yours', () => backend.notMine(card.key))
    }
  }

  return (
    <form
      className="card update-card"
      onSubmit={(e) => {
        e.preventDefault()
        if (complete && !twinOpen) act('save')
      }}
    >
      <div className="uc-top">
        <span className="muted">{shortDate(card.date)}</span>
        {card.source && <span className="pill">{card.source}</span>}
      </div>
      <div className={isSpend ? 'uc-amount neg' : 'uc-amount pos'}>{signedRm(card.amount, card.kind, card.currency)}</div>
      {card.remarks && <div className="uc-who">{card.remarks}</div>}
      <dl className="uc-meta">
        <dt>Source</dt>
        <dd>{sourceName(card.source) || <span className="muted">Not recorded</span>}</dd>
        <dt>Statement</dt>
        <dd className="mono">{card.statement}</dd>
        <dt>Recorded as</dt>
        <dd>
          {card.item}
          {card.category && <span className="muted"> · {card.category}</span>}
          {card.trip && <span className="muted"> · {card.trip}</span>}
        </dd>
      </dl>

      {note && (
        <p className="note-hint">
          <strong>Your note</strong> ({shortDate(note.date)}, {rm(note.amount)}): {note.note}
          {note.category && ` · ${note.category}`}
        </p>
      )}
      {!!sameDay.data?.length && (
        <p className="muted small">
          Same day: {sameDay.data.slice(0, 5).map((r) => `${r.item} ${rm(Math.abs(r.amount))}`).join(' · ')}
          {sameDay.data.length > 5 && ` and ${sameDay.data.length - 5} more`}
        </p>
      )}

      {card.twin && twinOpen && (
        <div className="twin-box" role="group" aria-labelledby={`twin-${card.key}`}>
          <p id={`twin-${card.key}`}>
            {settling ? (
              <><strong>In Splitwise?</strong> This may be the same money as this Splitwise row, where only your share counts:</>
            ) : (
              <><strong>Also on a statement?</strong> This Splitwise row may be the same money as:</>
            )}
          </p>
          <p className="mono small">{card.twin.text.replace(/^\d{4}-\d{2}-\d{2}/, (d) => shortDate(d))}</p>
          <div className="btn-row">
            <button type="button" className="btn primary" disabled={busy} onClick={() => act('same')}>
              Same: remove this one
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => act('different')}>
              Different
            </button>
          </div>
        </div>
      )}

      {needsPurpose && (
        <Field label="What was it for?">
          <input
            value={item}
            onChange={(e) => setItem(e.target.value)}
            placeholder={isSpend ? 'e.g. Lunch, Concert tickets' : 'e.g. Paid back for dinner'}
            autoFocus
            enterKeyHint="done"
          />
        </Field>
      )}
      {needsCategory && isSpend && (
        <Field label="Category">
          <CategoryPicker value={category} onChange={setCategory} suggested={suggested} />
        </Field>
      )}
      {isSpend && !twinOnly && (
        <Field label="Importance" hint="Optional">
          <Chips label="Importance" options={IMPORTANCE} value={importance} onChange={setImportance} />
        </Field>
      )}

      {isSpend && !twinOnly && <BigButton on={big} onChange={setBig} />}

      {!twinOnly && <label className="toggle">
        <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} disabled={!complete} />
        <span className="switch" aria-hidden />
        <span>
          Same for every payment {direction} <strong>{who}</strong> from now on
        </span>
      </label>}

      {moving && tripList.length > 0 && (
        <div className="btn-row">
          <select value={trip || tripList[0].name} onChange={(e) => setTrip(e.target.value)} aria-label="Trip" className="grow">
            {tripList.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name}{onTrip(t) ? ' (these dates)' : ''}
              </option>
            ))}
          </select>
          <button type="button" className="btn primary" disabled={busy} onClick={() => act('trip')}>
            Move
          </button>
        </div>
      )}

      {error && <p className="error-text">{error}</p>}

      <div className="uc-actions" data-tour="card-actions">
        {tripList.length > 0 && !twinOnly && (
          <button type="button" className="btn" disabled={busy || twinOpen} onClick={() => setMoving((m) => !m)}
            title={isSpend ? "Put this spending on a trip's tab" : "Put this on a trip's tab as paid back to you"}>
            ✈ Trip
          </button>
        )}
        {!twinOnly && <button type="button" className="btn ghost danger" disabled={busy} onClick={() => act('notmine')}>
          Not mine
        </button>}
        {!twinOnly && <button type="button" className="btn" disabled={busy || twinOpen} onClick={() => act('skip')}
          title="Keep the row as recorded and don't ask again">
          Skip
        </button>}
        <button type="button" className="btn" disabled={busy} onClick={() => act('later')}
          title="Come back to this card next time">
          Later
        </button>
        {!twinOnly && <button className="btn primary" disabled={busy || !complete || twinOpen}>
          Save
        </button>}
      </div>
    </form>
  )
}

/** "tng" or "TNG" → "Touch 'n Go eWallet"; anything else (e.g. "Cash") as it is. */
function sourceName(source: string): string {
  const s = source.trim()
  const known = STATEMENT_SOURCES.find((x) => x.key === s.toLowerCase() || x.label.toLowerCase() === s.toLowerCase())
  if (known) return known.label
  if (/^tng$/i.test(s)) return "Touch 'n Go eWallet"
  return s
}
