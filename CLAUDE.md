# CLAUDE.md: Heart of Columbus

Directory + five storefront demos for independent businesses in Columbus,
Indiana. A pitch, not a live service. See README.md.

## Publishing: `main` is not the live site

Every production deploy on Netlify costs 15 credits. The Pro plan includes
3,000 a month, and this repo alone made 159 production deploys from Nov 3 to
Nov 26, one per merge. The team ran out on 2026-11-26 and Netlify paused every
site Jake runs. Deploy Previews and branch deploys cost nothing, so (Jake,
2026-11-26):

- **Merging to `main` publishes nothing.** It makes a free branch deploy at
  `main--heartofcolumbus.netlify.app` (noindex, behind team login), and pull
  requests still get their free Deploy Preview.
- **heartofcolumbus.shop builds only from `live`**, and so does Cisco's
  (`ciscos-barber-shop`). The Publish workflow (`.github/workflows/publish.yml`)
  moves `live` up to `main` in batches: as soon as **5 site changes** are
  waiting, or the oldest has waited **4 hours**, whichever comes first. One
  publish is one production deploy, however many pull requests it carries.
  Jake said a daily publish was too slow (2026-11-26); the two numbers are
  `BATCH_SIZE` and `MAX_WAIT_HOURS` at the top of the workflow.
- **Urgent fixes go out at once:** put `[publish]` in the pull request title
  (a wrong phone number, hours, a closed business), or press Actions > Publish
  to the live site > Run workflow. Don't use it for anything that can wait
  four hours.
- **Docs and tests never publish on their own.** A merge touching only docs/,
  tests/, research/, .github/, art-source/, README.md or CLAUDE.md is not
  counted and rides along with the next real change.
- **Never commit on `live` or push to it by hand.** It only ever fast-forwards
  to `main`, and the workflow refuses to publish if it cannot.
- A merged pull request is not live until the next publish. Say so when you
  report one as done.

## HOC Driver (delivery driver app)

The driver page and Android app live in `sites/mi-tierra`. Before changing either,
read `sites/mi-tierra/android-live/DEVELOPING.md`. Merges to `main` that touch
`sites/mi-tierra` publish mitierra.heartofcolumbus.shop at once. This repository
is public: no signing key, password, private Drive link or APK ever goes in it.

## Standing rules

- **No visible dashes anywhere a person reads** (repo owner's directive): no em
  dash, no en dash (write ranges as "9 AM to 5 PM"), no spaced hyphen. Listed
  names with " - " show it as a comma. Hyphens inside words and phone numbers
  are fine. The build fails on any of these in a page's visible text. Imported
  event titles are cleaned the same way (`noDash` in `src/event-feeds.mjs`).
- **Never invent facts about a real business.** Addresses, phones, hours and
  prices come from public listings and are noted at the top of each page file.
  Anything unverified is shown with the `sample` tag. No made-up reviews,
  ratings, awards, owners' names or history.
- **Demos must read as demos.** Every storefront keeps the `demoBanner`, says
  "not affiliated", and never sends an order, booking or text. Badges for
  features we built say "(demo)". Demos stay `noindex` even after launch.
- **One indexing policy: `src/indexing.mjs`.** Nothing is indexed until
  `HOC_INDEX=1` is set AND the build runs on Netlify's production context, so a
  deploy preview stays noindex even with the variable set. build.mjs applies
  the policy to the robots meta (the layout leaves a `<!--robots-->` marker and
  no page can opt itself in), writes `dist/_headers` for X-Robots-Tag, writes
  `robots.txt`, and writes `sitemap.xml` only of indexable pages. Never set
  X-Robots-Tag in netlify.toml again: the header and the meta have to agree,
  and removing one alone does nothing. `NEVER_INDEX` lists what stays out
  after launch (demos, pickup, private inboxes, /saved/, /explore/, the print
  view, /es/ until it is signed off). Before launch robots.txt allows crawling
  on purpose: a crawler must fetch a page to read its noindex.
- **Independence is a claim with evidence: `src/data/ownership.mjs`.** A record
  confirmed to be a national chain or franchise leaves the directory, with the
  evidence URL, date and who checked kept there. Name matching never decides a
  row; an unconfirmed flag is `unknown` and stays listed. Copy never says "zero
  chains" or "every independent": nobody has verified every record. Totals are
  `directory.length`, so they follow the data.
- **Owner words and deals come only from owners** (`src/data/owner-words.mjs`):
  sent through the claim form, entered by hand with `sent` and `confirmed`,
  published as written; every deal has `ends` and comes down by itself.
  The authenticated Deals tab at /newsroom/desk/ can publish confirmed offers
  to /deals/ immediately, with dates interpreted in Columbus time.
- **Founding Members pay us, so the badge is a disclosure.**
  `src/data/members.mjs` is empty until an owner agrees and pays ($20 a month,
  20 founding spots since 2026-11-27, up from 10; every member is
  grandfathered into every feature, the small business ERP included,
  "promised and guaranteed" in Jake's words: `FOUNDER_PROMISE`). A member gets the "★ Founding Member" tag on its card
  and page, first place in its category list, and a disclosure line on its
  page and on any story tagging it (`src/news/disclosure.mjs`). Search
  ranking never reads membership, and the free listing never depends on it.
  The offer is explained at `/owners/#members`. tests/members.test.mjs.
- **Boost is paid, so it is always labeled.** `src/promotions.mjs` reads
  agreements in `src/data/sponsors.mjs` (`boost: true`, `confirmed`, `by`,
  `since`, `until`; empty until an owner pays). A boosted listing sorts to the
  top of its category and neighborhood lists, is featured in the Boosted row
  on the home page and /events/ (three at most), and shows as one side card on
  other pages in its category. Every one of those says "Boosted · paid", the
  sort never happens without the label, and the business's own page discloses
  it. It stops on `until` (rows also come down in the browser). Search ranking
  never reads it, nor does anything we write. Rates are Jake's to set; the
  owners page says "Ask about rates" until then. tests/promotions.test.mjs.
- **The publisher's own businesses: `src/data/family.mjs`.** Crossroads, Ship
  It With AI, Kawaii Katz and Legal Leaf show in every footer ("Also from the
  publisher"), on /about/ and beside each other's listings, always with the tie
  said in the same place, links tagged `utm_campaign=family`, Legal Leaf
  labeled 21+. Kawaii Katz and Legal Leaf never point at each other
  (`familyBeside`). A story tagging one discloses it (kind `own`). Never let
  family status touch ranking or sort. docs/cross-promotion.md is the audit;
  tests/family.test.mjs.
- **Owner picks come only from owners.** With none sent, no picks box shows at
  all (no placeholder rows); the business's own page gets a one-line invitation.
- **Public events only.** `access()` in `src/event-feeds.mjs` reads a listing's
  own words: rentals, team practices and closures ("No Drop-ins") leave the
  public list and come back as `left`, which /events/ counts and shows as venue
  notices. Exports use the same filtered list. Keep the patterns narrow: hiding
  a real public event is the worse mistake.
- **Private keys never ride in a query string.** The owner inbox and obituary
  review read `#k=` from the link, move it to sessionStorage, scrub the address
  bar and send it as an `x-hoc-key` header; those pages set no-referrer. The
  claim form is a real POST to /api/claim even without its script, and the
  function answers a form post with a plain page.
- **Canonicals come from the build.** Every page gets `<link rel="canonical">`
  and `og:url` from `HOC_ORIGIN` plus its own path (the layout leaves a
  `<!--canonical-->` marker); query strings are views of the same page. Share
  images and hreflang links are absolute. Don't hand-write a canonical.
- **Search ranks, it never hides.** `HoCMatch` decides what matches (every
  word somewhere); `HoCScore`/`HoCRank` in `public/js/site.js` order it: name,
  then a specific type, then street or neighborhood, then category. A type
  that is really a category label is marked `g` in the index and ranks low.
  `SYN` maps a search word to real kinds of the same thing (taco to taqueria);
  add to it only with that bar. Explore defaults to Best match, and
  tests/search.test.mjs runs the real site.js against the real data.
- **Homepage rails are a taste, not the list**: 8 places spread through the
  category, with "See all". The open-now rail ships the 48 places open the
  most hours and hides closed cards (never removes them), so they return when
  they open.
- **Art loads as WebP.** Export the PNG as art-source/README.md says, then run
  `python3 scripts/art-webp.py`; pages point at the `.webp`. App icons
  (`*-app-icon-*`) stay PNG; `python3 scripts/app-icons.py` draws the Columbus
  app icons that had none. JS and CSS are cached for a year because every reference
  carries `?v=<hash>`; a test fails on one that doesn't.
- **No art stands in for a business.** Cards, business pages, spotlight,
  explore, saved, map/table views and Spin show a real approved photo or no
  image region at all: `businessMedia()` in `src/data/media.mjs` is the one
  resolver (photo, logo, none), and `HoCCard` in `public/js/site.js` is its
  client twin. No category sticker, painted scene, cover art, emoji or
  initials, and a failed photo drops to text-only once. Stickers and painted
  scenes belong to category and editorial modules only. tests/business-media.test.mjs
  scans every built page; `python3 scripts/audit-business-art.py dist` is the
  redesign package's own scanner (docs/redesign/CLAUDE_DEEP_REDESIGN.md).
- **Business photos come only from the business.** `src/data/media.mjs` is
  the manifest; pages read it through `mediaFor()`, which shows nothing for an
  entry missing `permission`, `checked` or `credit`. Files live in
  `public/business-media/<slug>/`, are added with `scripts/add-photo.py`, and
  a file with no entry fails the tests. A photo on a business's own website is
  not permission, and no page may load a business photo from another server.
  Every listing without photos invites the owner (`/owners/?b=<slug>&want=photos#claim`).
  `docs/photo-outreach.md` is who to ask; it holds no image links on purpose.
- **Tailwind v4** (`src/styles.css`, themes as CSS variables per business).
  Class names built in `public/js` must appear literally so Tailwind finds them.
- Vanilla JS, no framework. `public/js/core.js` is the shared cart, time-slot
  and checkout engine; keep business logic in each storefront's own script.

## Directory and ordering

- `src/data/landscape.mjs` holds the wider landscape; `src/data/directory.mjs`
  merges it with the hand-built cards and files everything under the browse
  taxonomy (CATEGORIES, AREAS). Pages: `/c/` categories, `/n/` neighborhoods,
  `/b/<slug>/` one page per business, `/explore/`, `/saved/`, `/order/`,
  `/visit/` (facts in `src/data/visit.mjs`, each with `source` and `checked`), `/free/` (`src/data/free.mjs`, same rule), `/holidays/` (Small Business Saturday,
  gift cards on each business's own page via `gift` in commerce.mjs),
  `/help/` (self-service resource center, `src/data/help.mjs`, every entry with
  `source` and `checked`; `/help/card/` prints ten QR wallet cards; stories in
  `src/data/help-stories.mjs` stay drafts until a person signs off),
  `/film/` (the Columbus (2017) film trail, `src/data/film.mjs`: landmarks a
  cited source places in the film, nothing else),
  `/architecture/`, `/arts/` and `/cummins/` (guides from `src/data/architecture.mjs`,
  `arts.mjs`, `cummins.mjs`; every line sourced, public art only on public ground;
  Cummins is not affiliated),
  `/trails/<slug>/` (`src/data/trails.mjs`: each trail is a rule over the
  directory or landmarks, with an honor-system stamp card kept only in the
  browser; "not a program they joined", no prizes, no check-ins until a
  business is in partners.mjs),
  `/l/<slug>/` one page per landmark (`src/data/landmarks.mjs`; `PHOTOS` in
  `src/site.mjs` is a view over it). Events are hand-entered in
  `src/data/events.mjs` (signature events only, each with its official page);
  `public/js/events.js` picks what shows at load time, and the build writes
  `/events.ics`. Trip ideas (`/trips/<slug>/`) come from `src/data/trips.mjs`;
  their reasons are computed from data, and a test fails if a stop is not open
  for its whole slot. Local events (`/events/`, `/events/print/`) merge the
  library (Communico JSON) and parks (Tockify iCalendar) feeds live through
  `/api/events` (`netlify/functions/events.mjs`, CDN cached an hour; json,
  ics, csv and AP-style txt) with hand-entered `LISTINGS` for calendars
  with no feed (Arts Council, county fair, The Garage). Live music and
  arts (concerts, open mics, comedy, poetry) is a filter (`live`, `isLive`)
  plus `STAGES`: venues that post lineups only on social media are listed
  without dates until a date is seen on their own page. `SOURCES` in events.mjs lists
  them; parsing and exports live in `src/event-feeds.mjs`. Only title,
  time, place and ages are kept, never descriptions, and every item links
  to its organizer. The explore map has layers (businesses, landmarks with
  `public/art/pin-*.png`, this weekend's events, Social District) and a
  "near me now" mode at `/explore/?view=map&now=1`.
  Directory pages use plain CSS in `public/css/hoc.css`, not Tailwind.
- **One place record: `src/data/places.mjs`** (contract v1), an adapter over
  directory.mjs and landmarks.mjs, never a second copy. Ids are `b:<slug>` and
  `l:<slug>` and keep the public page address. `location.geo` says where a pin
  came from (google, listing, census, wikipedia, approx, none) and every
  business page prints it (`PIN_NOTE`); unpinned places stay in search and
  lists. `relation` is `listed` unless partners.mjs or members.mjs says
  otherwise. Several locations of one business share a `GROUPS` entry, each
  keeping its own page; dated pop-ups go in `APPEARANCES` (owner-sent only),
  never as an address edit. tests/places.test.mjs.
- Spanish: `/es/visit/`, `/es/free/`, `/es/film/`, `/es/holidays/`, `/es/l/<slug>/` and `/es/trips/<slug>/` from
  the same templates, strings and fact translations
  in `src/i18n/es.mjs` (a test fails if any sourced line on them has no Spanish).
  `header(active, { lang, alt })` and `footer({ lang })` switch the chrome;
  every Spanish page shows the "translation under review" note until a
  fluent speaker signs off.
- JSON-LD (`src/jsonld.mjs`) on business, landmark, trip and /visit/ pages,
  and breadcrumbs, built only from what the page shows (tests/jsonld.test.mjs).
  The sitemap comes from the indexing policy above. `HOC_ORIGIN` sets the
  absolute URLs.
- **A business's own website can correct the sweep: `src/data/own-facts.mjs`.**
  Address, hours (the page then credits "their own website" with the date),
  buttons to its own pages (`links`), and `also`: another section its own pages show it
  serves. It is listed there too (`inSection`, `asListedIn` in directory.mjs;
  explore reads `xc`) and keeps its home page. Every entry has `source` and
  `checked`; tests/own-facts.test.mjs and tests/cookie-paradise.test.mjs.
- Shop grids (`public/js/cart.js`) show only in-stock products with a photo
  (owner's rule: pristine and in stock); "See all" links to the rest.
- `src/data/web.mjs` (websites, phones, owner-set Google action links) and
  `src/data/commerce.mjs` (cart engine, live feed, first-party order/book links)
  are generated by `scripts/import-web.mjs` and `scripts/import-commerce.mjs`.
  The full scan is `scripts/probe-deep.mjs`, run by the "Probe commerce"
  GitHub workflow (edit `scripts/data/probe-request.txt` on a claude branch, or run it by hand; this sandbox cannot reach business sites): it reads each
  site's home page plus up to eight order/book/shop pages, saves every
  outside address it saw and the engines it fingerprinted (`PLATFORM_SIGNS`)
  to `scripts/data/probe-deep.json`. Rebuild with
  `node scripts/import-commerce.mjs scripts/data/probe-results.json scripts/data/probe-deep.json`;
  new provider patterns in `PROVIDERS` apply without probing again.
- **Listing attributes** (wheelchair access, dogs, outdoor seating, vegetarian)
  come from OpenStreetMap, never inferred: the "Pull OSM attributes" workflow
  (`scripts/pull-osm-attrs.mjs`, triggered by editing
  `scripts/data/attrs-request.txt` on a claude branch) saves
  `scripts/data/osm-attrs.json`; `node scripts/import-attrs.mjs` writes
  `src/data/attrs.mjs`, matching by address plus a shared name word (or a
  shared name word within 40 m when the map has no address) and leaving the
  rest in `scripts/data/attrs-unmatched.json` for a person. Every place they
  show carries "© OpenStreetMap contributors" and a fix link. Missing means
  unknown. `/visit/accessibility/` and the /explore/ `attr=` filter read them.
- **We never take payment or orders for a business that hasn't signed on.**
  "Order online" and "Book online" link to the business's own provider page
  (Toast, Square, Vagaro...). "Shop online" reads a public Shopify,
  WooCommerce or Squarespace catalog through `/api/shop` and hands the cart to
  the shop's own checkout (`src/commerce-core.mjs`, `public/js/cart.js`):
  Shopify by one cart permalink (with `note` asking for pickup and `ref`),
  WooCommerce by walking one tab of their store through each `?add-to-cart=`
  link (Woo takes one item per visit; variations carry parent id, variation id
  and every attribute, read from the parent's `variations`, the variation, or
  its "Name: Value" text), Squarespace as a list that opens each product page
  (no cart link exists). The cart groups lines by shop with each shop's
  address, open-now status and a pickup choice, and routes every pickup stop
  in one Google Maps link. Square and Wix catalogs need the owner's OAuth, so
  they stay links until an owner connects. `scripts/check-handoff.mjs` (the
  "Check cart handoff" workflow, triggered by editing
  `scripts/data/handoff-request.txt` on a claude branch) proves it on the real
  shops: it reads each catalog from the deployed site, follows our Woo add
  links in a fresh session and reads that cart back from the shop. It also
  runs nightly: `scripts/handoff-verdict.mjs` compares the run with the last
  one, results live on the `checks/handoff` branch (never main), and a broken
  shop (unreadable, empty, a failed Woo add, or a catalog that halved) opens
  or updates one "Cart check:" issue; a clean run closes it. Marketplaces that take a cut (DoorDash
  marketplace, Grubhub, Uber Eats) are never linked as "direct".
- **Pickup tickets** (`/api/pickup`, `netlify/functions/pickup.mjs`, adapted
  from Herbal Leaf Market's local-order route). A ticket is a record, never a
  payment. Only slugs in `src/data/partners.mjs` (empty until an owner agrees)
  get live tickets and a private board at `/pickup/board/?s=<slug>&k=<key>`
  (keys in the `HOC_BOARD_KEYS` env var, never in git). The five storefront
  demos make demo tickets that no business sees and that keep no phone number.
  Storage is Netlify Blobs via `src/blobs.mjs` (no npm dependency); without it
  the function returns 503 and the storefronts fall back to the local
  confirmation. Commission is `COMMISSION` in partners.mjs, 0 while the site
  says "no commission".
- **Newspaper sections.** `/markets/` shows delayed quotes for the Indiana
  companies in `src/data/markets.mjs` (8 symbols max, one Twelve Data call)
  through `/api/markets`; the key is `HOC_QUOTES_KEY` (env only) and the
  "Data provided by Twelve Data" line stays next to the table. `/obituaries/`
  links the funeral homes' own listings (`src/data/obituaries.mjs`) and takes
  family submissions at `/api/obituary`, reviewed at
  `/obituaries/review/#k=<HOC_ADMIN_KEY>`. We never write, generate or copy
  an obituary; one goes in `PUBLISHED` only with a `confirmed` date. Both
  pages print cleanly (`public/css/paper.css`).
- Landmark photos are Wikimedia Commons, credited on `/credits/`. They show
  Columbus, never a listed business. Art in `public/art/` is ours.

## News and visitor content (docs/roadmap.md)

- **Every new fact gets a source.** Data files for visits, landmarks,
  events, the Social District, meetings and trips carry `source` and
  `checked` on every entry. Tests fail without them.
- **Claude never writes news.** No stories, quotes, headlines, obituaries,
  letters or newsletters about real people, businesses or events. Build the
  templates, tools and tests; a named person writes and the editor approves.
  Exception, granted by the owner on 2026-11-24: Claude may write and expand
  history articles (`src/data/history/`) and guide-page copy, but only from
  sources it has actually read in that session, cited with the article. Never
  from memory; a source it cannot reach stays out. The editor's sign-off
  still applies, and news, obituaries and quotes not printed in a source are
  still off limits.
  Second exception, granted by the owner on 2026-11-24: the morning
  newsletter. The publisher directs every piece (angle, commentary, sources)
  at the writing desk (`/newsroom/desk/`, `src/news/desk.mjs`,
  `netlify/functions/desk.mjs`), the model drafts in the publisher's voice
  from those alone, and nothing reaches an edition until the publisher
  approves it (`blockers()` refuses a `[CHECK]`, a missing source or a
  dash). The model never invents a quote, a person, a number or a source.
  Two editions a day, every day, and they SEND on schedule unless the
  publisher presses Hold (Jake's decision, 2026-11-27): the morning (draft
  and note 6:15 AM, sent 6:45) and the evening (draft and note 5:30 PM, sent
  6:00), each to its own Resend topic so readers choose morning, evening or
  both (`src/news/paper-mail.mjs`, `netlify/functions/newsletter.mjs` and
  `newsletter-evening.mjs`, Hold at `/api/hold`). **Both jobs are OFF (Jake, 2026-12-06):** they sent
  "Morning edition [date]" and "Evening edition [date]" beside the newsletters
  Claude scheduled tasks now write, so `newsletter.mjs` and
  `newsletter-evening.mjs` have no schedule and their handlers answer 410.
  The desk and Hold are unchanged. An edition carries the
  desk's approved pieces and its "Up the road" IndyStar link (pasted by the
  publisher, never fetched), or with nothing approved the automatic edition,
  built only from published stories, our own data and first-hand public
  sources, with no writing help unattended. It needs the weather plus one
  more section or it is skipped. Overnight leads (`src/news/gather.mjs`) keep
  only a title, link and date from first-hand public sources, never another
  newsroom. docs/morning-paper.md is the routine.
  Third exception, granted by the owner on 2026-11-24: first drafts of the
  news slots in the print edition (`content/print/<edition>/`), for the
  publisher to read, rewrite and approve. Only from sources read in that
  session, listed in each file's `sources:`; no quote a source did not
  print; anything unconfirmed is marked `[CHECK: ...]` in the text. A draft
  stays `status: draft` with no byline until a named person takes it, and
  the editor's sign-off still applies.
- **Sample content must look fake** (Sampleton, "Sample Reporter") and carry
  `sample: true`; it never appears in a published section.
- **Automation makes leads, not stories.** Directory diffs and public-record
  scans write to `content/drafts/` for a reporter; nothing publishes without
  a person confirming it.
- **Disclose our ties.** A story tagging a business in `partners.mjs` or
  `sponsors.mjs` shows a disclosure line automatically.
- **Owner decisions stay marked.** `[OWNER: ...]` markers in
  `docs/newsroom-policies.md` stay until the owner decides; a test fails if
  one reaches a built page.

## Checking work

- `npm test` must pass.
- Check layout in headless Chromium at 390 and 1280+ with no horizontal scroll,
  and click through every storefront's order flow after touching `core.js`.
