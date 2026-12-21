import { useEffect, useState } from 'react'

/**
 * Hash routes, so the same build works on GitHub Pages and in Capacitor
 * without server rewrites:
 *   #/  #/upload  #/cards  #/month/2026-09  #/year/2026  #/trips  #/trips/<name>  #/events/<sheet>  #/investments  #/sheets  #/sheets/<name>  #/settings/rules
 */
export type Route =
  | { name: 'home' }
  | { name: 'upload' }
  | { name: 'cards' }
  | { name: 'month'; year?: number; month?: number }
  | { name: 'year'; year?: number }
  | { name: 'search' }
  | { name: 'trips'; trip?: string }
  | { name: 'events'; sheet: string } // a sheet like Chinese New Year; the list of events is 'trips'
  | { name: 'investments'; sheet?: string }
  | { name: 'sheets'; sheet?: string }
  | { name: 'settings'; tab?: string }
  | { name: 'wishlist' }

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  switch (parts[0]) {
    case 'upload':
      return { name: 'upload' }
    case 'wishlist':
      return { name: 'wishlist' }
    case 'cards':
      return { name: 'cards' }
    case 'month': {
      const m = parts[1]?.match(/^(\d{4})-(\d{2})$/)
      return m ? { name: 'month', year: +m[1], month: +m[2] } : { name: 'month' }
    }
    case 'search':
      return { name: 'search' }
    case 'year':
      return /^\d{4}$/.test(parts[1] ?? '') ? { name: 'year', year: +parts[1] } : { name: 'year' }
    case 'trips':
      return { name: 'trips', trip: parts[1] ? decodeURIComponent(parts[1]) : undefined }
    case 'events':
      return parts[1] ? { name: 'events', sheet: decodeURIComponent(parts[1]) } : { name: 'trips' }
    case 'investments':
      return { name: 'investments', sheet: parts[1] ? decodeURIComponent(parts[1]) : undefined }
    case 'sheets':
      return { name: 'sheets', sheet: parts[1] ? decodeURIComponent(parts[1]) : undefined }
    case 'settings':
      return { name: 'settings', tab: parts[1] }
    default:
      return { name: 'home' }
  }
}

export function href(r: Route): string {
  switch (r.name) {
    case 'home':
      return '#/'
    case 'month':
      return r.year ? `#/month/${r.year}-${String(r.month).padStart(2, '0')}` : '#/month'
    case 'settings':
      return r.tab ? `#/settings/${r.tab}` : '#/settings'
    case 'year':
      return r.year ? `#/year/${r.year}` : '#/year'
    case 'trips':
      return r.trip ? `#/trips/${encodeURIComponent(r.trip)}` : '#/trips'
    case 'events':
      return `#/events/${encodeURIComponent(r.sheet)}`
    case 'investments':
      return r.sheet ? `#/investments/${encodeURIComponent(r.sheet)}` : '#/investments'
    case 'sheets':
      return r.sheet ? `#/sheets/${encodeURIComponent(r.sheet)}` : '#/sheets'
    default:
      return `#/${r.name}`
  }
}

/** `fresh`: a jump from outside the page (the tour, a share), with nothing to go back to. */
export function go(r: Route, fresh = false): void {
  via = fresh ? undefined : 'page'
  window.location.hash = href(r)
}

/** The pages you came through to this one, for the header's back arrow. The tabs start afresh. */
let trail: Route[] = []
/** What the last tap was on: a link in the page, or one of the tabs. Undefined: the phone's own back button. */
let via: 'page' | 'nav' | undefined

const detail = (r: Route) => ('trip' in r && r.trip) || ('sheet' in r && r.sheet) || ('tab' in r && r.tab)
/** The next month, another year: a step sideways, so back still goes to where you came from. */
const sideways = (a: Route, b: Route) => a.name === b.name && !!detail(a) === !!detail(b)

function follow(from: Route, to: Route): void {
  const seen = trail.findIndex((r) => href(r) === href(to))
  if (via === 'nav') trail = []
  else if (seen >= 0) trail = trail.slice(0, seen)
  else if (!via) trail = []
  else if (!sideways(from, to)) trail = [...trail, from]
  via = undefined
}

/** Where the back arrow goes: the page you came from, else the list this one is in. None on a tab's first page. */
export function backFrom(r: Route): Route | undefined {
  if (r.name === 'home') return undefined
  const last = trail.at(-1)
  if (last) return last
  if (!detail(r)) return undefined
  return r.name === 'events' ? { name: 'trips' } : ({ name: r.name } as Route)
}

/** Where each page was scrolled to, so coming back to it lands in the same place. */
const scrolled = new Map<string, number>()

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash))
  useEffect(() => {
    let page = window.location.hash
    const onScroll = () => {
      // Mid-switch the address already says the next page while this one is reset to the top: skip that.
      if (window.location.hash === page) scrolled.set(page, window.scrollY)
    }
    const onClick = (e: MouseEvent) => {
      onScroll()
      const link = e.target instanceof Element ? e.target.closest('a[href^="#"]') : null
      if (link && link.getAttribute('href') !== window.location.hash) via = link.closest('nav') ? 'nav' : 'page'
    }
    const on = () => {
      follow(parseRoute(page), parseRoute(window.location.hash))
      page = window.location.hash
      setRoute(parseRoute(page))
      // The page may still be drawing: keep trying until it is tall enough (up to a second).
      const want = scrolled.get(page) ?? 0
      const until = Date.now() + 1000
      const tryScroll = () => {
        window.scrollTo(0, want)
        if (Math.abs(window.scrollY - want) > 2 && Date.now() < until) setTimeout(tryScroll, 30)
      }
      window.scrollTo(0, want)
      setTimeout(tryScroll, 0)
    }
    window.addEventListener('hashchange', on)
    window.addEventListener('scroll', onScroll, { passive: true })
    // Also on every tap, before a link can change the page (scroll events can lag behind).
    window.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('hashchange', on)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('click', onClick, true)
    }
  }, [])
  return route
}
