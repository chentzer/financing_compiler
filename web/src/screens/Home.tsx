import { useLoad } from '../app/context'
import { monthName, rm } from '../app/format'
import { href } from '../app/router'
import { savedIn, type YearSummary } from '../data/Backend'
import { ErrorBox, Loading } from '../components/ui'
import { Bars, YearCategorySheet } from './Month'
import { NotesCard } from '../components/Notes'
import { wishTotal } from './Wishlist'
import { dueSoon, planWishReminders } from '../app/wishReminders'
import { useEffect, useState } from 'react'

export function Home() {
  const load = useLoad(async (b) => {
    const [months, cards] = await Promise.all([b.listMonths(), b.listCards()])
    const now = new Date()
    // This month, else the latest one before it: a trip planned ahead makes tabs for future months.
    const ym = now.getFullYear() * 12 + now.getMonth() + 1
    const current = months.filter((m) => m.year * 12 + m.month <= ym).sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month)).at(-1)
      ?? months[0]
    const summary = current ? await b.monthSummary(current.year, current.month) : undefined
    return { summary, cards: cards.length }
  })
  // Every year, for this year's card and the to-date one (2 reads a year).
  const years = useLoad(async (b) => Promise.all((await b.listYears()).map((y) => b.yearSummary(y))))
  const wishes = useLoad((b) => b.listWishlist())
  useEffect(() => {
    if (wishes.data) planWishReminders(wishes.data)
  }, [wishes.data])

  if (load.error) return <ErrorBox message={load.error} retry={load.reload} />
  if (!load.data) return <Loading />
  const { summary, cards } = load.data
  const saved = summary ? savedIn({ ...summary, trips: summary.tripsTotal }) : 0

  return (
    <div className="stack">
      {summary ? (
        <a className="card summary-card" href={href({ name: 'month', year: summary.year, month: summary.month })}>
          <div className="eyebrow">{monthName(summary.year, summary.month)}</div>
          <div className="final">
            <span className="label">Saved in {monthName(summary.year, summary.month).split(' ')[0]}</span>
            <span className={saved < 0 ? 'amount neg' : 'amount pos'}>{rm(saved)}</span>
          </div>
          <div className="pair three">
            <div>
              <span className="label">Earnings</span>
              <span className="amount">{rm(summary.earnings)}</span>
            </div>
            <div>
              <span className="label">Spending</span>
              <span className="amount">{rm(summary.spendings)}</span>
              <WithoutInvested s={summary} />
            </div>
            <div>
              <span className="label">Trips ending</span>
              <span className={summary.tripsTotal < 0 ? 'amount neg' : 'amount'}>{rm(summary.tripsTotal)}</span>
            </div>
          </div>
          <NegativeTrips trips={summary.trips} />
          <span className="link-hint">See month →</span>
        </a>
      ) : (
        <div className="card">
          <p>No months yet. Upload your first statements to start.</p>
        </div>
      )}

      <div className="actions-row">
        <a className={cards ? 'btn big primary' : 'btn big'} href={href({ name: 'cards' })}>
          <span className="big-num">{cards}</span>
          <span>to update</span>
        </a>
        <a className="btn big" href={href({ name: 'upload' })}>
          <span className="big-icon" aria-hidden>
            ⇪
          </span>
          <span>Upload statements</span>
        </a>
      </div>

      <NotesCard />

      {years.error && <ErrorBox message={years.error} retry={years.reload} />}
      {!years.data && !years.error && <Loading />}
      {years.data && years.data.length > 0 && <YearCards years={years.data} />}

      {wishes.data && wishes.data.length > 0 && (
        <a className="card summary-card" href={href({ name: 'wishlist' })}>
          <div className="eyebrow">Wishlist</div>
          <div className="final">
            <span className="label">To buy</span>
            <span className="amount neg">{rm(wishTotal(wishes.data).total)}</span>
          </div>
          <p className="muted small">
            {wishes.data.length} {wishes.data.length === 1 ? 'item' : 'items'}
          </p>
          {wishes.data.some(dueSoon) && (
            <p className="due-soon">
              Due within a week: {wishes.data.filter(dueSoon).map((w) => w.item).join(', ')}
            </p>
          )}
          <span className="link-hint">See wishlist →</span>
        </a>
      )}
    </div>
  )
}

function YearCards({ years }: { years: YearSummary[] }) {
  const now = new Date().getFullYear()
  const year = years.find((y) => y.year === now) ?? years.at(-1)!
  const sum = (k: 'earnings' | 'spendings' | 'invested' | 'trips' | 'final') => years.reduce((a, y) => a + y[k], 0)
  const first = years[0].year
  const [category, setCategory] = useState<string>()
  return (
    <>
      {category !== undefined && <YearCategorySheet year={year.year} name={category} onClose={() => setCategory(undefined)} />}
      <section className="card summary-card">
        <div className="eyebrow">{year.year === now ? `${year.year} so far` : year.year}</div>
        <Totals earnings={year.earnings} spendings={year.spendings} invested={year.invested} trips={year.trips} final={year.final} />
        {year.months.length > 0 && (
          <>
            <h3>Saved by month</h3>
            <MonthBars months={year.months} />
          </>
        )}
        {year.byCategory.length > 0 && (
          <>
            <h3>By Category</h3>
            <Bars items={year.byCategory} max={Math.max(1, ...year.byCategory.map((c) => c.amount))} onTap={setCategory} />
          </>
        )}
      </section>

      <section className="card summary-card">
        <div className="eyebrow">
          To date · {first === now ? now : `${first} – ${now}`}
        </div>
        <Totals earnings={sum('earnings')} spendings={sum('spendings')} invested={sum('invested')} trips={sum('trips')} final={sum('final')} />
        <div className="table-scroll">
        <table className="year-table">
          <thead>
            <tr>
              <th>Year</th>
              <th>Earnings</th>
              <th>Spending + trips</th>
              <th>Final</th>
            </tr>
          </thead>
          <tbody>
            {[...years].reverse().map((y) => (
              <tr key={y.year}>
                <td>{y.year}</td>
                <td>{num(y.earnings)}</td>
                <td>{num(y.spendings + y.trips)}</td>
                <td className={y.final < 0 ? 'neg' : 'pos'}>{num(y.final)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <a className="link-hint" href={href({ name: 'trips' })}>
          See trips →
        </a>
      </section>
    </>
  )
}

/** A trip below zero (more paid back than its spending counts, often a currency without a rate)
 * raises the month's Final: say which, since it looks like a mistake otherwise. */
export function NegativeTrips({ trips }: { trips: { name: string; total: number }[] }) {
  const neg = trips.filter((t) => t.total < 0)
  if (!neg.length) return null
  return (
    <p className="warn small">
      {neg.map((t) => `${t.name} (${rm(t.total)})`).join(', ')}: more was paid back to you than its spending counts, so it
      adds to what you saved. A currency without a rate counts as RM 0: set it on the trip in Accounts › Events.
    </p>
  )
}

/** Under Spending, which counts investments: the same without them. Nothing when none were made. */
export function WithoutInvested({ s }: { s: { spendings: number; invested: number } }) {
  return s.invested ? <span className="muted small">Without investments: {rm(s.spendings - s.invested)}</span> : null
}

export function Totals({ earnings, spendings, invested, trips, final }: { earnings: number; spendings: number; invested: number; trips: number; final: number }) {
  return (
    <>
      <div className="final">
        <span className="label">Final</span>
        <span className={final < 0 ? 'amount neg' : 'amount pos'}>{rm(final)}</span>
      </div>
      <div className="pair three">
        <div>
          <span className="label">Earnings</span>
          <span className="amount">{rm(earnings)}</span>
        </div>
        <div>
          <span className="label">Spending</span>
          <span className="amount">{rm(spendings)}</span>
          <WithoutInvested s={{ spendings, invested }} />
        </div>
        <div>
          <span className="label">Trips</span>
          <span className="amount">{rm(trips)}</span>
        </div>
      </div>
    </>
  )
}

const num = (n: number) => n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** What each month alone saved, as a bar; red for overspent. */
export function MonthBars({ months: all }: { months: YearSummary['months'] }) {
  const months = all.map((m) => ({ month: m.month, saved: savedIn(m) }))
  const max = Math.max(1, ...months.map((m) => Math.abs(m.saved)))
  return (
    <ul className="bars">
      {[...months].reverse().map((m) => (
        <li key={m.month} className={m.saved === 0 ? 'zero' : ''}>
          <span className="bar-name">{SHORT[m.month - 1]}</span>
          <span className="bar-track">
            <span className={m.saved < 0 ? 'bar-fill neg' : 'bar-fill'} style={{ width: `${(Math.abs(m.saved) / max) * 100}%` }} />
          </span>
          <span className={m.saved < 0 ? 'bar-amt neg' : 'bar-amt'}>{rm(m.saved)}</span>
        </li>
      ))}
    </ul>
  )
}
