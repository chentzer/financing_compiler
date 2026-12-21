import { useState } from 'react'
import { errorText, useData, useLoad } from '../app/context'
import { addToInvestments, goesToInvestments, toInvestments } from '../app/investments'
import { useStored } from '../app/store'
import { dayMonth, monthName, newestFirst, rm, shortDate, signedRm, todayIso } from '../app/format'
import { go, href } from '../app/router'
import { CategoryPicker } from '../components/CategoryPicker'
import { Chips, Empty, ErrorBox, Field, Loading, Sheet } from '../components/ui'
import { IMPORTANCE, STATEMENT_SOURCES, savedIn, type Kind, type Month as MonthT, type MonthSummary, type NewRow, type Row, type Trip } from '../data/Backend'
import { NegativeTrips, WithoutInvested } from './Home'

export function Month({ year, month }: { year?: number; month?: number }) {
  const months = useLoad((b) => b.listMonths())
  const list = months.data ?? []
  const [picking, setPicking] = useState(false)
  const now = new Date()
  const target =
    (year && list.find((m) => m.year === year && m.month === month)) ||
    list.find((m) => m.year === now.getFullYear() && m.month === now.getMonth() + 1) ||
    // The latest month before now: a trip planned ahead makes tabs for future months.
    list.filter((m) => m.year * 12 + m.month <= now.getFullYear() * 12 + now.getMonth() + 1).at(-1) ||
    list.at(-1)

  if (months.error) return <ErrorBox message={months.error} retry={months.reload} />
  if (!months.data) return <Loading />
  if (!target) return <Empty title="No months yet">Upload statements to see a month.</Empty>

  const i = list.findIndex((m) => m.year === target.year && m.month === target.month)
  const prev = list[i - 1]
  const next = list[i + 1]

  return (
    <div className="stack">
      <div className="month-nav" data-tour="month-nav">
        <a className={prev ? 'icon-btn' : 'icon-btn disabled'} href={prev ? href({ name: 'month', ...prev }) : undefined} aria-label="Previous month">
          ‹
        </a>
        <h2>{monthName(target.year, target.month)}</h2>
        <a className={next ? 'icon-btn' : 'icon-btn disabled'} href={next ? href({ name: 'month', ...next }) : undefined} aria-label="Next month">
          ›
        </a>
        <button className="icon-btn" onClick={() => setPicking(true)} aria-label="Choose month and year" title="Choose month and year">
          <CalendarIcon />
        </button>
      </div>
      {picking && <MonthPicker months={list} current={target} onClose={() => setPicking(false)} />}
      <MonthBody year={target.year} month={target.month} />
    </div>
  )
}

function MonthBody({ year, month }: { year: number; month: number }) {
  const load = useLoad(
    async (b) => {
      const [summary, rows] = await Promise.all([b.monthSummary(year, month), b.monthRows(year, month)])
      return { summary, rows }
    },
    [year, month],
  )
  const [editing, setEditing] = useState<Row>()
  const [adding, setAdding] = useState(false)
  const [category, setCategory] = useState<string>()

  const [hidden] = useStored<string[]>('rows.hidden', [])
  // Date filter, kept per month while the app is open (coming back shows the same range).
  const ym = `${year}-${String(month).padStart(2, '0')}`
  const monthEnd = `${ym}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`
  const whole = { from: `${ym}-01`, to: monthEnd }
  // Starts as the whole month (first to last day); narrow it to filter.
  const [range, setRange] = useStored<{ from: string; to: string }>(`month.range.${ym}`, whole)
  if (load.error) return <ErrorBox message={load.error} retry={load.reload} />
  if (!load.data) return <Loading />
  const { summary } = load.data
  const all = load.data.rows.filter((r) => !hidden.includes(r.key)) // deleted, waiting for Undo
  const inRange = (d: string) => (!range.from || d >= range.from) && (!range.to || d <= range.to)
  const rows = all.filter((r) => inRange(r.date))
  const spend = rows.filter((r) => r.kind === 'spend' && !r.trip)
  const earn = rows.filter((r) => r.kind === 'earn')
  const trip = rows.filter((r) => r.trip)

  return (
    <div className="month-grid">
      <Summary s={summary} onCategory={setCategory} />
      <div className="stack">
        <div className="btn-row end">
          <button className="btn fab-mobile" onClick={() => setAdding(true)} aria-label="Add transaction" data-tour="add-row">
            + Add transaction
          </button>
        </div>
        <DateFilter year={year} month={month} range={range} onChange={(r) => setRange({ from: r.from || whole.from, to: r.to || whole.to })} shown={rows} total={all.length} />
        {/* Side by side when there's room, as in the sheet; stacked on a phone. */}
        <div className="lists-pair">
          <RowList title="Spendings" rows={spend} onTap={setEditing} />
          <RowList title="Earnings" rows={earn} onTap={setEditing} />
        </div>
        {trip.length > 0 && <RowList title="Trips" rows={trip} onTap={setEditing} />}
      </div>
      {editing && <EditRow row={editing} onClose={() => setEditing(undefined)} />}
      {adding && <AddRow from={whole.from} to={whole.to} onClose={() => setAdding(false)} />}
      {category !== undefined && (
        <CategorySheet name={category} period={monthName(year, month)} onClose={() => setCategory(undefined)}
          rows={load.data.rows.filter((r) => r.kind === 'spend' && !r.trip && !hidden.includes(r.key) && (r.category || '') === category)}
          onTap={(r) => {
            setCategory(undefined)
            setEditing(r)
          }} />
      )}
    </div>
  )
}

/** From / To dates within the month; while set, the lists show only those days, with their totals. */
function DateFilter({ year, month, range, onChange, shown, total }: {
  year: number
  month: number
  range: { from: string; to: string }
  onChange(r: { from: string; to: string }): void
  shown: Row[]
  total: number
}) {
  const ym = `${year}-${String(month).padStart(2, '0')}`
  const first = `${ym}-01`
  const last = `${ym}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`
  // Filtering only when narrower than the whole month.
  const on = (!!range.from && range.from > first) || (!!range.to && range.to < last)
  const bad = !!(range.from && range.to && range.from > range.to)
  const sum = (k: Kind) => shown.filter((r) => r.kind === k && !r.trip).reduce((a, r) => a + r.amount, 0)
  return (
    <section className="card stack tight date-filter" data-tour="date-filter" aria-label="Filter by date">
      <div className="two">
        <Field label="From">
          <input type="date" value={range.from} min={first} max={range.to || last}
            onChange={(e) => onChange({ ...range, from: e.target.value })} aria-invalid={bad} />
        </Field>
        <Field label="To">
          <input type="date" value={range.to} min={range.from || first} max={last}
            onChange={(e) => onChange({ ...range, to: e.target.value })} aria-invalid={bad} />
        </Field>
      </div>
      {bad && <p className="error-text small">"From" is after "To": nothing can match.</p>}
      {on && (
        <div className="filter-result">
          <span className="small">
            Showing {shown.length} of {total} · spent {rm(sum('spend'))} · earned {rm(sum('earn'))}
          </span>
          <button type="button" className="btn ghost small" onClick={() => onChange({ from: first, to: last })}>
            Whole month
          </button>
        </div>
      )}
    </section>
  )
}

function Summary({ s, onCategory }: { s: MonthSummary; onCategory(name: string): void }) {
  const saved = savedIn({ ...s, trips: s.tripsTotal })
  const maxCat = Math.max(1, ...s.byCategory.map((c) => c.amount))
  const maxImp = Math.max(1, ...s.byImportance.map((c) => c.amount))
  return (
    <section className="card summary">
      <div className="totals">
        <div>
          <span className="label">Earnings</span>
          <span className="amount pos">{rm(s.earnings)}</span>
        </div>
        <div>
          <span className="label">Spendings</span>
          <span className="amount">{rm(s.spendings)}</span>
          <WithoutInvested s={s} />
        </div>
        {s.trips.map((t) => (
          <div key={t.name}>
            <span className="label">{t.name}</span>
            <span className={t.total < 0 ? 'amount neg' : 'amount'}>{rm(t.total)}</span>
          </div>
        ))}
        <div className="final-row">
          <span className="label">Saved in {monthName(s.year, s.month).split(' ')[0]}</span>
          <span className={saved < 0 ? 'amount neg' : 'amount pos'}>{rm(saved)}</span>
        </div>
      </div>
      <p className="muted small">Balance since January: {rm(s.final)}</p>
      <NegativeTrips trips={s.trips} />
      <h3>By Category</h3>
      <Bars items={s.byCategory} max={maxCat} onTap={onCategory} />
      <h3>By Importance</h3>
      <Bars items={s.byImportance} max={maxImp} />
    </section>
  )
}

/** `onTap`: each bar with an amount is a button (e.g. a category opens its purchases). */
export function Bars({ items, max, onTap }: { items: { name: string; amount: number }[]; max: number; onTap?(name: string): void }) {
  return (
    <ul className={onTap ? 'bars tappable' : 'bars'}>
      {items.map((c) => {
        const inner = (
          <>
            <span className="bar-name">{c.name || 'Not set'}</span>
            <span className="bar-track">
              <span className="bar-fill" style={{ width: `${(c.amount / max) * 100}%` }} />
            </span>
            <span className="bar-amt">{c.amount ? rm(c.amount) : '–'}</span>
          </>
        )
        return (
          <li key={c.name || '(blank)'} className={c.amount === 0 ? 'zero' : ''}>
            {onTap && c.amount ? (
              <button type="button" className="bar-btn" onClick={() => onTap(c.name)} aria-label={`${c.name || 'Not set'}: ${rm(c.amount)}, show purchases`}>
                {inner}
              </button>
            ) : inner}
          </li>
        )
      })}
    </ul>
  )
}

/** The spendings of one category (name '' = no category), newest first, with their total. */
export function CategorySheet({ name, period, rows, error, retry, onTap, onClose }: {
  name: string
  period: string
  rows?: Row[]
  error?: string
  retry?(): void
  onTap(r: Row): void
  onClose(): void
}) {
  const total = rows?.reduce((a, r) => a + r.amount, 0) ?? 0
  return (
    <Sheet title={`${name || 'No category'} · ${period}`} onClose={onClose}>
      {error && <ErrorBox message={error} retry={retry} />}
      {!rows && !error && <Loading />}
      {rows && (
        <div className="stack">
          <p className="small">
            <strong>{rows.length} {rows.length === 1 ? 'purchase' : 'purchases'}: {rm(total)}</strong>
          </p>
          <RowList title={name || 'No category'} rows={rows} onTap={onTap} withYear={period.length === 4} />
        </div>
      )}
    </Sheet>
  )
}

/** A year's spendings of one category from every month tab (trip tabs aside, as in By Category). */
export function YearCategorySheet({ year, name, onClose }: { year: number; name: string; onClose(): void }) {
  const load = useLoad((b) => b.allRows().then((rows) => rows.filter((r) =>
    r.kind === 'spend' && !r.trip && r.date.startsWith(`${year}-`) && (r.category || '') === name)), [year, name])
  return (
    <CategorySheet name={name} period={String(year)} rows={load.data} error={load.error} retry={load.reload} onClose={onClose}
      onTap={(r) => {
        onClose()
        go({ name: 'month', year, month: +r.date.slice(5, 7) })
      }} />
  )
}

export function RowList({ title, rows, onTap, withYear }: { title: string; rows: Row[]; onTap(r: Row): void; withYear?: boolean }) {
  return (
    <section className="card flush">
      <h3 className="list-title">
        {title} <span className="muted small">{rows.length}</span>
      </h3>
      {rows.length === 0 ? (
        <p className="muted pad">None.</p>
      ) : (
        <ul className="rows">
          {newestFirst(rows).map((r, i) => (
            <li key={r.key}>
              <button className="row" onClick={() => onTap(r)} data-tour={i === 0 ? 'row' : undefined}>
                <span className="row-date">{withYear ? shortDate(r.date) : dayMonth(r.date)}</span>
                <span className="row-main">
                  <span className="row-item">{r.item}</span>
                  <span className="row-sub">
                    {[r.kind === 'spend' && (r.category || <em key="c">No category</em>), r.importance, r.remarks, r.trip, r.source]
                      .filter(Boolean)
                      .map((x, i) => (
                        <span key={i}>{x}</span>
                      ))}
                  </span>
                </span>
                <span className={r.kind === 'earn' ? 'row-amt pos' : 'row-amt'}>{signedRm(r.amount, r.kind)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Marks a spending as a big purchase: listed on Accounts › Year, totals unchanged. */
export function BigButton({ on, onChange }: { on: boolean; onChange(on: boolean): void }) {
  return (
    <button type="button" className={on ? 'btn big-btn on' : 'btn big-btn'} aria-pressed={on} onClick={() => onChange(!on)}>
      <span aria-hidden>{on ? '★' : '☆'}</span> {on ? 'Big purchase' : 'Mark as big purchase'}
    </button>
  )
}

export function EditRow({ row, onClose }: { row: Row; onClose(): void }) {
  const { backend, changed, toast, later } = useData()
  const [, setHidden] = useStored<string[]>('rows.hidden', [])
  const [f, setF] = useState({
    date: row.date, item: row.item, category: row.category, importance: row.importance, remarks: row.remarks, source: row.source,
  })
  const [amount, setAmount] = useState(String(row.amount))
  const trips = useLoad((b) => b.getSettings().then((s) => [...s.trips].sort((x, y) => y.start.localeCompare(x.start)))) // newest first
  const bigNow = useLoad((b) => b.bigKeys().then((k) => k.includes(row.key)), [row.key])
  const [big, setBig] = useState<boolean>()
  const isBig = big ?? bigNow.data ?? false
  const [moveTo, setMoveTo] = useState(row.trip ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const isSpend = row.kind === 'spend'
  const byHand = row.key.startsWith('manual:') // typed straight into the sheet: no key to find it by

  function remove() {
    // Gone from the list now; deleted in Google after a few seconds unless undone.
    setHidden((h) => [...h, row.key])
    onClose()
    later('Transaction deleted', () => backend.deleteRow(row.key), () => setHidden((h) => h.filter((k) => k !== row.key)))
  }

  async function save() {
    setBusy(true)
    try {
      const common = { date: f.date !== row.date ? f.date : undefined, amount: Number(amount) !== row.amount ? Number(amount) : undefined }
      await backend.editRow(row.key, isSpend ? { ...f, ...common, date: common.date } : { item: f.item, remarks: f.remarks, source: f.source, ...common })
      if (big !== undefined && big !== bigNow.data) await backend.setBig({ key: row.key, date: f.date, item: f.item, amount: Number(amount) }, big)
      if (moveTo !== (row.trip ?? '')) await backend.moveRow(row.key, moveTo || null)
      // An investment category: off the month, onto the year's investment sheet.
      const invest = !moveTo && goesToInvestments({ ...row, category: f.category, trip: undefined })
        ? await toInvestments(backend, { key: row.key, date: f.date, item: f.item, amount: Number(amount), remarks: f.remarks }) : ''
      const otherMonth = common.date && common.date.slice(0, 7) !== row.date.slice(0, 7)
      toast(invest ? `Moved to ${invest}` : moveTo !== (row.trip ?? '') ? (moveTo ? `Moved to ${moveTo}` : 'Moved back to its month') : otherMonth ? `Moved to ${monthName(+common.date!.slice(0, 4), +common.date!.slice(5, 7))}` : 'Row updated')
      changed()
      onClose()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  return (
    <Sheet title={`${dayMonth(row.date)} · ${signedRm(row.amount, row.kind)}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <p className="muted small">
          {row.source}
          {row.trip ? ` · ${row.trip}` : ''}
        </p>
        <div className="two">
          <Field label="Date" hint={row.trip ? undefined : 'Another month moves it there'}>
            <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required />
          </Field>
          <Field label="Amount (RM)">
            <input type="number" inputMode="decimal" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </Field>
        </div>
        <Field label="Item">
          <input value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })} />
        </Field>
        {isSpend && (
          <>
            <Field label="Category">
              <CategoryPicker value={f.category} onChange={(v) => setF({ ...f, category: v })} />
            </Field>
            <Field label="Importance">
              <Chips label="Importance" options={IMPORTANCE} value={f.importance} onChange={(v) => setF({ ...f, importance: v })} />
            </Field>
            {!byHand && <BigButton on={isBig} onChange={setBig} />}
          </>
        )}
        <SourceField value={f.source} onChange={(source) => setF({ ...f, source })} />
        <Field label="Remarks" hint="Your own note">
          <input value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} />
        </Field>
        {!byHand && (trips.data?.length ?? 0) > 0 && (
          <Field label="Trip" hint={isSpend ? "Move this spending onto a trip's tab" : 'Move it to a trip as paid back to you'}>
            <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
              <option value="">Not on a trip (its month)</option>
              {trips.data!.map((t) => (
                <option key={t.name}>{t.name}</option>
              ))}
            </select>
          </Field>
        )}
        {byHand && <p className="muted small">This row was typed straight into the sheet, so edit it there.</p>}
        {error && <p className="error-text">{error}</p>}
        {!byHand && (
          <button type="button" className="btn ghost danger" onClick={remove}>
            Delete transaction
          </button>
        )}
        <div className="btn-row end">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || byHand || !f.item.trim() || !(Number(amount) > 0) || !f.date}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}

const SOURCES = [...STATEMENT_SOURCES.map((s) => s.label), 'Cash']

/** Bank, wallet or anything you type (e.g. "Cash"). */
function SourceField({ value, onChange }: { value: string; onChange(v: string): void }) {
  return (
    <Field label="Source" hint="Bank or wallet it's from">
      <input value={value} onChange={(e) => onChange(e.target.value)} list="sources" placeholder="e.g. Maybank, Cash" />
      <datalist id="sources">
        {SOURCES.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </Field>
  )
}

/** Starts on today if that's between `from` and `to` (the month, or the trip's days), else on `from`. `onTrip`: already picked. */
export function AddRow({ from, to, onTrip, onClose }: { from: string; to: string; onTrip?: string; onClose(): void }) {
  const { backend, changed, toast } = useData()
  const trips = useLoad((b) => b.getSettings().then((s) => [...s.trips].sort((x, y) => y.start.localeCompare(x.start)))) // newest first
  const today = todayIso()
  const [f, setF] = useState<NewRow>({
    kind: 'spend', date: today >= from && today <= to ? today : from, item: '', amount: 0,
    category: '', importance: '', source: '', remarks: '', trip: onTrip ?? '',
  })
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const isSpend = f.kind === 'spend'
  const trip: Trip | undefined = trips.data?.find((t) => t.name === f.trip)
  const valid = f.item.trim() !== '' && Number(amount) > 0 && !!f.date

  async function save() {
    setBusy(true)
    setError(undefined)
    try {
      if (goesToInvestments({ kind: f.kind, category: f.category ?? '', trip: f.trip || undefined, key: '' })) {
        toast(`Added to ${await addToInvestments(backend, { date: f.date, item: f.item, amount: Number(amount), remarks: f.remarks ?? '' })}`)
        changed()
        onClose()
        return
      }
      await backend.addRow({ ...f, amount: Number(amount), trip: f.trip || undefined,
        currency: isSpend && trip ? f.currency || undefined : undefined })
      toast(f.trip ? (isSpend ? `Added to ${f.trip}` : `Added to ${f.trip} as paid back to you`) : 'Added')
      changed()
      onClose()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  return (
    <Sheet title="Add transaction" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) save()
        }}
      >
        <Chips<Kind>
          label="Spending or earning"
          options={['spend', 'earn']}
          value={f.kind}
          onChange={(k) => setF({ ...f, kind: k || f.kind })}
          names={{ spend: 'Spending', earn: 'Earning' }}
        />
        <div className="two">
          <Field label="Date">
            <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
          <Field label={`Amount (${(isSpend && f.currency) || 'RM'})`}>
            <input type="number" inputMode="decimal" step="0.01" min="0" value={amount}
              onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
          </Field>
        </div>
        <Field label="Item">
          <input value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })} placeholder="e.g. Dinner" autoFocus />
        </Field>
        {(trips.data?.length ?? 0) > 0 && (
          <Field label="Trip" hint={isSpend ? undefined : 'Money in on a trip is "paid back to you"'}>
            <select value={f.trip} onChange={(e) => setF({ ...f, trip: e.target.value, currency: '' })}>
              <option value="">Not on a trip</option>
              {trips.data!.map((t) => (
                <option key={t.name}>{t.name}</option>
              ))}
            </select>
          </Field>
        )}
        {isSpend && trip && trip.currencies.length > 0 && (
          <Field label="Paid in">
            <Chips<string>
              label="Currency"
              options={['RM', ...trip.currencies.map((c) => c.code)]}
              value={f.currency || 'RM'}
              onChange={(c) => setF({ ...f, currency: c && c !== 'RM' ? c : '' })}
            />
          </Field>
        )}
        {isSpend && (
          <>
            <Field label="Category">
              <CategoryPicker value={f.category ?? ''} onChange={(v) => setF({ ...f, category: v })} />
            </Field>
            <Field label="Importance" hint="Optional">
              <Chips label="Importance" options={IMPORTANCE} value={f.importance ?? ''} onChange={(v) => setF({ ...f, importance: v })} />
            </Field>
          </>
        )}
        {!(isSpend && f.currency) && !(f.trip && !isSpend) && (
          <SourceField value={f.source ?? ''} onChange={(source) => setF({ ...f, source })} />
        )}
        <Field label="Remarks" hint="Optional">
          <input value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} />
        </Field>
        {error && <p className="error-text">{error}</p>}
        <div className="btn-row end">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !valid}>
            {busy ? 'Adding…' : 'Add'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function CalendarIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </svg>
  )
}

/** Pick a year, then a month; months without a tab are greyed out. */
function MonthPicker({ months, current, onClose }: { months: MonthT[]; current: MonthT; onClose(): void }) {
  const years = [...new Set(months.map((m) => m.year))].sort((a, b) => a - b)
  const [year, setYear] = useState(current.year)
  const yi = years.indexOf(year)
  const has = (m: number) => months.some((x) => x.year === year && x.month === m)
  return (
    <Sheet title="Choose a month" onClose={onClose}>
      <div className="stack">
        <div className="month-nav picker-year">
          <button className="icon-btn" disabled={yi <= 0} onClick={() => setYear(years[yi - 1])} aria-label="Previous year">
            ‹
          </button>
          <h2>{year}</h2>
          <button className="icon-btn" disabled={yi >= years.length - 1} onClick={() => setYear(years[yi + 1])} aria-label="Next year">
            ›
          </button>
        </div>
        <div className="month-picker">
          {SHORT_MONTHS.map((name, i) => {
            const m = i + 1
            const on = year === current.year && m === current.month
            return (
              <button
                key={name}
                className={on ? 'chip on' : 'chip'}
                disabled={!has(m)}
                onClick={() => {
                  go({ name: 'month', year, month: m })
                  onClose()
                }}
              >
                {name}
              </button>
            )
          })}
        </div>
        <p className="muted small">Greyed-out months have no tab yet.</p>
      </div>
    </Sheet>
  )
}
