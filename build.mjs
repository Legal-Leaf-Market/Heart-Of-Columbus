// Builds the site into dist/: renders every page from src/, compiles
// Tailwind, copies public/. Run: npm run build
import { readFile, writeFile, mkdir, cp, rm, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { renderHub } from './src/pages/hub.mjs';
import { pages as storefronts } from './src/pages/storefronts.mjs';
import { directoryPages } from './src/pages/directory-pages.mjs';
import { appPages } from './src/pages/app-pages.mjs';
import { pickupPages } from './src/pages/pickup-pages.mjs';
import { pickupDemoPages } from './src/pages/pickup-demo.mjs';
import { ownersPages } from './src/pages/owners-pages.mjs';
import { trackingPages } from './src/pages/tracking-pages.mjs';
import { foundersPages } from './src/pages/founders-pages.mjs';
import { visitPages } from './src/pages/visit-pages.mjs';
import { landmarkPages } from './src/pages/landmark-pages.mjs';
import { icsFeed } from './src/pages/events.mjs';
import { finalizeSeo } from './src/seo.mjs';
import { ORIGIN } from './src/jsonld.mjs';
import { upcomingEditions, dailyData } from './src/news/editions.mjs';
import { allFeeds } from './src/news/feeds.mjs';
import { stories as publishedStories } from './src/news/content.mjs';
import { shareCard } from './src/pages/news-pages.mjs';
import sharp from 'sharp';
import { prepareImages, responsiveImages } from './scripts/images.mjs';
import { dealPages } from './src/pages/deal-pages.mjs';
import { holidayPages } from './src/pages/holiday-pages.mjs';
import { filmPages } from './src/pages/film-pages.mjs';
import { skatePages } from './src/pages/skate-pages.mjs';
import { freePages } from './src/pages/free-pages.mjs';
import { worshipPages, worshipIndex } from './src/pages/worship-pages.mjs';
import { housingPages } from './src/pages/housing-pages.mjs';
import { nonprofitsPages } from './src/pages/nonprofits-pages.mjs';
import { guidePages } from './src/pages/guide-pages.mjs';
import { djPages } from './src/pages/dj-pages.mjs';
import { planPages } from './src/pages/plan-pages.mjs';
import { agriculturePages } from './src/pages/agriculture-pages.mjs';
import { tripPages } from './src/pages/trip-pages.mjs';
import { trailPages } from './src/pages/trail-pages.mjs';
import { accessPages } from './src/pages/access-pages.mjs';
import { calendarPages } from './src/pages/calendar-pages.mjs';
import { paperPages } from './src/pages/paper-pages.mjs';
import { sportsPages } from './src/pages/sports-pages.mjs';
import { helpPages, helpDockJson } from './src/pages/help-pages.mjs';
import { historyPages, articlesJson } from './src/pages/history-pages.mjs';
import { printPages } from './src/pages/print-pages.mjs';
import { searchIndex } from './src/site.mjs';
import { newsPages } from './src/pages/news-pages.mjs';
import { cmsConfig } from './src/news/cms.mjs';
import { dashes } from './src/visible.mjs';
import { bundleAttribution } from './src/attribution-bundle.mjs';
import { LAUNCH, indexable, ROBOTS_META, headersFile, robotsTxt, urlPath, emptyNewsSection } from './src/indexing.mjs';

const root = new URL('./', import.meta.url);
// Owner draft sites served at /preview/<slug>/ (see the end of this file).
const DRAFTS = ['tjs-chopshop', 'chamber-pilot', 'cookie-paradise', 'ciscos-barber-shop', 'love-me-wildly', 'mi-tierra', 'apna-kitchen', 'winnie-mochi-donut', 'zwanzigz'];
const out = new URL('dist/', root);
const hash = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 10);

await rm(out, { recursive: true, force: true });
await cp(new URL('public/', root), out, { recursive: true });
await bundleAttribution(out);

const images = await prepareImages(root, out);

// App icons use the site’s existing Columbus artwork.
const appIconArt = [
  ['contractors', 'home-services', '#f5f5e9'],
  ['churches', 'arch-books', '#f8f3fb'],
  ['nonprofits', 'community-heart', '#fdf4f3'],
  ['events', 'calendar', '#f1f7fb'],
  ['weddings', 'weddings', '#fcf4f7'],
];
for (const [key, sticker, background] of appIconArt) {
  const art = await readFile(new URL(`art/sticker-${sticker}.webp`, out));
  await Promise.all([180, 192, 512].map((size) => sharp(art)
    .resize(size, size, { fit: 'contain', background })
    .flatten({ background })
    .png().toFile(new URL(`art/${key}-app-icon-${size}.png`, out).pathname)));
}

// Tailwind scans src/ and public/js for class names.
await mkdir(new URL('assets/', out), { recursive: true });
execFileSync(new URL('node_modules/.bin/tailwindcss', root).pathname,
  ['-i', 'src/styles.css', '-o', 'dist/assets/app.css', '--minify'],
  { cwd: root.pathname, stdio: ['ignore', 'ignore', 'inherit'] });

const assets = { css: hash(await readFile(new URL('assets/app.css', out))) };
for (const f of await readdir(new URL('public/css/', root))) assets[f] = hash(await readFile(new URL(`public/css/${f}`, root)));
for (const f of await readdir(new URL('public/js/', root))) {
  const h = hash(await readFile(new URL(`js/${f}`, out)));
  assets[f] = h;
  if (f === 'core.js') assets.core = h;
}

const pages = [
  { path: 'index.html', html: renderHub({ assets }) },
  ...storefronts.map((p) => ({ path: `${p.slug}/index.html`, html: p.render({ assets }) })),
  ...directoryPages({ assets }),
  ...appPages({ assets }),
  ...pickupPages({ assets }),
  ...pickupDemoPages({ assets }),
  ...ownersPages({ assets }),
  ...trackingPages({ assets }),
  ...foundersPages({ assets }),
  ...visitPages({ assets }),
  ...landmarkPages({ assets }),
  ...tripPages({ assets }),
  ...trailPages({ assets }),
  ...accessPages({ assets }),
  ...freePages({ assets }),
  ...worshipPages({ assets }),
  ...housingPages({ assets }),
  ...nonprofitsPages({ assets }),
  ...djPages({ assets }),
  ...planPages({ assets }),
  ...agriculturePages({ assets }),
  ...filmPages({ assets }),
  ...guidePages({ assets }),
  ...holidayPages({ assets }),
  ...dealPages({ assets }),
  ...newsPages({ assets }),
  ...calendarPages({ assets }),
  ...paperPages({ assets }),
  ...sportsPages({ assets }),
  ...helpPages({ assets }),
  ...historyPages({ assets }),
  ...skatePages({ assets }),
  ...printPages({ assets }),
];
await mkdir(new URL('data/', out), { recursive: true });
await writeFile(new URL('data/directory.json', out), JSON.stringify(searchIndex()));
await writeFile(new URL('data/worship.json', out), JSON.stringify(worshipIndex()));
await writeFile(new URL('events.ics', out), icsFeed());
await mkdir(new URL('admin/', out), { recursive: true });
await writeFile(new URL('admin/config.yml', out), cmsConfig());
await mkdir(new URL('history/', out), { recursive: true });
await writeFile(new URL('history/articles.json', out), articlesJson());
// The floating help dock's search (public/js/help-dock.js) reads this.
await mkdir(new URL('help/', out), { recursive: true });
await writeFile(new URL('help/index.json', out), helpDockJson());
// The newsletter's next fourteen editions, for the morning job (src/news/editions.mjs).
await mkdir(new URL('newsletter/editions/', out), { recursive: true });
for (const ed of upcomingEditions()) await writeFile(new URL(`newsletter/editions/${ed.date}.json`, out), JSON.stringify(ed));
await writeFile(new URL('newsletter/daily.json', out), JSON.stringify(dailyData()));
// RSS: the whole paper, each series and each section (src/news/feeds.mjs).
for (const [file, xml] of allFeeds()) { const u = new URL(file, out); await mkdir(new URL('./', u), { recursive: true }); await writeFile(u, xml); }
// Share cards: each story's lead photo cut to 1200 x 630 for Facebook, texts
// and X, so a shared link shows the story rather than the site logo.
await mkdir(new URL('og/news/', out), { recursive: true });
for (const s of publishedStories) {
  const card = shareCard(s);
  if (!card) continue;
  const src = new URL('public' + s.images[0].file, root);
  if (existsSync(src)) await sharp(src.pathname).rotate().resize(1200, 630, { fit: 'cover', position: 'attention' }).jpeg({ quality: 82 }).toFile(new URL(card.src.slice(1), out).pathname);
}
// The robots meta is decided here, per path, by the one policy in
// src/indexing.mjs. The layout leaves a marker so no page can opt itself in.
for (const p of pages) {
  if (!p.path.endsWith('.html')) continue;
  if (!p.html.includes('<!--robots-->')) { console.error('No robots marker in ' + p.path); process.exit(1); }
  p.html = p.html.replace('<!--robots-->', indexable(p.path, p.html) ? '' : ROBOTS_META);
}
await writeFile(new URL('_headers', out), headersFile(pages.filter(emptyNewsSection).map((p) => p.path)));
await writeFile(new URL('robots.txt', out), robotsTxt(ORIGIN));
for (const p of pages) {
  p.html = finalizeSeo(responsiveImages(p.html, images), p.path);
  const file = new URL(p.path, out);
  await mkdir(new URL('./', file), { recursive: true });
  await writeFile(file, p.html);
}

// The sitemap lists exactly the pages the policy indexes, so it exists only
// after launch and can never name a noindex page.
if (LAUNCH) {
  const live = pages.filter((p) => p.path.endsWith('index.html') && indexable(p.path, p.html));
  const loc = (p) => ORIGIN + '/' + p.path.replace(/index\.html$/, '');
  await writeFile(new URL('sitemap.xml', out), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${live.map((p) => `  <url><loc>${loc(p)}</loc></url>`).join('\n')}\n</urlset>\n`);
  console.log(`Sitemap: ${live.length} indexable pages`);
}

// No dashes a person can see: em, en, or a spaced hyphen standing in for one,
// in page text or alt, title, aria-label, placeholder and meta content
// (src/visible.mjs). Em dashes are refused anywhere in the page, JSON-LD too.
const dashed = pages.flatMap((p) => {
  if (!p.path.endsWith('.html')) return [];
  const hits = dashes(p.html);
  if (p.html.includes('—') && !hits.length) hits.push('em dash in markup');
  return hits.length ? [`${p.path}: "${hits[0]}"${hits.length > 1 ? ` (+${hits.length - 1} more)` : ''}`] : [];
});
if (dashed.length) { console.error(`Visible dash on ${dashed.length} page(s). Use a comma, colon, period or "to":\n  ` + dashed.slice(0, 40).join('\n  ')); process.exit(1); }
// Draft websites for owners (sites/<slug>/) are served as they are at
// /preview/<slug>/ so a link can be sent before the owner has a host. They are
// standalone pages, never indexed: the policy above lists /preview/, and a draft
// without its own noindex meta stops the build.
for (const slug of DRAFTS) {
  const src = new URL(`sites/${slug}/`, root);
  const dest = new URL(`preview/${slug}/`, out);
  await mkdir(dest, { recursive: true });
  // A draft's own second page in a folder, linked from its home page.
  const inner = ['wedding-catering/index.html'].filter((f) => existsSync(new URL(f, src)));
  for (const f of [...(await readdir(src)).filter((f) => f.endsWith('.html')), ...inner]) {
    // Forms work on the draft's own site only. Here Netlify must not register them.
    const html = (await readFile(new URL(f, src), 'utf8')).replace(/ (?:data-netlify(?:-honeypot)?|netlify(?:-honeypot)?)(?:="[^"]*")?(?=[ >])/g, '');
    if (!html.includes(ROBOTS_META)) { console.error(`Draft sites/${slug}/${f} has no noindex meta`); process.exit(1); }
    const hits = dashes(html);
    if (hits.length) { console.error(`Visible dash in sites/${slug}/${f}: "${hits[0]}"`); process.exit(1); }
    await mkdir(new URL('./', new URL(f, dest)), { recursive: true });
    await writeFile(new URL(f, dest), html.replaceAll('__HOC_ATTR_VERSION__', assets['attribution.js']));
  }
  // Graphics the draft points at: img/ (owner photos), brand/ (logos, icons,
  // artwork), motion/ (a draft's own animation CSS and JS), audio/ (its
  // soundtrack, loaded only on play) and app/ (install icons). Brand docs and
  // any page inside these folders stay in the repo.
  const asset = (f) => !/\.(gitkeep|md|html)$/.test(f) && !/[\\/]docs([\\/]|$)/.test(f);
  for (const dir of ['img/', 'brand/', 'motion/', 'audio/', 'app/']) {
    if (existsSync(new URL(dir, src))) await cp(new URL(dir, src), new URL(dir, dest), { recursive: true, filter: asset });
  }
  // An installable draft: its app manifest and service worker sit at its root.
  for (const f of ['manifest.webmanifest', 'sw.js']) {
    if (existsSync(new URL(f, src))) await cp(new URL(f, src), new URL(f, dest));
  }
}
console.log(`Built dist/: ${pages.length} pages`);
