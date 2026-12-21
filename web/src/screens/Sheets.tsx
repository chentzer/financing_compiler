import { useState } from 'react'
import { errorText, useData, useLoad } from '../app/context'
import { newestFirst, rm, shortDate, todayIso } from '../app/format'
import { go, href, type Route } from '../app/router'
import { moveTagged } from '../app/investments'
import { Chips, Empty, ErrorBox, Field, Loading, Sheet } from '../components/ui'
import { INVESTMENTS, MY_LISTS, OTHER_EVENTS, countsAs, isInvestCategory, isInvestment, sheetCategory, sheetKind, type CustomSheet, type SheetKind, type SheetRow, type SheetTable, type SheetTableRows, type YearSummary } from '../data/Backend'

const COUNTS: Record<ReturnType<typeof countsAs>, string> = {
  earnings: 'Counts as earnings',
  spending: 'Counts as spending',
  '': 'Not counted in totals',
}
const CURRENCIES = ['RM', 'SGD', 'JPY', 'USD', 'THB', 'KRW', 'TWD', 'HKD', 'CNY', 'IDR', 'EUR', 'GBP', 'AUD']

function money(amount: number, currency: string): string {
  const n = amount.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return currency.toUpperCase() === 'RM' || currency.toUpperCase() === 'MYR' ? `RM ${n}` : `${n} ${currency}`
}

type Section = 'sheets' | 'investments' | 'events'

/** The group an event gets from its name alone. */
function autoGroup(name: string): string {
  const g = sheetCategory({ name: name.trim() })
  return g === MY_LISTS ? OTHER_EVENTS : g
}

/** On: the sheet's RM tables are added to the year's earnings or spending (Year End Summary, Home). */
function CountsToggle({ sheet, onChange, disabled }: { sheet: Pick<CustomSheet, 'name' | 'category' | 'counts'>; onChange(v: CustomSheet['counts']): void; disabled?: boolean }) {
  const value = countsAs(sheet)
  // Investments never count: the transfer out is already spending (see the Investments card).
  if (isInvestment(sheet)) return null
  return (
    <div className="stack tight">
      <label className="toggle">
        <input type="checkbox" checked={value !== ''} disabled={disabled}
          onChange={(e) => onChange(e.target.checked ? 'earnings' : '')} />
        <span className="switch" aria-hidden />
        <span>
          Count in the year's totals
          <span className="muted small"> · {value ? 'its RM tables are added to the Year End Summary and Home' : 'kept for reference only'}</span>
        </span>
      </label>
      {value !== '' && (
        <Chips<'earnings' | 'spending'> label="Counts as" options={['earnings', 'spending']} value={value as 'earnings' | 'spending'}
          names={{ earnings: 'As earnings', spending: 'As spending' }}
          onChange={(v) => !disabled && onChange(v || value)} />
      )}
    </div>
  )
}

/** Where a page's "back" goes, and where a sheet of each kind lives. */
const LIST: Record<Section, { route: Route; back: string }> = {
  investments: { route: { name: 'investments' }, back: 'All investments' },
  events: { route: { name: 'trips' }, back: 'All events' },
  sheets: { route: { name: 'sheets' }, back: 'My lists' },
}
const SECTION_OF: Record<SheetKind, Section> = { investments: 'investments', events: 'events', lists: 'sheets' }

/** Your own sheets: tabs made of tables you define. Investments and lists you refer to are listed here; events
 * (Chinese New Year) are listed with the trips (Trips.tsx, EventSheets). */
export function Sheets({ sheet, section = 'sheets' }: { sheet?: string; section?: Section }) {
  if (sheet) return <SheetView name={sheet} section={section} />
  return section === 'investments' ? <InvestList /> : <MyLists />
}

function InvestList() {
  const load = useLoad((b) => b.listSheets())
  const [adding, setAdding] = useState(false)
  if (load.error) return <ErrorBox message={load.error} retry={load.reload} />
  if (!load.data) return <Loading />
  const mine = load.data.filter(isInvestment)
  return (
    <div className="stack">
      <p className="muted">
        Your investment sheets: what you put in, took out or earned, in tables of your own. Any sheet in the Investments category shows here.
      </p>
      <InvestSavings />
      <div className="btn-row">
        <button className="btn primary" onClick={() => setAdding(true)}>+ New investment sheet</button>
      </div>
      {mine.length === 0
        ? <Empty title="No investment sheets yet">Make one, or set a sheet's category to Investments.</Empty>
        : <YearRows title="Sheets" sheets={mine} section="investments" />}
      {adding && <SheetForm existing={load.data} section="investments" onClose={() => setAdding(false)} />}
    </div>
  )
}

/** Lists you only refer to, by name. With just one, it opens straight away. */
function MyLists() {
  const load = useLoad((b) => b.listSheets())
  const [adding, setAdding] = useState(false)
  if (load.error) return <ErrorBox message={load.error} retry={load.reload} />
  if (!load.data) return <Loading />
  const mine = load.data.filter((s) => sheetKind(s) === 'lists').sort((a, b) => a.name.localeCompare(b.name))
  return (
    <div className="stack">
      {mine.length === 0 && <Empty title="No lists yet">Make one for anything you refer to, like what you expect to spend each month.</Empty>}
      {mine.length === 1 && <SheetView key={mine[0].name} name={mine[0].name} section="sheets" />}
      {mine.length > 1 && (
        <section className="card flush">
          <ul className="rows">
            {mine.map((s) => (
              <li key={s.name}>
                <a className="row" href={href({ name: 'sheets', sheet: s.name })}>
                  <span className="row-main"><span className="row-item">{s.name}</span></span>
                  <span className="chev" aria-hidden>›</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="btn-row">
        <button className={mine.length === 1 ? 'btn' : 'btn primary'} onClick={() => setAdding(true)}>+ New list</button>
      </div>
      {adding && <SheetForm existing={load.data} section="sheets" onClose={() => setAdding(false)} />}
    </div>
  )
}

/** Events that aren't trips, each kind together (every year's Chinese New Year). */
export function EventSheets({ sheets }: { sheets: CustomSheet[] }) {
  const mine = sheets.filter((s) => sheetKind(s) === 'events')
  const groups = [...new Set(mine.map(sheetCategory))].sort((a, b) => a.localeCompare(b))
  return groups.map((g) => <YearRows key={g} title={g} sheets={mine.filter((s) => sheetCategory(s) === g)} section="events" />)
}

function YearRows({ title, sheets, section }: { title: string; sheets: CustomSheet[]; section: 'investments' | 'events' }) {
  return (
    <section className="card flush">
      <h3 className="list-title">{title}</h3>
      <ul className="rows">
        {[...sheets].sort((a, b) => b.year - a.year || a.name.localeCompare(b.name)).map((s) => (
          <li key={s.name}>
            <a className="row" href={href({ name: section, sheet: s.name })} aria-label={`${s.name}, ${s.year}`}>
              <span className="row-date year">{s.year}</span>
              <span className="row-main">
                {/* The year is enough, unless two sheets here share it or it's a mixed group. */}
                {(title === OTHER_EVENTS || sheets.filter((x) => x.year === s.year).length > 1) && <span className="row-item">{s.name}</span>}
                {section === 'events' && (
                  <span className="row-sub"><span className={countsAs(s) ? 'pos' : ''}>{COUNTS[countsAs(s)]}</span></span>
                )}
              </span>
              <span className="chev" aria-hidden>›</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** `only`: shown as the whole My lists page, so there is no list to go back to. */
function SheetView({ name, section }: { name: string; section: Section }) {
  const { backend, changed, toast } = useData()
  const [saving, setSaving] = useState(false)
  const sheets = useLoad((b) => b.listSheets())
  const load = useLoad((b) => b.sheetRows(name), [name])
  const [editing, setEditing] = useState(false)
  const [row, setRow] = useState<{ table: SheetTableRows; row?: SheetRow }>()
  const link = useLoad((b) => b.sheetLink(name), [name])
  const sheet = sheets.data?.find((s) => s.name === name)

  if (load.error || sheets.error) return <ErrorBox message={(load.error ?? sheets.error)!} retry={load.reload} />
  if (!load.data || !sheets.data) return <Loading />
  if (!sheet) return <Empty title="Sheet not found"><a className="btn" href={href(LIST[section].route)}>{LIST[section].back}</a></Empty>
  const isList = sheetKind(sheet) === 'lists'

  return (
    <div className="stack">
      <div className="btn-row">
        {link.data && (
          <a className="btn ghost push-left-auto" href={link.data} target="_blank" rel="noreferrer"
            title="Edit this sheet yourself in Google Sheets">
            Open in Google Sheets ↗
          </a>
        )}
        <button className={link.data ? 'btn' : 'btn push-left-auto'} onClick={() => setEditing(true)}>
          {isList ? 'Edit list' : 'Edit sheet'}
        </button>
      </div>
      <h2 className="grow">
        {sheet.name}{!isList && <span className="muted small"> {sheet.year} · {sheetCategory(sheet)}{isInvestment(sheet) ? '' : ` · ${COUNTS[countsAs(sheet)]}`}</span>}
      </h2>
      {sheetKind(sheet) === 'events' && <section className="card">
        <CountsToggle sheet={sheet} disabled={saving} onChange={async (counts) => {
          setSaving(true)
          try {
            await backend.saveSheet({ ...sheet, counts }, sheet.name)
            toast(COUNTS[countsAs({ ...sheet, counts })])
            changed()
          } catch (e) {
            toast(errorText(e))
          } finally {
            setSaving(false)
          }
        }} />
      </section>}
      <div className="lists-pair">
        {load.data.map((t) => (
          <section key={t.index} className="card flush">
            <h3 className="list-title">
              {t.name} <span className="muted small">{t.rows.length}</span>
              <span className="push-right">{money(t.total, t.currency)}</span>
            </h3>
            {t.rows.length === 0 ? (
              <p className="muted pad">None yet.</p>
            ) : (
              <ul className="rows">
                {newestFirst(t.rows).map((r) => (
                  <li key={r.key || `${r.date}-${r.item}`}>
                    <button className="row" onClick={() => r.key && setRow({ table: t, row: r })} disabled={!r.key}>
                      <span className="row-date">{r.date ? shortDate(r.date) : ''}</span>
                      <span className="row-main">
                        <span className="row-item">{r.item || '—'}</span>
                        {r.remarks && <span className="row-sub">{r.remarks}</span>}
                      </span>
                      <span className="row-amt pos">{money(r.amount, t.currency)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="pad">
              <button className="btn" onClick={() => setRow({ table: t })}>
                + Add to {t.name}
              </button>
            </div>
          </section>
        ))}
      </div>
      {editing && <SheetForm sheet={sheet} existing={sheets.data} section={section} onClose={() => setEditing(false)} />}
      {row && <RowForm sheet={sheet} table={row.table} row={row.row} onClose={() => setRow(undefined)} />}
    </div>
  )
}

export function SheetForm({ sheet, existing, section, onClose }: { sheet?: CustomSheet; existing: CustomSheet[]; section: Section; onClose(): void }) {
  const { backend, changed, toast } = useData()
  const kind0: SheetKind = sheet ? sheetKind(sheet) : section === 'sheets' ? 'lists' : section
  const [isList, setIsList] = useState(kind0 === 'lists')
  const [s, setS] = useState<CustomSheet>(
    sheet ? { ...sheet, category: kind0 === 'lists' ? '' : sheetCategory(sheet) } : {
      name: '', year: new Date().getFullYear(), counts: '', category: section === 'investments' ? INVESTMENTS : '',
      tables: [{ name: 'Table 1', currency: 'RM', label: 'Item' }],
    },
  )
  const categories = [...new Set([INVESTMENTS, ...existing.map(sheetCategory)])].filter((c) => c !== MY_LISTS).sort()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [deleting, setDeleting] = useState(false)
  const kept = sheet?.tables.length ?? 0

  async function remove(deleteTab: boolean) {
    if (!sheet) return
    setBusy(true)
    setError(undefined)
    try {
      await backend.deleteSheet(sheet.name, deleteTab)
      toast(deleteTab ? `Deleted "${sheet.name}"` : `"${sheet.name}" removed from the app (its tab is kept)`)
      changed()
      onClose()
      go(LIST[section].route)
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  } // existing tables can be renamed, not removed (their rows stay in place)
  const taken = existing.some((x) => x.name.toLowerCase() === s.name.trim().toLowerCase() && x.name !== sheet?.name)
  const reserved = /^(january|february|march|april|may|june|july|august|september|october|november|december) \d{4}$|^(to update|year end summary)$/i.test(s.name.trim())
  const valid = s.name.trim() && !taken && !reserved && s.tables.length > 0 && s.tables.every((t) => t.name.trim())

  function setTable(i: number, t: Partial<SheetTable>) {
    setS({ ...s, tables: s.tables.map((x, j) => (j === i ? { ...x, ...t } : x)) })
  }

  async function save() {
    setBusy(true)
    setError(undefined)
    try {
      const clean = { ...s, name: s.name.trim(), category: isList ? MY_LISTS : (s.category ?? '').trim() || autoGroup(s.name), counts: isList ? '' as const : s.counts, tables: s.tables.map((t) => ({ name: t.name.trim(), currency: t.currency.trim() || 'RM', label: t.label.trim() || 'Item' })) }
      await backend.saveSheet(clean, sheet?.name)
      toast(sheet ? 'Sheet saved' : `Made "${clean.name}"`)
      changed()
      onClose()
      if (!sheet || sheet.name !== clean.name || sheetKind(clean) !== kind0) {
        go({ name: SECTION_OF[sheetKind(clean)], sheet: clean.name })
      }
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  return (
    <Sheet title={`${sheet ? 'Edit' : 'New'} ${isList ? 'list' : kind0 === 'investments' ? 'investment sheet' : 'event'}`} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (valid) save() }}>
        <div className="two">
          <Field label="Name" hint={taken ? 'You already have a sheet with this name' : reserved ? 'That name is taken by the app' : isList ? 'e.g. Expected monthly spendings' : 'e.g. Chinese New Year'}>
            <input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} autoFocus={!sheet} />
          </Field>
          <Field label="Year" hint={sheet ? "Can't change" : 'Which spreadsheet it goes in'}>
            <input type="number" value={s.year} disabled={!!sheet} onChange={(e) => setS({ ...s, year: Number(e.target.value) })} />
          </Field>
        </div>
        {kind0 !== 'investments' && (
          <Field label="What is it?" hint={isList ? 'On Lists › My lists; never counted in totals' : 'On Accounts › Events, with your trips'}>
            <Chips<'event' | 'list'> label="What is it?" options={['event', 'list']} value={isList ? 'list' : 'event'}
              names={{ event: 'An event', list: 'A list to refer to' }} onChange={(v) => v && setIsList(v === 'list')} />
          </Field>
        )}
        {!isList && <Field label="Category" hint="Groups your sheets, e.g. every year's Chinese New Year together. Investments: on the Investments tab.">
          <input value={s.category ?? ''} onChange={(e) => setS({ ...s, category: e.target.value })} list="sheet-categories"
            placeholder={s.name.trim() ? autoGroup(s.name) : 'e.g. Chinese New Year'} />
          <datalist id="sheet-categories">
            {categories.map((c) => <option key={c} value={c} />)}
          </datalist>
        </Field>}
        {!isList && <CountsToggle sheet={s} onChange={(counts) => setS({ ...s, counts })} />}
        <h3>Tables</h3>
        {s.tables.map((t, i) => (
          <div key={i} className="table-row">
            <Field label="Table name">
              <input value={t.name} onChange={(e) => setTable(i, { name: e.target.value })} />
            </Field>
            <Field label="Currency">
              <input value={t.currency} onChange={(e) => setTable(i, { currency: e.target.value })} list="sheet-currencies" />
            </Field>
            <Field label="Name column">
              <input value={t.label} onChange={(e) => setTable(i, { label: e.target.value })} placeholder="Item, Person…" />
            </Field>
            {i >= kept && s.tables.length > 1 && (
              <button type="button" className="icon-btn" aria-label="Remove table"
                onClick={() => setS({ ...s, tables: s.tables.filter((_, j) => j !== i) })}>
                ✕
              </button>
            )}
          </div>
        ))}
        <datalist id="sheet-currencies">
          {CURRENCIES.map((c) => <option key={c} value={c} />)}
        </datalist>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => setS({ ...s, tables: [...s.tables, { name: `Table ${s.tables.length + 1}`, currency: 'RM', label: 'Item' }] })}>
            + Add table
          </button>
        </div>
        {error && <p className="error-text">{error}</p>}
        {sheet && !deleting && (
          <button type="button" className="btn ghost danger" onClick={() => setDeleting(true)}>
            Delete sheet…
          </button>
        )}
        {sheet && deleting && (
          <div className="card stack tight danger-box">
            <p className="small">
              Delete <strong>{sheet.name}</strong>? It stops counting in {sheet.year}'s totals either way.
            </p>
            <div className="btn-row">
              <button type="button" className="btn danger" disabled={busy} onClick={() => remove(true)}>
                Delete it and its tab
              </button>
              <button type="button" className="btn" disabled={busy} onClick={() => remove(false)}
                title="The tab and its rows stay in Google Sheets; the app just stops showing it">
                Remove from the app only
              </button>
              <button type="button" className="btn ghost" onClick={() => setDeleting(false)}>Keep it</button>
            </div>
            <p className="muted small">Deleting the tab deletes its rows in Google Sheets too (you can still undo it there with Ctrl+Z / version history).</p>
          </div>
        )}
        <div className="btn-row end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !valid}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Sheet>
  )
}

function RowForm({ sheet: { name: sheet, ...of }, table, row, onClose }: { sheet: CustomSheet; table: SheetTableRows; row?: SheetRow; onClose(): void }) {
  const { backend, changed, toast } = useData()
  const today = todayIso()
  // Today only fits this year's sheet (or a list, which has no year); any other starts blank.
  const isList = sheetKind({ name: sheet, ...of }) === 'lists'
  const [f, setF] = useState({ date: row?.date ?? (isList || today.startsWith(`${of.year}-`) ? today : ''), item: row?.item ?? '', remarks: row?.remarks ?? '' })
  const [amount, setAmount] = useState(row ? String(row.amount) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  // Investments count in the month of their date, on their own year's sheet (investedIn).
  const invest = isInvestment({ name: sheet, ...of })
  const wrongYear = invest && f.date !== '' && !f.date.startsWith(`${of.year}-`)
  const valid = Number(amount) > 0 && (f.item.trim() !== '' || f.date !== '') && !wrongYear && !(invest && !row && !f.date)

  async function act(what: 'save' | 'delete') {
    setBusy(true)
    setError(undefined)
    try {
      const fields = { ...f, item: f.item.trim(), remarks: f.remarks.trim(), amount: Number(amount) }
      if (what === 'delete') await backend.deleteSheetRow(sheet, row!.key)
      else if (row) await backend.editSheetRow(sheet, row.key, fields)
      else await backend.addSheetRow(sheet, table.index, fields)
      toast(what === 'delete' ? 'Removed' : row ? 'Saved' : `Added to ${table.name}`)
      changed()
      onClose()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  return (
    <Sheet title={row ? `Edit ${table.name}` : `Add to ${table.name}`} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (valid) act('save') }}>
        <div className="two">
          <Field label="Date" hint={wrongYear ? `This sheet is for ${of.year}. Pick a ${of.year} date.` : undefined}>
            <input type="date" value={f.date} min={invest ? `${of.year}-01-01` : undefined} max={invest ? `${of.year}-12-31` : undefined}
              onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
          <Field label={`Amount (${table.currency})`}>
            <input type="number" inputMode="decimal" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
          </Field>
        </div>
        <Field label={table.label}>
          <input value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })} autoFocus={!row} />
        </Field>
        <Field label="Remarks" hint="Optional">
          <input value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} />
        </Field>
        {error && <p className="error-text">{error}</p>}
        <div className="btn-row end">
          {row && (
            <button type="button" className="btn ghost danger push-left" disabled={busy} onClick={() => act('delete')}>
              Delete
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !valid}>{busy ? 'Saving…' : row ? 'Save' : 'Add'}</button>
        </div>
      </form>
    </Sheet>
  )
}

/** Final as Home shows it (money into investments counted as spending) and with that money counted as
 * savings instead: spending rows whose category is an investment one (e.g. transfers to moomoo). */
function InvestSavings() {
  const { backend, changed, toast } = useData()
  const [busy, setBusy] = useState(false)
  const load = useLoad(async (b) => {
    return { years: await b.listYears().then((ys) => Promise.all(ys.map((y) => b.yearSummary(y)))) }
  })
  if (load.error) return <ErrorBox message={load.error} retry={load.reload} />
  if (!load.data) return <Loading />
  // On the investment sheets, plus rows still tagged in a month.
  const invested = (s: YearSummary) =>
    s.byCategory.filter((c) => isInvestCategory(c.name)).reduce((a, c) => a + c.amount, s.invested)

  async function moveOld() {
    setBusy(true)
    try {
      const { moved, byHand } = await moveTagged(backend, true)
      toast(`${moved ? `${moved} moved to investments` : 'Nothing left to move'}; totals counted again${byHand ? ` · ${byHand} typed in by hand: move those in Google Sheets` : ''}`)
      changed()
    } catch (e) {
      toast(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const final = load.data.years.reduce((a, s) => a + s.final, 0)
  const put = load.data.years.reduce((a, s) => a + invested(s), 0)
  return (
    <section className="card invest-card" data-tour="invest-savings">
      <h3>Investments as savings</h3>
      <div>
        <div className="label">Cash + investments, to date</div>
        <div className={final + put < 0 ? 'invest-total neg' : 'invest-total pos'}>{rm(final + put)}</div>
        <dl className="invest-nums">
          <div>
            <dt>Cash left (Final)</dt>
            <dd className={final < 0 ? 'neg' : ''}>{rm(final)}</dd>
          </div>
          <div>
            <dt>Put into investments</dt>
            <dd>{rm(put)}</dd>
          </div>
        </dl>
      </div>
      <p className="muted small">
        Give a spending an investment category (e.g. a transfer to moomoo) and it moves from its month to that year's
        investment sheet. Everywhere else it counts as spending.
      </p>
      <button type="button" className="btn" disabled={busy} onClick={moveOld}>
        {busy ? 'Moving…' : 'Move earlier investment rows here'}
      </button>
    </section>
  )
}
