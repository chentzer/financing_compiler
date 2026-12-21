import { errorText, useData, useLoad } from '../app/context'
import { saveFile } from '../app/saveFile'
import { monthName, rm, shortDate } from '../app/format'
import { href } from '../app/router'
import { useState } from 'react'
import { savedIn } from '../data/Backend'
import { ErrorBox, Loading, Sheet } from '../components/ui'
import { MonthBars, Totals } from './Home'
import { Bars, YearCategorySheet } from './Month'

/** One year: its totals (as the Year End Summary), each month, by category, and its trips. */
export function Year({ year }: { year?: number }) {
  const years = useLoad((b) => b.listYears())
  const now = new Date().getFullYear()
  const shown = year ?? (years.data?.includes(now) ? now : years.data?.at(-1))
  const load = useLoad(async (b) => {
    if (shown === undefined) return null
    const [summary, trips] = await Promise.all([b.yearSummary(shown), b.listTrips()])
    return { summary, trips: trips.filter((t) => t.year === shown) }
  }, [shown])

  const [bigOpen, setBigOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [category, setCategory] = useState<string>()
  const { backend, toast } = useData()
  async function download() {
    setExporting(true)
    try {
      const { name, blob } = await backend.exportYear(shown!)
      await saveFile(name, blob)
      toast(`${name} ready`)
    } catch (e) {
      toast(errorText(e))
    } finally {
      setExporting(false)
    }
  }
  if (years.error) return <ErrorBox message={years.error} retry={years.reload} />
  if (!years.data) return <Loading />
  if (!years.data.length) {
    return (
      <div className="card">
        <p>No years yet. Upload your first statements to start.</p>
      </div>
    )
  }

  return (
    <div className="stack">
      <div className="chips" role="tablist" aria-label="Year">
        {[...years.data].reverse().map((y) => (
          <a key={y} role="tab" aria-selected={y === shown} className={y === shown ? 'chip on' : 'chip'} href={href({ name: 'year', year: y })}>
            {y}
          </a>
        ))}
      </div>
      {load.error && <ErrorBox message={load.error} retry={load.reload} />}
      {!load.data && !load.error && <Loading />}
      {load.data && (
        <>
          <section className="card summary-card">
            <div className="eyebrow">{shown === now ? `${shown} so far` : shown}</div>
            <Totals earnings={load.data.summary.earnings} spendings={load.data.summary.spendings} invested={load.data.summary.invested} trips={load.data.summary.trips} final={load.data.summary.final} />
            {load.data.summary.months.length > 0 && (
              <>
                <h3>Saved by month</h3>
                <MonthBars months={load.data.summary.months} />
              </>
            )}
          </section>

          <div className="btn-row">
            <button className="btn" onClick={() => setBigOpen(true)} data-tour="big-list">
              <span aria-hidden>★</span> Big purchases
            </button>
            <button className="btn" onClick={download} disabled={exporting} data-tour="export-year">
              <span aria-hidden>⤓</span> {exporting ? 'Preparing…' : `Download ${shown} (.xlsx)`}
            </button>
          </div>
          {bigOpen && <BigPurchases year={shown!} onClose={() => setBigOpen(false)} />}
          {category !== undefined && <YearCategorySheet year={shown!} name={category} onClose={() => setCategory(undefined)} />}

          <section className="card flush">
            <h3 className="list-title">Months</h3>
            <div className="table-scroll">
            <table className="year-table pad-x">
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Earnings</th>
                  <th>Spending</th>
                  <th>Trips</th>
                  <th>Saved</th>
                </tr>
              </thead>
              <tbody>
                {[...load.data.summary.months].reverse().map((m) => (
                  <tr key={m.month}>
                    <td>
                      <a href={href({ name: 'month', year: shown, month: m.month })}>{monthName(shown!, m.month).slice(0, 3)}</a>
                    </td>
                    <td>{num(m.earnings)}</td>
                    <td>{num(m.spendings)}</td>
                    <td className={m.trips < 0 ? 'neg' : ''}>{num(m.trips)}</td>
                    <td className={savedIn(m) < 0 ? 'neg' : 'pos'}>{num(savedIn(m))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>

          {load.data.summary.byCategory.length > 0 && (
            <section className="card summary-card">
              <h3>By Category</h3>
              <Bars items={load.data.summary.byCategory} max={Math.max(1, ...load.data.summary.byCategory.map((c) => c.amount))} onTap={setCategory} />
            </section>
          )}

          {load.data.trips.length > 0 && (
            <section className="card flush">
              <h3 className="list-title">Trips</h3>
              <ul className="rows">
                {load.data.trips.map(({ trip, total }) => (
                  <li key={trip.name}>
                    <a className="row" href={href({ name: 'trips', trip: trip.name })}>
                      <span className="row-main">
                        <span className="row-item">{trip.name}</span>
                        <span className="row-sub">
                          <span>
                            {shortDate(trip.start)} – {shortDate(trip.end)}
                          </span>
                        </span>
                      </span>
                      <span className={total !== null && total < 0 ? 'row-amt neg' : 'row-amt'}>{total === null ? '' : rm(total)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="muted small">Amounts in RM. Your own sheets that count in totals are included, as in the Year End Summary.</p>
        </>
      )}
    </div>
  )
}

const num = (n: number) => n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** The spendings marked as big purchases in `year` (read only when opened: it reads every tab). */
function BigPurchases({ year, onClose }: { year: number; onClose(): void }) {
  const load = useLoad(async (b) => {
    const [keys, rows] = await Promise.all([b.bigKeys(), b.allRows()])
    const marked = new Set(keys)
    return rows.filter((r) => marked.has(r.key) && r.date.startsWith(`${year}-`)).sort((a, b) => a.date.localeCompare(b.date))
  }, [year])
  const total = load.data?.reduce((a, r) => a + r.amount, 0) ?? 0
  return (
    <Sheet title={`Big purchases ${year}`} onClose={onClose}>
      {load.error && <ErrorBox message={load.error} retry={load.reload} />}
      {!load.data && !load.error && <Loading />}
      {load.data && (load.data.length === 0 ? (
        <p className="muted">None marked in {year}. Tap a spending (Accounts › Month) and choose "Mark as big purchase".</p>
      ) : (
        <div className="stack">
          <ul className="rows">
            {load.data.map((r) => (
              <li key={r.key}>
                <a className="row" href={href(r.trip ? { name: 'trips', trip: r.trip } : { name: 'month', year, month: +r.date.slice(5, 7) })} onClick={onClose}>
                  <span className="row-date">{shortDate(r.date)}</span>
                  <span className="row-main">
                    <span className="row-item">{r.item}</span>
                    <span className="row-sub">{[r.category, r.trip, r.source].filter(Boolean).map((x, i) => <span key={i}>{x}</span>)}</span>
                  </span>
                  <span className="row-amt">{rm(r.amount)}</span>
                </a>
              </li>
            ))}
          </ul>
          <p><strong>{load.data.length} big purchase{load.data.length > 1 ? 's' : ''}: {rm(total)}</strong> <span className="muted small">(already in the year's spending)</span></p>
        </div>
      ))}
    </Sheet>
  )
}
