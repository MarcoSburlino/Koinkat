# Changelog

All notable changes to Koinkat are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project
uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [2.1.1] - 2026-12-28

### Fixed
- Transactions that a bank lists late are no longer missed. Some banks add
  the money to your balance at once but list the transaction days later with
  an earlier booking date, for example over a public holiday. A sync now looks
  14 days behind the previous one instead of 1. Transactions you already have
  are recognised and skipped. If you deleted an imported transaction from the
  last 14 days, the next sync can bring it back.

### Security
- Updated bundled libraries with published advisories: React Router 7.18.8,
  hono 4.13.28, cross-spawn 7.1.2, serde_json 1.0.157, url 2.5.9 and
  cookie 0.18.4.

## [2.1.0] - 2026-12-13

### Added
- Close an account you no longer use (the archive icon on its Dashboard
  card). Unlike deleting it, closing keeps every transaction, so past
  spending, budgets and reports stay as they were. The account leaves your
  accounts list, net worth and the account pickers; any money still in it
  stops counting from the closing date. A bank-linked account stops
  syncing, and when it was the only account on that bank connection,
  Koinkat also cancels the consent at Enable Banking. Closed accounts are
  listed under "Show closed accounts", where you can reopen them.

### Changed
- The read-only MCP server lists closed accounts with `closedAt` and
  leaves them out of its account totals. It now supports databases through
  migration v17.

## [2.0.0] - 2026-11-15

A new look, an optional AI assistant that runs on your own computer, and
Koinkat's data server for the AI apps you already use.

### Added
- An optional AI assistant, off by default. Turn it on for a workspace in
  Settings, then ask about your money on the new Assistant page ("how much
  did I spend on food in October?"). Answers come from a model running on
  your own computer (Ollama, LM Studio or llama.cpp), so nothing leaves
  your device. It can only read and calculate, through Koinkat's read-only
  MCP server. Chats are saved in the workspace and included in backups.
  Needs Node.js 22.13 or newer.
- Use Koinkat from Claude Code, Codex or another AI app: Settings can add
  Koinkat's read-only MCP server to your own Claude Code or Codex, or copy
  its setup for any MCP client. Those chats happen in that app, under your
  own account. The server's source lives in this repository, in `mcp/`.
- Budgets shows a spending pace chart for the month: what you have spent
  day by day against an on-track line to your limit, with a projection to
  month end for the current month.
- The Dashboard shows how your balance moved this year; Summary shows the
  balance at the end of each month.

### Changed
- A refreshed look across the app. Charts use a new colour palette that
  stays distinguishable with colour blindness, thinner bars, round axis
  numbers and tooltips in the app's own type. The Budgets year chart now
  shows what you spent inside each month's budget, in red when over;
  click a month to open it. The Dashboard shows each account's share of
  your net worth in one bar instead of a pie that turned into a single
  colour when accounts shared one. The sidebar is grouped into Money,
  Insights and Setup, filters sit in the page header, and delete buttons
  turn red only when you point at them.
- Settings is reorganised into clear sections (General, Bank connection,
  AI assistant, Backups & data, About) with a side menu, and each section
  says whether it applies to this workspace or to all of them.
- Koinkat Demo now uses the real Enable Banking sandbox flow instead of
  offline bank fixtures. It has yellow branding, a separate executable and
  credential namespace, and its own callback scheme. Production credentials
  are rejected using provider application metadata. Offline fixtures remain
  available in development. Demo is built by the maintainer for setup
  tutorials and is not part of the public installers. See `docs/demo.md`.

### Security
- Updated the TLS and networking libraries (rustls, rustls-webpki,
  webpki-roots, quinn-proto) to fix published advisories.
- Updated event-listener and quinn-udp to fix published advisories.

## [0.1.7] - 2026-09-27

The Summary page shows your real balances.

### Fixed
- The Summary page's starting balance and monthly balances drifted. They
  were worked out from income minus spending, but a balance also moves with
  transfers, with money friends pay back, and with the full amount of a
  split expense. With one account selected, every transfer in or out of it
  threw the figures off; with all accounts, repayments and money sent to
  accounts outside Koinkat did. The balances now follow exactly what moved
  each account, so the December balance of the current year matches the
  account's balance today. Income, spending and profit are unchanged.

## [0.1.6] - 2026-09-26

Transfers between your own accounts stop counting as income and spending,
and the screen keeps up with your bank.

### Fixed
- Automatic backups never ran in 0.1.5. The app was not allowed to look
  inside its own `backups` folder, so every daily backup, every "Back up
  now" and every safety copy before a delete failed quietly, and first-run
  setup showed "Koinkat could not check its backups". Backups now work; the
  first one is taken a couple of seconds after you open a workspace.
- Money moved between two of your accounts was counted as spending on one
  and income on the other. Koinkat did look for such pairs, but only in the
  last 90 days, only on the Transactions page, and it skipped pairs it could
  not convert between currencies even when both sides were in the same one.
  It now looks through your whole history, and uses the other side's account
  number when the bank reports it: when that number is one of your own
  accounts, the pair is marked as confirmed by your bank.
- A pair you had marked as a transfer stayed in the Review queue, still
  asking for a category. Transfers now leave Review, including pairs
  marked before this release.
- Saying "not a transfer" to a wrong suggestion hid both transactions from
  transfer detection for good, so neither could be matched with its real
  partner. Now only that pairing is forgotten.
- After a bank sync, including the automatic one when Koinkat opens, the
  page you were on kept showing the old data until you switched pages. Every
  page now refreshes in place, and the Review badge updates with it.
- Dropdowns in Review (category, budget event) could open below the bottom
  of the window, and opening one could make the page jump. They now open
  upward when there is no room below, always stay inside the window, are
  not cut off inside pop-ups, and never scroll the page. Escape closes just
  the dropdown. The currency picker behaves the same way.
- A suggested category in Review showed as "Select category..." until you
  opened the dropdown. It now shows its name straight away.

### Added
- Suggested transfers at the top of Review, with "It's a transfer" and
  "Not a transfer", and a one-click confirm for every pair your bank
  confirms.
- "It's a transfer..." on each Review row, and "Mark as transfer" on a
  transaction's edit page, to pick the other side yourself, or to say that
  the other account isn't in Koinkat.
- A transfer's edit page shows what it is paired with and has "Not a
  transfer", so a transfer can always be undone.

### Changed
- Run "Resync history" once after updating so Koinkat can read the other
  side's account number on transactions imported before this release.

## [0.1.5] - 2026-09-26

If you have data, Koinkat should always find it. This release is about the
ways it could fail to.

### Added
- Automatic backups. Every day you use Koinkat, it copies the whole
  database into a `backups` folder next to it, refreshes that copy after
  each bank sync, and takes one more before you delete a user or a
  workspace. The newest 10 are kept. Backups are only ever taken from a
  database that has users, so an empty one can never push a good backup
  out, and a copy interrupted halfway is never mistaken for a backup.
  Settings > Backup & export shows them and has Back up now.
- When Koinkat opens to a database with no users and backups exist, it
  offers to restore one - on the "found no users" screen and on first-run
  setup alike. Restoring deletes nothing: the current database is renamed
  and kept, the backup is copied in, and Koinkat asks you to reopen it so the
  restored data is brought up to date.
- If the database still holds workspaces but the user they belong to has
  gone missing, Koinkat now says so and offers Recover, which puts that user
  back. It used to offer first-run setup, which would have created a new,
  empty user and left the real workspaces out of reach.

### Fixed
- Starting over could lock Koinkat for good. After deleting the last user,
  or deleting the data folder by hand as the README's uninstall notes
  described, every later launch opened on "Koinkat could not open your
  data" with only a Retry button, and insisted nothing had been deleted.
  The app remembers that it has been set up in a separate folder from the
  database, and nothing ever cleared that memory. Deleting the last user now
  clears it, and when the database opens with no users the screen says so
  plainly and offers Start fresh behind a typed confirmation. Start fresh
  deletes nothing.
- Opening your data with an older copy of Koinkat than the one that last
  used it said the problem "usually clears up on a retry". It never does:
  the newer version had updated the database, and the older one cannot read
  the result. The data was intact all along. Koinkat now says exactly that
  and links to the latest version instead of offering a Retry that cannot
  work. (This helps from this release on; older releases still show the old
  message.)
- The "Open data folder" button on the startup error screen never did
  anything in a release build: the system refused to open a folder path,
  and the refusal was silently ignored. It is replaced by a Copy folder path
  button that works.

### Changed
- The uninstall notes name both folders Koinkat keeps on disk, and explain
  how to start over from inside the app.
- The Rust side's transaction commands, which every write in the app goes
  through, are now tested on all three operating systems through Tauri's
  own IPC layer with the exact arguments the app sends.

## [0.1.4] - 2026-09-19

The outcome of a full correctness audit. Eight classes of defect, each one
able to give you a wrong number and none of them obvious from the screen.
If you have been running Koinkat with more than one currency, with bank
imports, or with split expenses, some of your stored figures may have been
wrong; this release stops that happening again. Test coverage grew from 174
to 249, on a harness that runs the real migrations against a real database.

### Fixed
- Two things happening at once could lose one of them. Every write now runs
  inside a transaction that owns a single database connection from start to
  finish. Two expenses of 10 recorded against a balance of 100 leave 80;
  previously one could overwrite the other and leave 90.
- Converted amounts could come out as zero. The exchange rate was rounded to
  four decimal places before being applied, which flattens any rate below
  0.0001 to nothing: 1,000,000 VND converted to 0.00 USD instead of 40.00.
  Rates are now applied at full precision and stored to twelve decimal
  places. Four decimal places remain what you see, not what is used.
- Switching workspace while a conversion was in flight could write the
  result into the workspace you switched to. Those writes now cancel
  instead.
- Deleting a pending bank transaction changed your balance, even though
  adding it never had. Pending rows are balance-neutral in both directions
  now, so deleting a pending expense of 10 from 100 leaves 100.
- A pending transaction that settled could be counted twice, or deleted
  outright by the cleanup that follows a sync. A settling row is now matched
  and promoted in place. Two genuinely identical payments still stay two
  separate rows.
- Re-authorizing a bank created a second copy of each account and
  double-counted its balance. Accounts are now recognized across sessions by
  the bank's own stable identifier, falling back to IBAN and currency.
- A split expense reimbursed for more than it cost was reported as spending
  rather than as money back. Costing 100 and being reimbursed 120 now reads
  as -20.
- Entering a same-currency transaction no longer fails when exchange rates
  are unavailable.
- Exported database backups are taken as a single consistent snapshot, so a
  backup can no longer miss recent changes or include abandoned ones.

### Changed
- The full licence text ships with the app and is readable under
  Settings > About.
- Line endings for migration files are pinned. The app identifies each
  migration by an exact byte-for-byte hash, so a build made on a machine
  configured differently could refuse to open an existing database.

## [0.1.3] - 2026-09-12

One bug, but an alarming one. After restarting Windows, Koinkat could open
on the first-run "Create your Koinkat user" screen while the database sat
on disk completely intact. Nothing was ever deleted, and no release has
ever deleted anything here, but the app said otherwise and invited you to
start over. This release makes that failure impossible to mistake for a
fresh install, and moves the record of which user and workspace are active
somewhere that survives.

### Fixed
- A database that cannot be read at startup no longer renders the
  registration form. Startup used to pick its fallback screen from the list
  of users, which is still empty when loading that very list is what
  failed, so it concluded you were new. A restart leaves SQLite's
  write-ahead log to recover, and Koinkat opened a second connection pool
  on the same file while that was happening, which is what made the read
  fail intermittently. The second pool is gone.
- Retrying after a failed start now works. The database handle cached the
  failed attempt and replayed it for the rest of the session, so nothing
  could recover without quitting the app.
- Exporting the database now flushes the write-ahead log first. The export
  copied only the main file, so recent transactions could be missing from
  the backup without any sign that anything was wrong.
- Losing the active user or workspace no longer happens because of a read
  that errored. Those pointers are now discarded only when a successful
  read confirms the row is genuinely gone.

### Added
- A dedicated screen for a startup failure, stating plainly that nothing
  has been deleted, naming the database file, and offering a retry. It has
  no way to create a user, deliberately.

### Changed
- The active user and active workspace are stored in the database itself
  (migration v12) rather than only in the webview's local storage, which
  Windows can clear and which is not shared between builds. Your existing
  selection is carried over on first launch.
- If the pointer is missing at startup and there is only one user or only
  one workspace, Koinkat now opens it instead of asking you to pick from a
  list of one.

## [0.1.2] - 2026-08-28

Mostly the outcome of a legal and compliance review. The user-visible
changes are corrected wording and one bug fix; the substantive change is
that the licences of the bundled code and typefaces now travel with the
installer, which they previously did not.

### Added
- `THIRD-PARTY-LICENSES.md` covering every shipped npm package and Rust
  crate, generated from the lockfiles and bundled inside the installer.
  Settings gains a "Third-party licences" viewer for the same file. MIT,
  BSD, Apache-2.0 and the SIL OFL all require their notices to accompany
  a distributed binary, and the three bundled typefaces are compiled into
  the app.
- A note in the bank setup guide stating that Koinkat is not affiliated
  with, endorsed by or sponsored by Enable Banking Oy, and dating the
  Control Panel walkthrough.
- Guidance on revoking a bank consent early, naming your bank's own
  consent dashboard and Enable Banking's consents page. Neither was
  documented before.

### Changed
- Corrected the privacy and network claims in the README, the privacy
  policy and the installer metadata. The content-security policy
  constrains the webview; it does not constrain the Rust dependency tree,
  and the previous wording implied otherwise. The outbound-connection
  list now also covers links opened in your browser.
- The callback page is now presented as two equal options, Koinkat's
  shared page or your own copy, with the trade-off stated: whose
  infrastructure the authorization code passes through. The page is
  served from GitHub Pages, which records the request URL; GitHub exposes
  no request logs to the owner of a Pages site.
- The crash screen no longer claims your data is safe, which it cannot
  know. It says what it does know: the database is a file on your device,
  nothing was sent anywhere, and unsaved input may be lost.
- `CONTRIBUTING.md` states that contributions are licensed inbound under
  GPL-3.0-or-later.

### Fixed
- Disconnecting a bank no longer reports success when revoking the
  Enable Banking session failed. The local link is still removed, because
  that is what you asked for, but you are now told the consent at your
  bank may still be live and where to revoke it. Previously every failure
  was discarded, so disconnecting while offline looked identical to
  disconnecting successfully.

## [0.1.1] - 2026-08-03

### Added
- macOS builds are signed with an Apple Developer ID certificate and
  notarized by Apple, so the "damaged and can't be opened" dialog no
  longer appears.
- macOS builds are universal and run on Intel Macs as well as Apple
  Silicon. 0.1.0 was Apple Silicon only.

### Changed
- The app's typefaces (DM Sans, DM Serif Display, JetBrains Mono; all
  SIL OFL 1.1) are now bundled instead of loaded from Google Fonts, so
  launching Koinkat no longer contacts any font host and works fully
  offline; the content-security policy no longer allows the Google
  Fonts domains.
- Refreshed the app icon set.

### Fixed
- Corrected the Enable Banking setup guidance in the README and the
  in-app guide: restricted-mode activation covers only the accounts you
  link in the Control Panel, with a matching troubleshooting entry for
  the empty-account-list case.
- Grouped budget writes now run as single atomic SQLite batches, immune
  to pool-connection recycling dropping a transaction mid-flight
  ("cannot commit - no transaction is active"); database-plugin errors
  now surface their real message, and a failed budget deletion shows
  its reason in the dialog instead of failing silently.

## [0.1.0] - 2026-07-14

Initial public release.

### Added
- Bank linking via Enable Banking (PSD2): user-supplied application ID
  and RS256 private key, with Koinkat's shared callback page pre-filled
  as the redirect URL (editable for self-hosters). Resilient sync that
  survives banks rejecting the transaction-status filter, PSD2 rate
  limits, and pending-to-booked transaction transitions.
- Review inbox with learning categorization (user rules, learned rules,
  MCC fallback), split-expense tracking with reimbursements, recurring
  expense detection, monthly budgets with per-month overrides and one-off
  events, yearly summary and category analysis with drill-down.
- Multi-currency accounts with decimal-exact money math (big.js), daily
  FX rates from a public CDN, privacy mode, JSON and raw-database export.
- Multi-workspace isolation: every workspace has its own accounts,
  categories, budgets, rules, and bank connections.
- The Enable Banking private key is stored in the OS credential store
  (Windows Credential Manager / macOS Keychain / Linux secret service)
  with a local-database fallback; legacy database-stored keys migrate to
  the keychain automatically on first read.
- The Dashboard banner shown for sandbox workspaces can be dismissed for
  the current session.
- Adopted the GPL-3.0-or-later license (full text in LICENSE).

### Security
- Production builds exclude all mock/debug code (enforced by a
  post-bundle scanner), ship without webview devtools, and restrict
  network access to the Enable Banking API and the exchange-rate CDN via
  CSP. OAuth deep-link callbacks are CSRF-validated. See SECURITY.md for
  the vulnerability disclosure policy and the README for the full
  security model.
