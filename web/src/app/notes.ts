import type { Card, SpendNote } from '../data/Backend'

/** A note counts for a card paid up to this many days before or after it (cards post a day or two late). */
const DAYS = 3

const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5

/**
 * Which note goes with which card: same RM amount, dates within 3 days, the closest date first.
 * Each note fills one card at most. Trip rows in another currency never match.
 */
export function matchNotes(cards: Card[], notes: SpendNote[]): Map<string, SpendNote> {
  const pairs: { card: string; note: SpendNote; gap: number }[] = []
  for (const c of cards) {
    if (c.currency) continue
    for (const n of notes) {
      const gap = days(c.date, n.date)
      if (Math.abs(Math.abs(c.amount) - n.amount) < 0.005 && gap <= DAYS) pairs.push({ card: c.key, note: n, gap })
    }
  }
  pairs.sort((a, b) => a.gap - b.gap)
  const out = new Map<string, SpendNote>()
  const used = new Set<string>()
  for (const p of pairs) {
    if (out.has(p.card) || used.has(p.note.key)) continue
    out.set(p.card, p.note)
    used.add(p.note.key)
  }
  return out
}
