import type { StatementMonths } from './Backend'

/** One Ledger row, as much as the Upload checklist needs. */
export interface LedgerRow {
  date: string // YYYY-MM-DD
  source: string
  account: string // credit cards: "card ...1234"
  file: string
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october',
  'november', 'december']

/** The month a statement file is dated: Maybank "<card>_20261214.pdf", AEON "December 2026 e-statement.pdf". */
export function fileMonth(file: string): string {
  const ymd = file.match(/_(\d{4})(\d{2})\d{2}\.pdf$/i)
  if (ymd) return `${ymd[1]}-${ymd[2]}`
  const named = file.match(/\b([a-z]+)\s+(\d{4})\b/i)
  const i = named ? MONTHS.indexOf(named[1].toLowerCase()) : -1
  return i >= 0 ? `${named![2]}-${String(i + 1).padStart(2, '0')}` : ''
}

/** Banks by the month of each row; credit cards (account "card ...1234") by the month their statement is dated. */
export function statementMonths(rows: LedgerRow[]): StatementMonths {
  const banks: StatementMonths['banks'] = {}
  const cards = new Map<string, StatementMonths['cards'][number]>()
  // A file without a date in its name: dated by its latest row.
  const latest = new Map<string, string>()
  for (const r of rows) if (r.file && r.date > (latest.get(r.file) ?? '')) latest.set(r.file, r.date)
  for (const r of rows) {
    if (!r.source || r.source === 'Splitwise' || !/^\d{4}-\d{2}/.test(r.date)) continue
    const card = r.account.match(/^card \.\.\.(\d{4})$/)?.[1]
    if (card) {
      const key = `${r.source}|${card}`
      const c = cards.get(key) ?? { source: r.source, last4: card, months: {} }
      cards.set(key, c)
      const month = fileMonth(r.file) || (latest.get(r.file) ?? r.date).slice(0, 7)
      c.months[month] = (c.months[month] ?? 0) + 1
    } else {
      const m = (banks[r.source] ??= {})
      m[r.date.slice(0, 7)] = (m[r.date.slice(0, 7)] ?? 0) + 1
    }
  }
  // Credit card 1, 2…: in the order you first uploaded them, so the numbers don't move.
  const first = (c: StatementMonths['cards'][number]) => Object.keys(c.months).sort()[0]
  return { banks, cards: [...cards.values()].sort((a, b) => first(a).localeCompare(first(b)) || a.last4.localeCompare(b.last4)) }
}
