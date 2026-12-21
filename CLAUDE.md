# financing_compiler (the app is called **FinMerge**)

The app's name is FinMerge everywhere the user sees it (site title,
header, Android app name). Code, the Python package (`fincomp`), the
Android package id `com.chentzer.fincomp`, and the Drive file names
("fincomp Settings", the fincomp folder) keep the old name on purpose:
renaming those would lose the user's data or the Google sign-in setup.

`fincomp` reads statements from several Malaysian banks and e-wallets and
writes monthly accounts to the user's Google Sheets. There are only two ways
to use it, from one Python package (the command-line tool was deleted on
purpose):

- **Website + Android app** (`web/`): no server. The page runs `fincomp`
  in the browser with Pyodide, parses PDFs on the device, and calls the
  Google Sheets/Drive APIs directly with the user's Google sign-in. It's
  deployed to GitHub Pages; Android is the same app wrapped by Capacitor,
  built and signed by `.github/workflows/android.yml` (APK on the
  `android` release). The signing key is in the gitignored `.signing/`:
  never commit it.

Started from a friend's TNG/Maybank scripts (a fork of
Rexpert/TNG_Statement_in_CSV, MIT), rewritten as one tool with a parser per
source.

**The repo is public.** Read "Privacy" below before adding anything.

## Run

```
python -m venv .venv
.venv/Scripts/pip install -e ".[dev]"
.venv/Scripts/python -m pytest
cd web; npm install; npm run dev           # demo data at localhost:5173
```

## Layout

- `models.py`: `Transaction`, the common schema every parser emits.
- `parsers/`: one module per source, bytes in (`parse_bytes`), registered
  in `parsers/__init__.py`. PDF parsers use only `pypdf` + `re`
  (`TextPdfParser`), so they run in a browser. TNG v1 is rebuilt from text
  positions; the older TNG v2 layout is refused. `splitwise.py` reads a Splitwise group export (stdlib
  csv), only the user's share of each bill (Transaction.reference), so a trip
  equals Splitwise's "total spent": a bill the user paid = their share,
  remark "(you paid <cost>)" ("paid"); a friend's bill = their share
  ("share"); repayments both ways = "settle", internal, never recorded. A
  card charge or DuitNow that is the same money as a "paid" bill or a
  payment is left out (`pipeline.settle_splitwise`; Different = Reviewed
  "bank key~splitwise key"); never paired as transfers. A "paid" bill can
  count the whole bill instead (Events screen, tap the bill: Reviewed
  "whole:<key>", `accounts.WHOLE`, and the row's amount is rewritten); so
  repayment DuitNows always get a card rather than being dropped. Never converted: a row in VND keeps its VND
  amount (Transaction.amount; `accounts.foreign_currency` reads the code from
  the description) and goes in the trip's VND block (money in as a negative
  amount), with its key in the hidden column after the block
  (`currency_key_col`, kinds "cash0".. in sheetplan). Rows in a currency no
  trip has wait (`FileResult.needs_trip`; Upload says to add the trip).
  A group's every row goes on its trip tab (`accounts.splitwise_trips`: the
  trip in its currency, else the one most rows fall in), money in included.
  The trip's rate is only for its total, and to compare a VND row with a card
  charge in RM. A Splitwise row
  that is also on a statement is recorded once (`combine.match_splitwise`,
  `pipeline.settle_splitwise`): the side uploaded later goes to Settings ›
  Removed; maybes and pairs already in the sheet get a "same as?" card
  (Different = Reviewed row "splitwise key~bank key").
- Notes (Settings › Notes: Date | Amount (RM) | What for | Category | Key;
  Home, or the Android "Add note" shortcut in `res/xml/shortcuts.xml`): what
  a payment was for, typed when paying. A To Update card with the same RM
  amount within 3 days is filled in from it (`app/notes.ts`); the note is
  deleted once that card is saved. Cards also show the day's other payments.
- Big purchases (Settings › Big purchases: Date | Item | Amount (RM) | Key):
  spendings marked with the "Mark as big purchase" button (Month row sheet,
  To Update card). Accounts › Year's "Big purchases" button lists that
  year's (keys matched against every tab, so later edits show). Totals are
  unchanged. Next to it, "Download <year> (.xlsx)" exports that year's
  spreadsheet through Drive (`app/saveFile.ts`: a browser download; on
  Android the share sheet, via @capacitor/filesystem + share).
- Upload checklist (`web/src/data/statements.ts`, from the Ledger tab): banks
  ticked by the month of their rows; credit cards (account "card ...1234") as
  "Credit card 1, 2…" in the order first uploaded, ticked by the month their
  statement is dated (file name, else its latest row).
- `pipeline.py`: statements → parsed → dedupe → transfer pairing → account
  rows → tabs.
- `combine.py`: dedupe overlapping statements, pair transfers between the
  user's own accounts.
- `accounts.py`: the monthly accounts layout from the user's
  `Account Template.xlsx` (cell positions, SUMIF summaries, rules, row
  keys, To Update cards).
- `sheetplan.py`: **pure** plans of what to read and write in a yearly
  spreadsheet (no HTTP); the web app runs them with fetch().
- `settings.py`: the "fincomp Settings" sheet (Rules, People, Trips, Own
  payees, Lists, Sheets, Removed, Reviewed, hidden Ledger) ↔ `Config`. Passwords are in the
  Drive App Data folder, never in a sheet.
  Its Wishlist tab (Lists › Wishlist in the app: Item | Price | Link |
  Photo | Added | Key | Currency | Price (RM) | Deadline) is written by the web app
  only; a price can be a formula ("=1299*2") that Sheets works out, H turns
  other currencies into RM with GOOGLEFINANCE's live rate (the Home total
  is in RM), items due within a week show in red (Android also gets a
  local notification at 9 am a week before and on the day: `app/wishReminders.ts`),
  a link shared to the Android app (text, no file) opens a filled-in new item
  (`share.wishDraft`), and photos go in Drive ›
  fincomp › wishlist. Home shows the wishlist total.
- `suggest.py`: category suggestions for To Update cards (your past rows,
  then common shop words). Categories are the user's list (Settings ›
  Lists); adding one rewrites month tabs' By Category block and dropdowns
  (`sheetplan.category_refresh`).
- `custom.py`: custom sheets: tabs of tables
  (Date | <label> | Amount (<currency>) | Remarks | key), 6 columns each,
  listed in Settings › Sheets; RM tables of a sheet that counts as
  earnings/spending feed the Year End Summary. Managed by fincomp once listed.
  The category decides the page (`Backend.sheetKind`): "Investments" on
  Lists › Investments, "My lists" (or not counted, no category and no year
  in the name: lists the user only refers to) on Lists › My lists, and the
  rest (Chinese New Year) are events, on Accounts › Events with the trips
  (route "trips"). A spending given an "Invest..." category (card, edit,
  add, or a rule on upload) leaves its month for that year's investment
  sheet (`app/investments.ts`: added there, then removed like "Not mine";
  the sheet is made if missing). An investment sheet's first RM table always counts
  as spending. The user's rule: only the Investments page treats investments
  as assets; every other total (Home, Month, Year, each month's Final) counts
  them as spending, in the month of their date (`Backend.investedIn`,
  `withInvested`), without listing them as rows. A month's Final is a
  running balance from January, so everything invested so far comes off it.
  The app's month figures (Home's month card, Month, the by-month bars and
  table) show what that month alone saved (`Backend.savedIn`); Month gives
  the balance below it. The Investments tab shows
  that Final and Final with investments added back as savings, and a
  one-time button moves rows tagged earlier. Sheet and trip names are unique across years (an
  import from another year adds the year to a clashing name).
- `old_accounts.py`: an accounts workbook the user kept by hand (template
  layout, .xlsx; zipfile + xml, no openpyxl) copied into the new layout as
  hand-added rows with content-based "m-" keys, so re-importing adds nothing.
  Trip tabs (2023 "Japan Trip" layout) become a trip in Settings plus all
  three blocks; other table tabs (ang pao) become custom sheets.
- `overview.py`: what Home (this year's and to-date totals, from each
  month's summary cells and the Year End Summary) and the Events screen
  (one trip tab's blocks) read back.
- `webapi.py`: the JSON-in/JSON-out functions the web app calls through
  Pyodide.

Everything under `src/fincomp` ships to the browser: keep it free of pandas,
numpy, camelot, openpyxl and gspread.

## Accounts layout rules

- Positions (column constants in accounts.py; the user changed them in
  Oct 2026): Spendings A-G (Date, Item, Category, Amount, Importance,
  Source, Remarks), Category summary J-K, Importance summary M-N, Earnings
  P-T (Date, Item, Amount, Source, Remarks), summary W-X with Final in X6.
  Hidden keys in H and U; blank columns I, L, O, V. Section headers are
  coloured. Source = bank/wallet; Remarks starts as the statement text.
- Trip tabs (the user's 2025 trip sheets): RM spending A-G (key in H), paid
  back to you (RM) J-M (key in N), summary P-Q with the trip total in Q4 =
  RM spent + each currency x its rate - paid back (each block's sum skips
  rows whose Remarks start "Not counted", toggled on the Events screen:
  `sheetplan.row_counted`); then one spending block
  per currency from S (Trip.currency + Trip.extra, each with its rate), then
  money received in other currencies. Month X5 = trips ending that month,
  Final (X6) subtracts it. Trips are added and changed on the Events screen,
  not in Settings. Rows the app adds by hand get "m-..." keys.
- Never reorder or write to tabs fincomp doesn't manage; insert new tabs
  before the next managed tab in date order.
- Sheets sync is append-only except for the user's own answers and edits:
  only the answered cells of rows that already have a key are written;
  rows without a key were typed by hand and are never touched. "Not mine"
  removes the row from its block and adds its key to Settings › Removed so
  it never comes back.

## App UI rules (from the user; check every screen change against them)

The app is used mostly on an Android phone. Before calling UI work done,
check it at 375px wide, in light and dark, and at 200% text size.

1. **Platform guides.** Follow Material Design (Android) and Apple's HIG
   (iOS). Matching how the platform already behaves means less to learn.
2. **Navigation.** 3-5 bottom tabs for the top-level sections (now: Home,
   Accounts, Upload, To Update, Lists). A hub's own pages are sub-tabs
   across its top, all visible, never hidden behind "More". Tabs only
   navigate: an action (add, save, upload now) is a button on the screen,
   never a tab. Rarely used places (Settings) go in the header, not the
   bar. Desktop (900px+) uses the side nav with every page listed. Any page
   opened from another has the back arrow in the header, to the page it was
   opened from, else its list (`router.backFrom`): no back links in pages.
3. **Touch targets.** Every tappable thing is at least 48x48 px on phones
   (Android 48dp; Apple 44pt). The icon or text can be smaller: padding
   makes up the rest. Never below 24x24 (WCAG 2.2). This includes text
   links, table links, chips and sub-tabs.
4. **Accessibility (WCAG 2.2 AA).** Contrast 4.5:1 for normal text, 3:1
   for large text, and 3:1 for whatever shows a control is there (input
   and chip outlines, switch tracks, focus rings), in both themes. Check
   new colours with a contrast calculation, not by eye. No orientation
   lock.
5. **Large text.** Nothing assumes a fixed font size: at 200% text the page
   must not scroll sideways, the bottom bar must still show every tab, and
   text wraps instead of being cut. Use rem/em and min-height, not fixed
   pixel heights, for anything holding text.
6. **Performance (Android vitals).** Cold start under 5 s, warm under 2 s,
   hot under 1.5 s. Show something useful before Python and Google calls
   finish; never block the first screen on work only uploads need. No
   crashes or frozen screens: long work runs in the background with
   progress.
7. **UX (Shneiderman).** Feedback for every action (a toast, progress or
   a changed screen). Undo is easy: prefer an "Undo" on the toast over
   an "are you sure?" step for anything that can be reversed. Prevent
   errors (disable Save until valid; say what's wrong next to the field).
   Don't make the user remember things between screens. Keep screens
   simple and split long forms into steps.
8. **Saved state.** Coming back to a tab restores its scroll position,
   filters, chosen month/year and sub-tab, and any half-done work (e.g.
   an upload in progress).
9. **First-launch tour** (`web/src/components/Tour.tsx`). Runs once per
   device after sign-in, spotlights the real control (`data-tour="..."`
   on it) with one sentence per step, "3 of N" progress and Next / Back
   / Skip; replay from Settings. When a tab or feature is added, moved or
   removed, update `STEPS` (and its `data-tour` markers) in the same
   change: a feature isn't done until the tour covers it. Check it at
   375px and at 200% text: no card covers its spotlight or leaves the
   screen.

## Recording rules (from the user; apply to every parser)

1. Ignore money moving between the user's own accounts, at the same bank
   or different banks/wallets (mark `internal`; `transfer` too when the
   other side may be in another statement).
2. Record only the user's own spending, and money coming in from someone
   else (family included).
3. Everything that isn't excluded is recorded: Item = the purpose when the
   statement gives one, otherwise the shop name or "Transfer"/"QR
   payment"; Source = bank/wallet; Remarks = the statement text (the
   "To <name>"/"From <name>" text is on the To Update card); Category from rules or
   blank. Never hold rows back. Rows missing a purpose and/or Category get
   a To Update card, shown one at a time right after an upload; skipped
   cards stay in the "To Update" tab. Editing the month tab directly closes
   a card.

Per-bank behaviour is documented at the top of each parser. Transfer
matching pairs parser-flagged transfers with each other before ordinary
rows, so a same-amount purchase can't take a transfer's partner.

## Privacy (public repo)

- Never commit statements, output, `config.toml` (passwords),
  `privacy_denylist.txt`, or `NOTES.local.md`. Never hardcode a password.
- Tests, docs and examples use **made-up** names, numbers and notes only
  (Jane Tan, Bob Lim, Tan Mei Ling…), never anything copied from a real
  statement. `tests/test_privacy.py` fails if any term in the local
  `privacy_denylist.txt` appears in a file git would publish. Add new real
  names to that list whenever a new statement comes in.
- The user's own context (which real people/accounts are which) is in the
  gitignored `NOTES.local.md`.
- Ask before every push to GitHub.
- Commits here use the GitHub noreply address
  (`109493984+chentzer@users.noreply.github.com`, set in this repo's git
  config), not the personal email: the repo is public.

