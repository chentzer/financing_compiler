import { INVESTMENTS, isInvestCategory, isInvestment, type Backend, type Row } from '../data/Backend'

const isRm = (c: string) => !c || /^(rm|myr)$/i.test(c)

/** A spending that belongs on the investment sheet instead of its month: tagged with an investment
 * category, not on a trip, and with a key (rows typed straight into the sheet have none). */
export const goesToInvestments = (r: Pick<Row, 'kind' | 'trip' | 'category' | 'key'>) =>
  r.kind === 'spend' && !r.trip && isInvestCategory(r.category || '') && !r.key.startsWith('manual:')

/** The year's investment sheet and its first RM table (money put in: the one that counts, see custom.summary_refs):
 * made, or given an RM table, when missing. */
async function investTable(b: Backend, year: number): Promise<{ name: string; table: number }> {
  const sheets = await b.listSheets()
  let s = sheets.find((x) => x.year === year && isInvestment(x))
  if (!s) {
    const name = sheets.some((x) => x.name === INVESTMENTS) ? `${INVESTMENTS} ${year}` : INVESTMENTS // names are unique across years
    s = { name, year, counts: 'spending', category: INVESTMENTS, tables: [] }
  }
  let table = s.tables.findIndex((t) => isRm(t.currency))
  if (table < 0) {
    s = { ...s, tables: [...s.tables, { name: 'Money put in', currency: 'RM', label: 'Item' }] }
    await b.saveSheet(s)
    table = s.tables.length - 1
  }
  return { name: s.name, table }
}

/** Move a spending off its month onto the year's investment sheet, where it counts as spending (Home's Final
 * is the cash left). Added there first, then removed like "Not mine", so an upload never brings it back and
 * nothing is lost if the second step fails. Returns the sheet's name. */
export async function toInvestments(b: Backend, row: Pick<Row, 'key' | 'date' | 'item' | 'amount' | 'remarks'>): Promise<string> {
  const name = await addToInvestments(b, row)
  await b.deleteRow(row.key)
  return name
}

/** Add a row to the year's investment sheet (a new transaction with an investment category goes straight there). */
export async function addToInvestments(b: Backend, row: Pick<Row, 'date' | 'item' | 'amount' | 'remarks'>): Promise<string> {
  const { name, table } = await investTable(b, +row.date.slice(0, 4))
  await b.addSheetRow(name, table, { date: row.date, item: row.item, amount: Math.abs(row.amount), remarks: row.remarks })
  return name
}

/** Every spending still in a month with an investment category, moved (after an upload: rules tag them
 * without a card). `recount` also saves each investment sheet again, so every year's Year End Summary
 * counts it. Returns how many moved, and how many were left because they were typed in by hand. */
export async function moveTagged(b: Backend, recount = false): Promise<{ moved: number; byHand: number }> {
  const tagged = (await b.allRows()).filter((r) => r.kind === 'spend' && !r.trip && isInvestCategory(r.category || ''))
  let moved = 0
  for (const r of tagged.filter(goesToInvestments)) {
    await toInvestments(b, r)
    moved++
  }
  if (recount) for (const s of (await b.listSheets()).filter(isInvestment)) await b.saveSheet(s)
  return { moved, byHand: tagged.length - moved }
}
