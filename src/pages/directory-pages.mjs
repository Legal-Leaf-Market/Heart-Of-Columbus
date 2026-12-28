// Category, neighborhood, business, explore, saved and credits pages.
import { FAMILY, familyBeside, familyHref } from '../data/family.mjs';
import { socialProfile } from '../social-profiles.mjs';
import { reviewSnapshot, reviewsPage } from './reviews.mjs';
import { tagUrl, hocAttr } from '../ref.mjs';
import { page, esc, t } from '../layout.mjs';
import { directory, CATEGORIES, AREAS, catBySlug, subBySlug, areaBySlug, km, inSection, asListedIn } from '../data/directory.mjs';
import { PRICE } from '../data/members.mjs';
import { header, footer, card, rail, svg, PHOTOS, artIcon, catSticker, sticker, STICKERS, CAT_STICKER, MEDIA_FAIL, tel, mapsLink, breadcrumbs, websiteAction, businessIllustration } from '../site.mjs';
import { editorialFor, editorialHero, sectionHero, EXPLORE_ART, EDITORIAL_CAPTION } from '../editorial-art.mjs';
import { placeFromBusiness, PIN_NOTE } from '../data/places.mjs';
import { fmtRange, DAY_NAMES } from '../hours.mjs';
import { boostFirst, boostedSide, boostNote } from '../promotions.mjs';
import { MEDIA as MEDIA_ALL, mediaFor, mediaSrc, businessMedia } from '../data/media.mjs';
import { LANDMARKS } from '../data/landmarks.mjs';
import { EVENTS } from '../data/events.mjs';
import { dateRange } from './events.mjs';
import { businessLd, itemListLd } from '../jsonld.mjs';
import { spotlightSection, ownersPicks, spotFor } from './spotlight.mjs';
import { ownerWords } from './owner-words.mjs';
import { tierOf, founderNumber } from '../data/claims.mjs';
import { paletteFor } from '../data/brands.mjs';
import { attrBlock, ANY_ATTRS, ATTR_FILTERS } from '../attrs.mjs';
import { SPOTLIGHT_SLUGS } from '../data/spotlight.mjs';
import { storiesTagged } from '../news/content.mjs';
import { storyList } from '../news/render.mjs';
import { CISCO_PREVIEW, ciscoRoomHead, ciscoRoomBackdrop, ciscoRoomControl } from './cisco-room.mjs';

// Weekly hours table, Monday first, with today highlighted by site.js.
const hoursTable = (rows) => {
  const order = [1, 2, 3, 4, 5, 6, 0];
  return `<table class="hours"><caption>Hours</caption>${order.map((d) => {
    const r = rows.filter((x) => x[0] === d);
    return `<tr data-today="${d}"><th scope="row">${DAY_NAMES[d].slice(0, 3)}</th><td>${r.length ? r.map((x) => fmtRange(x[1], x[2])).join(', ') : 'Closed'}</td></tr>`;
  }).join('')}</table>`;
};

const styles = ['hoc.css'];
const smokeAgeGate = (body) => body.replace(/(<main\b[^>]*>)([\s\S]*?)(<\/main>)/, (_, open, content, close) => `
${open}
<section class="wrap prose py-12" data-age-gate aria-labelledby="smoke-age-title">
  <h2 id="smoke-age-title">Smoke &amp; Vape is for ages 21 and up</h2>
  <p>Confirm that you’re at least 21 to view these listings.</p>
  <div class="flex flex-wrap gap-3">
    <button type="button" class="btn" data-age-confirm hidden>I’m 21 or older</button>
    <a class="btn btn-ghost" href="/explore/">Back to Explore</a>
  </div>
  <noscript><p>Enable JavaScript to confirm your age.</p></noscript>
</section>
<div data-age-content hidden>${content}</div>
${close}`);

const monthYear = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const longDate = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');

export const membersFirst = (list) => [...list.filter((b) => b.member), ...list.filter((b) => !b.member)];
const listGrid = (items) => `<div class="grid" data-grid>${items.map((b) => card(b)).join('')}</div>`;

// Types whose own list page can be seen as Cards, Map, Table or Board
// (public/js/views.js). Barbershops first; add a type slug to give it the same.
export const VIEW_TYPES = new Set(['barbers']);

// The switcher, the empty view panes and the few facts views.js needs that the
// search index leaves out: each place's own booking or ordering link, and the
// neighborhood names. Everything else comes from /data/directory.json.
const viewBar = (title) => `<div class="wrap vbar" data-v-bar hidden>
  <div class="vswitch" role="group" aria-label="Show ${esc(title.toLowerCase())} as">
    <button type="button" data-v="cards" aria-pressed="true">${svg('grid', 'ic-sm')}<span>Cards</span></button>
    <button type="button" data-v="map" aria-pressed="false">${svg('map', 'ic-sm')}<span>Map</span></button>
    <button type="button" data-v="table" aria-pressed="false">${svg('table', 'ic-sm')}<span>Table</span></button>
    <button type="button" data-v="board" aria-pressed="false">${svg('board', 'ic-sm')}<span>Board</span></button>
  </div>
  <label class="vgroup" data-v-group-box hidden>Group by <select data-v-group>
    <option value="area">Neighborhood</option><option value="book">Booking</option><option value="open">Open now</option>
  </select></label>
  <p class="vkey"><span class="vkey-book">Books online</span><span class="vkey-other">No online booking listed</span></p>
</div>`;
const viewPanes = (title) => `
  <aside class="vmap" data-v-map hidden>
    <div class="vmap-canvas" data-v-canvas role="region" aria-label="Map of these ${esc(title.toLowerCase())}"></div>
    <label class="vmap-move"><input type="checkbox" data-v-move> Search as I move the map</label>
    <p class="vmap-note" data-v-note aria-live="polite"></p>
  </aside>
  <div class="vtable" data-v-table hidden></div>
  <div class="vboard" data-v-board hidden></div>`;
const viewData = (items) => `<script type="application/json" data-v-data>${JSON.stringify({
  areas: Object.fromEntries(AREAS.map((a) => [a.slug, a.label])),
  links: Object.fromEntries(items.map((b) => [b.slug, {
    ...(b.book[0] ? { b: [b.book[0].label, b.book[0].url] } : {}),
    ...(b.order[0] ? { o: [b.order[0].label, b.order[0].url] } : {}),
  }])),
}).replace(/</g, '\\u003c')}</script>`;
const countBy = (items, key) => items.reduce((m, b) => ((m[b[key]] = (m[b[key]] || 0) + 1), m), {});

// Client-side refine bar on list pages: filter what's already on the page.
const refine = (items, { areas = true, subs = null } = {}) => {
  const byArea = countBy(items, 'area');
  const chips = [];
  if (subs)
    chips.push(
      `<div class="chips" role="group" aria-label="Type"><button type="button" class="pill" data-f-sub="" aria-pressed="true">All types</button>${subs
        .map((s) => `<button type="button" class="pill" data-f-sub="${s.slug}" aria-pressed="false">${s.emoji} ${esc(s.label)}</button>`)
        .join('')}</div>`,
    );
  if (areas)
    chips.push(
      `<div class="chips" role="group" aria-label="Neighborhood"><button type="button" class="pill" data-f-area="" aria-pressed="true">Everywhere</button>${AREAS.filter((a) => byArea[a.slug])
        .map((a) => `<button type="button" class="pill" data-f-area="${a.slug}" aria-pressed="false">${esc(a.label)} <small>${byArea[a.slug]}</small></button>`)
        .join('')}</div>`,
    );
  return `<div class="refine wrap" data-refine>
    <label class="refine-q">${svg('search')}<input type="search" placeholder="Filter these ${items.length}…" data-f-q aria-label="Filter this list"></label>
    ${items.some((b) => b.hours) ? '<div class="chips"><button type="button" class="pill pill-open" data-f-open aria-pressed="false">🟢 Open now</button><button type="button" class="pill" data-f-online aria-pressed="false">Order, book or shop online</button></div>' : ''}
    ${chips.join('')}
    <p class="refine-count" data-f-count aria-live="polite">${items.length} places</p>
  </div>`;
};

// What the page actually offers, in one sentence. A listing's type is its own
// words and can end in a period ("since 1952."), so it is trimmed first.
const bizDescription = (b) => {
  const type = String(b.type || '').trim().replace(/[.,;:\s]+$/, '');
  const has = [b.hours && !b.tempClosed ? 'hours' : '', b.phone ? 'phone' : '', 'directions'].filter(Boolean);
  const offers = has.length > 1 ? `${has.slice(0, -1).join(', ')} and ${has[has.length - 1]}` : has[0];
  const where = `${b.name}${b.address ? ` at ${b.address}` : ''} in Columbus, Indiana.`;
  const tail = `${offers[0].toUpperCase() + offers.slice(1)} on Heart of Columbus.`;
  // A short label reads as an apposition; a sentence stands on its own.
  if (type && type.length <= 40 && !/[.!?]/.test(type)) return `${b.name}, ${type.toLowerCase()}${b.address ? `, at ${b.address}` : ''} in Columbus, Indiana. ${tail}`;
  return `${where}${type ? ` ${type}.` : ''} ${tail}`;
};

function categoryPage(cat, sub, { assets }) {
  const ageRestricted = cat.slug === 'smoke';
  // Founding Members lead their category, labeled; everyone else keeps directory order.
  // A business whose own site shows it also serves this section is listed here too (own-facts.mjs).
  // Boosted listings (paid, labeled) sort to the top, then Founding Members.
  const items = boostFirst(membersFirst(directory.filter((b) => inSection(b, cat.slug, sub ? sub.slug : '')).map((b) => asListedIn(b, cat.slug))));
  const multi = cat.subs.length > 1;
  const title = sub && multi ? sub.label : cat.label;
  const others = CATEGORIES.filter((c) => c.slug !== cat.slug);
  // A type with a painted hero (src/editorial-art.mjs) gets it on its own page
  // only: copy on a cream panel, the scene beside it, no pattern behind.
  // Otherwise the category's section painting, on the category page and on
  // any of its type pages without a painting of their own.
  const hero = (sub && multi ? editorialHero(sub.slug) : null) || sectionHero(cat.slug);
  const mapHref = `/explore/?cat=${cat.slug}${sub && multi ? `&sub=${sub.slug}` : ''}&view=map`;
  const views = Boolean(sub && multi && VIEW_TYPES.has(sub.slug));
  const body = `
${header(cat.slug)}
<main id="main">
${breadcrumbs([['/', 'Home'], ['/explore/', 'Explore'], ...(sub && multi ? [[`/c/${cat.slug}/`, cat.label], ['', sub.label]] : [['', cat.label]])])}
<section class="band${hero ? ' band-ed' : ''}" style="--c:${cat.color};--t:${cat.tint}">
  ${hero ? `<div class="wrap"><div class="ed-hero${hero.dark ? ' ed-hero-dark' : ''}">
    <div class="ed-hero-copy">
      <p class="kicker">${esc(cat.label)}</p>
      <h1>${esc(title)} <span class="band-n">${items.length}</span></h1>
      <p class="band-sub">${esc(cat.blurb)} Independent and in Columbus.</p>
      <a class="btn btn-ghost" href="${mapHref}"${views ? ' data-v-go="map"' : ''}>${svg('map')} See them on the map</a>
      ${cat.slug === 'events' ? `<a class="btn" href="/plan/">🗓️ Plan a wedding, corporate event or party</a> <a class="btn btn-ghost" href="/djs/">🎧 Columbus DJs</a>` : ''}
    </div>
    <figure class="ed-hero-art">
      <img width="${hero.width}" height="${hero.height}" decoding="async" fetchpriority="high" sizes="(max-width: 860px) calc(100vw - 32px), 700px"${hero.small ? ` srcset="/art/${hero.small} 768w, /art/${hero.file} ${hero.width}w"` : ''} src="/art/${hero.file}" style="object-position:${hero.pos}" alt="">
      <figcaption class="ed-tag">${EDITORIAL_CAPTION}</figcaption>
    </figure>
  </div></div>` : `<div class="wrap band-row">
    <span class="band-ic band-stk">${catSticker(cat.slug, { size: 120, lazy: false })}</span>
    <div>
      <p class="kicker">${sub && multi ? esc(cat.label) : 'Category'}</p>
      <h1>${esc(title)} <span class="band-n">${items.length}</span></h1>
      <p class="band-sub">${esc(cat.blurb)} Independent and in Columbus.</p>
    </div>
    <a class="btn btn-ghost" href="${mapHref}"${views ? ' data-v-go="map"' : ''}>${svg('map')} See them on the map</a>
    ${cat.slug === 'events' ? `<a class="btn" href="/djs/">🎧 Columbus DJs</a>` : ''}
  </div>`}
  ${multi ? `<div class="wrap subnav">${[`<a href="/c/${cat.slug}/" class="${!sub ? 'on' : ''}">All ${esc(cat.label.toLowerCase())}</a>`, ...cat.subs.map((s) => `<a href="/c/${cat.slug}/${s.slug}/" class="${sub && sub.slug === s.slug ? 'on' : ''}">${s.emoji} ${esc(s.label)} <small>${directory.filter((b) => inSection(b, cat.slug, s.slug)).length}</small></a>`)].join('')}</div>` : ''}
</section>
${cat.slug === 'home-services' && !sub ? '<div class="wrap"><a class="btn btn-ghost" href="/apps/contractors/">Open the Columbus Contractors app</a></div>' : ''}
${spotlightSection({ title: `In the spotlight: ${title.toLowerCase()}`, only: (b) => b.cat === cat.slug && (!sub || b.sub === sub.slug) })}
${refine(items, { subs: multi && !sub ? cat.subs : null })}
${views ? viewBar(title) : ''}
${views ? '<div class="wrap views" data-v-root data-view="cards">' : ''}
<section class="${views ? '' : 'wrap '}list${hero ? ' list-ed' : ''}"${views ? ' data-v-list' : ''}>${listGrid(items)}
  <p class="empty" data-f-empty hidden><img src="/art/empty-search.webp" alt="" width="160" height="160">Nothing matches. Try another neighborhood or clear the filter.</p>
</section>
${views ? `${viewPanes(title)}
</div>
<button type="button" class="vfloat" data-v-float hidden>${svg('map', 'ic-sm')}<span>Map</span></button>
${viewData(items)}` : ''}
<section class="wrap more-cats">
  <h2>Keep exploring</h2>
  <div class="mini-cats">${others.map((c) => `<a href="/c/${c.slug}/" style="--c:${c.color};--t:${c.tint}">${artIcon(c.slug, c.emoji, 'mc-ic')}${esc(c.label)}</a>`).join('')}</div>
</section>
</main>
${footer()}`;
  return page({ title: `${title} in Columbus, Indiana | Heart of Columbus`, description: `${cat.blurb} ${items.length} independent ${title.toLowerCase()} in Columbus, Indiana, with phone numbers, maps and hours where listed.`, body: ageRestricted ? smokeAgeGate(body) : body, ld: [itemListLd(`${title} in Columbus, Indiana`, items.map((b) => [b.name, `/b/${b.slug}/`]))], scripts: ['site.js', 'list.js', ...(views ? ['views.js'] : []), ...(ageRestricted ? ['smoke-age-gate.js'] : [])], styles, assets });
}

function areaPage(area, { assets }) {
  const items = boostFirst(directory.filter((b) => b.area === area.slug));
  const p = PHOTOS[area.photo];
  const cats = countBy(items, 'cat');
  const body = `
${header('areas')}
<main id="main">
<section class="area-hero">
  <img src="${p.src}" alt="" style="object-position:${p.pos}">
  <span class="area-shade"></span>
  <div class="wrap area-hero-txt">
    ${breadcrumbs([['/', 'Home'], ['/#neighborhoods', 'Neighborhoods'], ['', area.label]])}
    <img class="area-hero-badge" src="/art/area-${area.slug}.webp" alt="" onerror="this.remove()">
    <p class="kicker kicker-light">Neighborhood</p>
    <h1>${esc(area.label)}</h1>
    <p>${esc(area.blurb)} ${items.length} independent places.</p>
    <small class="credit">Pictured: ${esc(p.title)}. Photo: ${esc(p.credit)}, ${esc(p.license)}</small>
  </div>
</section>
${spotlightSection({ title: `In the spotlight in ${area.label}`, only: (b) => b.area === area.slug })}
${area.slug === 'downtown' ? rail('Social District: drinks to go', '/visit/#social-district', items.filter((b) => b.dora), { kicker: 'Downtown evenings, 21 and up', id: 'social-district' }) : ''}
<div class="wrap jump">${CATEGORIES.filter((c) => cats[c.slug])
    .map((c) => `<a href="#cat-${c.slug}" style="--c:${c.color};--t:${c.tint}">${c.emoji} ${esc(c.label)} <small>${cats[c.slug]}</small></a>`)
    .join('')}</div>
${CATEGORIES.filter((c) => cats[c.slug])
    .map((c) => rail(c.label, `/c/${c.slug}/`, items.filter((b) => b.cat === c.slug), { id: `cat-${c.slug}` }))
    .join('')}
<section class="wrap more-cats"><h2>Other neighborhoods</h2>
  <div class="mini-cats">${AREAS.filter((a) => a.slug !== area.slug).map((a) => `<a href="/n/${a.slug}/">${svg('pin', 'ic-sm')} ${esc(a.label)}</a>`).join('')}</div>
</section>
</main>
${footer()}`;
  return page({ title: `${area.label}, Columbus, Indiana | Heart of Columbus`, description: `${area.blurb} ${items.length} independent businesses in ${area.label}, Columbus, Indiana.`, body, ld: [itemListLd(`Businesses in ${area.label}, Columbus, Indiana`, items.map((b) => [b.name, `/b/${b.slug}/`]))], scripts: ['site.js', 'hub.js'], styles, assets });
}

// Stories tagged with this business, newest first (content/stories/).
export const inTheNews = (b, items = storiesTagged(b.slug).slice(0, 6)) => {
  return items.length ? `<section class="wrap np-in-news" id="in-the-news"><p class="kicker">In the news</p><h2>Stories about ${t(b.name)}</h2>${storyList(items, { size: 'line' })}</section>` : '';
};

// Other event vendors for a business listed in Events & Weddings, mixed so a
// planner sees different kinds of help first: its family business, then shops
// whose own pages say they do events (flowers, cookies), then listings added by
// hand, then the rest of the section in name order. No one pays for a place.
const planTheDay = (b) => {
  const rank = (x) => (b.kin.some((k) => k.slug === x.slug) ? 0 : x.cat !== 'events' ? 1 : x.added ? 2 : 3);
  return directory
    .filter((x) => x.slug !== b.slug && inSection(x, 'events'))
    .map((x, i) => [rank(x), i, x])
    .sort((p, q) => p[0] - q[0] || p[1] - q[1])
    .slice(0, 14)
    .map(([, , x]) => asListedIn(x, 'events'));
};

// The ladder every owner sees on their page: where it is now, and what the
// next step adds. Plain facts about what we do, no pressure copy.
const ladder = (tier) => `<ol class="tiers">
  <li${tier === 'listed' ? ' class="on"' : ''}><b>Outline</b><span>The public facts, plainly drawn</span></li>
  <li${tier === 'claimed' ? ' class="on"' : ''}><b>✓ Claimed</b><span>Your photos and your words, the right hours and links, deals</span></li>
  <li${tier === 'member' ? ' class="on"' : ''}><b>★ Founding Member</b><span>Your colors and logo, a website we keep up to date, first in your category</span></li>
</ol>`;

// The building's history under the tags: its historic name and year from the
// National Register nomination, and the business that was at this address
// before (src/data/building-history.mjs). Every line links its source.
function buildingNote(b) {
  if (!b.building && !b.before) return '';
  const src = ([label, url], text) => `<a href="${esc(url)}" target="_blank" rel="noopener" title="${esc(label)}">${text}</a>`;
  const g = b.building;
  const built = g ? (/^about /.test(g.built) ? g.built : 'in ' + g.built) : '';
  const hist = g ? `In ${esc(g.in)}, built ${esc(built)}.${g.note ? ' ' + esc(g.note) : ''} From the ${src(g.source, 'National Register nomination')} for the Columbus Historic District, 1982.` : '';
  const before = b.before ? `${hist ? ' ' : ''}Before ${t(b.name)}, ${esc(b.before.was)} was at this address (${src(b.before.source, 'its listing')}). ${esc(b.before.said)}` : '';
  return `<p class="direct-note bldg-note" id="building">🏛 <span>${hist}${before} <a href="/tips/">Know more about this building? Tell us</a></span></p>`;
}

function bizPage(b, { assets }) {
  const cisco = b.slug === 'ciscos-barber-shop';
  const ageRestricted = b.cat === 'smoke';
  const cat = catBySlug[b.cat];
  const sub = subBySlug[b.sub];
  const reviews = reviewSnapshot(b);
  const area = areaBySlug[b.area];
  const media = mediaFor(b.slug);
  const tier = tierOf(b.slug);
  const pal = tier === 'member' ? paletteFor(b.slug, cat.color) : null;
  const fnum = tier === 'member' ? founderNumber(b.slug, (s) => directory.some((x) => x.slug === s)) : 0;
  // Business photos and logos use their approved media records. The painted
  // profile sticker is editorial artwork.
  const bm = businessMedia(b.slug);
  const logo = media?.logo ? `<img class="biz-logo-mark" src="${mediaSrc(b.slug, media.logo)}" width="${media.logo.width}" height="${media.logo.height}" alt="${esc(media.logo.alt)}" decoding="async">` : '';
  const profile = businessIllustration(b.slug, { profile: true });
  const near = b.ll
    ? directory.filter((x) => x.slug !== b.slug && x.ll).map((x) => [km(b.ll, x.ll), x]).sort((a, c) => a[0] - c[0]).slice(0, 12).map((x) => x[1])
    : [];
  const same = directory.filter((x) => x.slug !== b.slug && x.sub === b.sub);
  const q = encodeURIComponent(`${b.name}, ${b.address ? b.address + ', ' : ''}Columbus, IN`);
  const body = `
${header(cat.slug)}
<main id="main" class="tier-${tier}${cisco ? ' cisco-listing' : ''}"${pal ? ` style="--b:${pal.brand};--b-on:${pal.on};--b-deep:${pal.deep};--b-paper:${pal.paper};--b-acc:${pal.accent}${pal.font ? `;--b-font:'${pal.font}'` : ''}"` : ''}>
${breadcrumbs([['/', 'Home'], [`/c/${cat.slug}/`, cat.label], ...(cat.subs.length > 1 ? [[`/c/${cat.slug}/${sub.slug}/`, sub.label]] : []), ['', b.name]])}
<div class="wrap biz-return" hidden><a href="/explore/" data-back-to-results>Back to results</a></div>
<section class="wrap biz">
  <div class="biz-main">
    <div class="biz-head${cisco ? ' cisco-room' : ''}"${cisco ? ' data-cisco-room' : ''}>
      ${cisco ? ciscoRoomBackdrop() + '<div class="cisco-copy">' : ''}
      <div class="biz-id${profile ? ' has-profile' : ''}">
        ${profile ? `<div class="biz-profile" aria-hidden="true">${profile}</div>` : ''}
        <div class="biz-name">
          <p class="kicker"><a href="/c/${cat.slug}/${cat.subs.length > 1 ? sub.slug + '/' : ''}">${esc(sub.label)}</a>${area ? ` · <a href="/n/${area.slug}/">${esc(area.label)}</a>` : ''}</p>
          ${tier === 'member' ? `<p class="brand-line"><a class="brand-ribbon" href="/founders-club/">★ Founding Member #${fnum}</a></p>` : ''}
          ${cisco ? '<h1>Cisco’s <span>Barber Shop</span></h1>' : `<h1>${t(b.name)}</h1>`}
          ${cisco ? '<p class="biz-type">Haircuts, beard trims and hot towel shaves. Walk in or call to book.</p>' : `<p class="biz-type">${t(b.type)}</p>`}
          ${logo}
        </div>
      </div>
      <div class="bz-tags">${b.member ? '<a class="tag tag-member" href="#member-note">★ Founding Member</a>' : ''}${tier === 'claimed' ? '<span class="tag tag-claimed">✓ Claimed by the owner</span>' : ''}${tier === 'listed' ? '<a class="tag tag-outline" href="#claim-card">Outline listing</a>' : ''}${SPOTLIGHT_SLUGS.has(b.slug) ? (spotFor(b.slug)?.picks.length ? '<a class="tag tag-spot" href="#owners-picks">★ Spotlight</a>' : '<span class="tag tag-spot">★ Spotlight</span>') : ''}${b.demo ? '<span class="tag tag-hot">Order direct (demo)</span>' : ''}${b.heritage ? '<span class="tag">Columbus original</span>' : ''}${b.dora ? '<span class="tag tag-dora">Social District: drinks to go</span>' : ''}${b.building ? `<a class="tag tag-history" href="#building">🏛 ${esc(b.building.name)}, ${esc(b.building.built)}</a>` : ''}${b.before ? `<a class="tag tag-history" href="#building">Before: ${esc(b.before.was)}</a>` : ''}${b.also.map((a) => `<a class="tag tag-go" href="#also-${a.cat}">${catBySlug[a.cat].emoji} ${esc(a.title)}</a>`).join('')}<span class="tag tag-plain">Independent</span></div>
      ${b.hours ? `<p class="open-badge biz-open" data-open-now='${JSON.stringify(b.hours)}' hidden></p>` : ''}
      <div class="biz-actions" role="group" aria-label="Business actions">
        ${b.order.map((o, i) => `<a class="btn${i ? ' btn-ghost' : ''}" href="${esc(tagFor(b, o.url, 'order'))}"${hocAttr(b.slug, 'order')} target="_blank" rel="noopener">${svg('store')} Order online${b.order.length > 1 ? ` (${esc(o.label)})` : ''}</a>`).join('')}
        ${b.book.map((o, i) => `<a class="btn${b.order.length || i ? ' btn-ghost' : ''}" href="${esc(tagFor(b, o.url, 'book'))}"${hocAttr(b.slug, 'book')} target="_blank" rel="noopener">${svg('store')} Book online${b.book.length > 1 ? ` (${esc(o.label)})` : ''}</a>`).join('')}
        ${b.feed ? `<a class="btn${b.order.length || b.book.length ? ' btn-ghost' : ''}" href="#shop">${svg('store')} Shop online</a>` : ''}
        ${b.store ? `<a class="btn${b.order.length || b.book.length ? ' btn-ghost' : ''}" href="${esc(tagFor(b, b.store, 'shop'))}"${hocAttr(b.slug, 'shop')} target="_blank" rel="noopener">${svg('store')} Shop their online store</a>` : ''}
        ${b.demo ? `<a class="btn btn-ghost" href="${b.demo}">${svg('store')} ${b.cat === 'beauty' ? 'Book' : 'Order'} (demo)</a>` : ''}
        ${b.phone ? `<a class="btn ${b.demo || b.order.length || b.book.length || b.feed || b.store ? 'btn-ghost' : ''}" href="${tel(b.phone)}">${svg('phone')} Call ${esc(b.phone)}</a>` : ''}
        ${cisco ? `<a class="btn cisco-preview-link" href="${CISCO_PREVIEW}">${svg('arrow')} View shop preview</a>` : ''}
        ${b.slug === 'mi-tierra' ? `<a class="btn btn-ghost" href="/preview/mi-tierra/">${svg('arrow')} View website draft</a>` : ''}
        ${b.added && !b.address ? '' : `<a class="btn btn-ghost" href="${mapsLink(b)}" target="_blank" rel="noopener">${svg('pin')} Directions</a>`}
        ${b.website && !websiteAction(b) && !b.socials.some((profile) => profile.url === socialProfile(b.website)?.url) ? `<a class="btn btn-ghost" href="${esc(b.website)}"${hocAttr(b.slug, 'website')} target="_blank" rel="noopener">${svg('globe')} Website</a>` : ''}
        ${b.gift ? `<a class="btn btn-ghost" href="${esc(tagFor(b, b.gift.url, 'gift'))}"${hocAttr(b.slug, 'gift')} target="_blank" rel="noopener">${svg('heart')} Gift cards</a>` : ''}
      </div>
      <div class="biz-actions biz-extra-actions" role="group" aria-label="More ways to connect">
        ${b.links.filter((l) => !b.socials.some((profile) => profile.url === socialProfile(l.url)?.url)).map((l) => `<a class="btn btn-ghost" href="${esc(l.url)}" target="_blank" rel="noopener">${svg('globe')} ${esc(l.label)} ↗</a>`).join('')}
        ${b.socials.map(({ label, url }) => `<a class="btn btn-ghost" href="${esc(url)}" target="_blank" rel="noopener">${label}</a>`).join('')}
        <button type="button" class="btn btn-ghost" data-save="${b.slug}" aria-pressed="false">${svg('heart')} <span data-save-label>Save</span></button>
        <button type="button" class="btn btn-ghost" data-share="${esc(b.name)}">${svg('share')} Share</button>
      </div>
      ${reviews ? `<div class="biz-reviews">${reviews}<a href="/reviews/#${b.slug}">Review links</a></div>` : ''}
      ${b.dora ? `<p class="direct-note dora-note">🥤 <span>On the city’s list of Downtown Columbus Social District businesses (checked October 2026). If you are 21 or older you can leave with a drink in a Social District cup, 10 AM to midnight. <a href="/visit/#social-district">The rules</a></span></p>` : ''}
      ${buildingNote(b)}
      ${b.added?.soon ? `<p class="direct-note">🚧 <span>Coming soon. Not open yet; we will add hours and an address when it opens.</span></p>` : ''}
      ${b.added?.tie ? `<p class="direct-note member-note">★ <span>${esc(b.added.tie)}</span></p>` : ''}
      ${FAMILY.some((f) => f.slug === b.slug) ? `<p class="direct-note kin-note">🤝 <span>Also from the same family: ${familyBeside(b.slug).map((f) => `<a href="${esc(f.slug ? `/b/${f.slug}/` : familyHref(f))}">${esc(f.name)}</a>${f.adult ? ' (21+)' : ''}`).join(', ')}.</span></p>` : ''}
      ${b.kin.map((k) => { const o = directory.find((x) => x.slug === k.slug); return o ? `<p class="direct-note kin-note">🤝 <span>${esc(k.label)}: <a href="/b/${o.slug}/">${t(o.name)}</a>, ${esc(k.about || o.type.charAt(0).toLowerCase() + o.type.slice(1))}.</span></p>` : ''; }).join('')}
      ${boostNote(b)}
      ${b.member ? `<p class="direct-note member-note" id="member-note">★ <span>${esc(b.name)} is a Founding Member. It pays Heart of Columbus $${PRICE} a month for a website we keep up to date and a featured spot in its category, and has no say in what we write. <a href="/founders-club/">About the Founders Club</a></span></p>` : ''}
      ${b.order.length || b.book.length ? `<p class="direct-note">${svg('store', 'ic-sm')} ${b.order.length ? 'Ordering' : 'Booking'} opens ${esc(b.name)}’s own ${esc((b.order[0] || b.book[0]).label)} page, the one they chose and pay for themselves. Heart of Columbus takes no cut.</p>` : ''}
      ${cisco ? '</div><small class="cisco-scene-note">Barbershop illustration</small>' + ciscoRoomControl : ''}
    </div>
    ${bm.state === 'photo' ? `<figure class="biz-figure" data-media="photo">
      <img class="biz-photo" src="${bm.src}" width="${bm.width}" height="${bm.height}" alt="${esc(bm.alt)}" loading="lazy" decoding="async" onerror="${MEDIA_FAIL}">
      <figcaption class="fine biz-credit">${esc(bm.credit)}, shown with permission.</figcaption>
      ${stickerAt(b, media, 'cover')}
    </figure>` : ''}
  </div>
  <aside class="biz-side">
    <div class="side-card${cisco ? ' cisco-visit' : ''}">
      <div class="side-body biz-visit-details">
        <h2>${b.address ? 'Visit and contact' : 'Location and contact'}</h2>
        ${b.address ? `<p class="side-addr">${svg('pin', 'ic-sm')} ${t(b.address)}${b.own?.where ? `<br><span>${esc(b.own.where)}</span>` : ''}<br><span>Columbus, Indiana</span></p>` : '<p class="side-addr">Columbus, Indiana. Address not listed publicly.</p>'}
        <p class="fine pin-note" data-pin="${placeFromBusiness(b).location.geo}">${esc(PIN_NOTE[placeFromBusiness(b).location.geo])}</p>
        ${b.phone ? `<p>${svg('phone', 'ic-sm')} <a href="${tel(b.phone)}">${esc(b.phone)}</a></p>` : '<p class="muted">No public phone number in the listings we used. Try the map link for current contact details.</p>'}
        ${b.tempClosed ? '<p class="open-badge is-closed">Temporarily closed, per their Google listing</p>' : ''}
        ${b.hours ? `${hoursTable(b.hours)}<p class="fine"><span>${b.hoursFrom === 'own' ? `Hours and address from <a href="${esc(b.own.source)}" target="_blank" rel="noopener">their own website</a>, ${monthYear(b.own.checked)}` : 'Hours from their Google listing, October 2026'}. Holidays can differ; call ahead.</span></p>` : ''}
        ${attrBlock(b)}
        ${b.address ? `<details class="biz-map" data-biz-map>
          <summary>${svg('pin', 'ic-sm')} Show map</summary>
          <template><iframe title="Map of ${esc(b.name)}" src="https://www.google.com/maps?q=${q}&amp;output=embed" referrerpolicy="no-referrer-when-downgrade"></iframe></template>
          <a href="${mapsLink(b)}" target="_blank" rel="noopener">Open in Google Maps</a>
        </details>` : ''}
      </div>
    </div>
    ${tier === 'listed' ? `<div class="side-card claim" id="claim-card">
      <p class="kicker">This page is an outline</p>
      <p>Everything here comes from public listings. Is this your business? Claim it free and fill it in: your photos, your own words and deals, the right hours and links, pickup orders with no app fees.</p>
      ${ladder(tier)}
      <a class="btn btn-sm" href="/owners/?b=${b.slug}#claim">Claim this page free ${svg('arrow', 'ic-sm')}</a>
    </div>` : tier === 'claimed' ? `<div class="side-card claim" id="claim-card">
      <p class="kicker">✓ Claimed by the owner</p>
      <p>The owner has confirmed this page. Owners can send new photos, words, hours and deals any time.</p>
      ${ladder(tier)}
      <a class="btn btn-sm" href="/owners/?b=${b.slug}#claim">Update this page ${svg('arrow', 'ic-sm')}</a>
      <a class="fine" href="/founders-club/">What Founding Members get</a>
    </div>` : `${stickerAt(b, media, 'member', true)}<div class="side-card claim brand-card" id="claim-card">
      <p class="kicker">★ Founding Member #${fnum}</p>
      <p>${t(b.name)} was one of the first businesses to back Heart of Columbus.${media?.logo ? '' : ' Its logo goes here as soon as the owner sends it.'}</p>
      ${ladder(tier)}
      <a class="btn btn-sm" href="/owners/?b=${b.slug}#claim">Owner? Update this page ${svg('arrow', 'ic-sm')}</a>
    </div>`}
    ${boostedSide(b)}
    <p class="fine">Details come from public listings (Chamber directory, Visit Columbus, Google Maps)${b.own ? ' and their own website' : ''} and may change. Call ahead. ${b.added?.tie ? esc(b.added.tie) : b.member ? `${esc(b.name)} is a paying Founding Member of Heart of Columbus.` : 'Heart of Columbus is not affiliated with this business.'}</p>
  </aside>
  ${stickerAt(b, media, 'card')}
</section>
${inTheNews(b)}
${bm.state === 'photo' ? '' : `<section class="wrap biz-photo-ask" aria-label="Photos"><p class="fine">No photos of ${t(b.name)} yet. Own it? <a href="/owners/?b=${b.slug}&amp;want=photos#claim">Send us photos</a> and we will show them here with your credit. We never copy them from your website.</p></section>`}
${media && (media.gallery || []).length ? `
<section class="wrap biz-gallery" aria-label="Photos from ${t(b.name)}">
  ${media.logo ? `<img class="biz-logo" src="${mediaSrc(b.slug, media.logo)}" width="${media.logo.width}" height="${media.logo.height}" alt="${esc(media.logo.alt)}" loading="lazy" decoding="async">` : ''}
  ${(media.gallery || []).map((f) => `<figure><img src="${mediaSrc(b.slug, f)}" width="${f.width}" height="${f.height}" alt="${esc(f.alt)}" loading="lazy" decoding="async"></figure>`).join('')}
  <p class="fine">${esc(media.credit)}, shown with permission.</p>
</section>` : ''}
${ownersPicks(b)}
${ownerWords(b)}
${b.also.map((a) => `<section class="wrap also-wrap" id="also-${a.cat}"><div class="also-sec" style="--c:${catBySlug[a.cat].color};--t:${catBySlug[a.cat].tint}">
  <p class="kicker">${catBySlug[a.cat].emoji} Also in <a href="/c/${a.cat}/">${esc(catBySlug[a.cat].label)}</a></p>
  <h2>${esc(a.title)}</h2>
  <ul class="also-list">${a.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
  <p><a class="btn" href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.cta)} on their site ↗</a></p>
  <p class="fine">From ${t(b.name)}’s own page, checked ${longDate(b.own?.checked || '')}. Quotes, dates and payment are handled by ${t(b.name)}, not Heart of Columbus.</p>
</div></section>`).join('')}
${b.feed || (b.snap && b.snap.kind === 'shop') ? `<section class="wrap shop-sec" id="shop">${stickerAt(b, media, 'shop')}<p class="kicker">${b.feed ? 'Live from their store' : 'From their website'}</p><h2>Shop ${t(b.name)} online</h2>
  <p class="sub">${!b.feed ? `Their products and prices as their own website lists them, saved ${longDate(b.snap.checked)}. Add what you want to your list here, then buy each one on their site; prices and stock there are the final word.`
    : b.platform === 'kawaiikatz'
    ? 'Ada’s Picks first, then a mix from the independent shops Kawaii Katz carries, changing every day. Add to your cart here, then go to your Kawaii Katz cart: it sorts your items by the shop that sells each one, and each shop checks you out on its own site. Kawaii Katz earns a commission from those shops.'
    : b.platform === 'squarespace-commerce'
    ? 'Their real products and prices, read from their own online store. Add what you want to your list here, then buy each one on their site: their store has no way to take a whole cart from another site.'
    : 'Their real products and prices, read from their own online store. Add to your cart here, then check out on their site with everything already in the cart. Choose pickup there if they offer it.'}</p>
  ${tieNote(b)}
  <div ${shopAttrs(b)}><p class="muted">Loading their store…</p></div></section>` : ''}
${b.snap && b.snap.kind === 'menu' ? `<section class="wrap shop-sec" id="menu"><p class="kicker">From their website</p><h2>${t(b.name)}’s menu</h2>
  <p class="sub">Dishes and prices as their own website lists them, saved ${longDate(b.snap.checked)}. Prices can change; their menu is the final word.</p>
  <div data-menu="${b.slug}" data-order="${esc((b.order[0] && b.order[0].url) || b.website || '')}" data-order-label="${esc(b.order[0] ? 'Order on their site' : 'Their website')}"><p class="muted">Loading their menu…</p></div></section>` : ''}
${inSection(b, 'events') ? rail('Plan the rest of the day', '/plan/', planTheDay(b), { kicker: `${catBySlug.events.emoji} Events & Weddings`, id: 'plan-the-day' }) : ''}
${b.cat === 'events' ? '' : rail(`More ${sub.label.toLowerCase()}`, `/c/${cat.slug}/${cat.subs.length > 1 ? sub.slug + '/' : ''}`, cisco ? same : same.slice(0, 14), cisco ? { id: 'more-barbershops' } : {})}
${rail('Close by', area ? `/n/${area.slug}/` : '', near)}
</main>
${footer()}`;
  return page({ title: `${b.name} | ${sub.label} in Columbus, Indiana`, description: bizDescription(b), body: ageRestricted ? smokeAgeGate(body) : body, scripts: ['site.js', 'hub.js', 'cart.js', ...(ageRestricted ? ['smoke-age-gate.js'] : [])], styles: cisco ? [...styles, 'cisco-listing.css'] : styles, assets, ld: [businessLd(b)], head: cisco ? ciscoRoomHead : '' });
}

// Saved page extras: share a list, pick a day, print it. Landmarks and events
// can be saved too (as l:slug and e:slug), so the page carries their basics.
const tripBar = () => `
  <div class="trip-bar" data-trip>
    <div class="trip-shared" data-trip-shared hidden><p data-trip-shared-msg></p><button type="button" class="btn btn-sm" data-trip-adopt>${svg('heart', 'ic-sm')} Add these to my saved places</button></div>
    <div class="trip-controls">
      <label>When are you going?<select data-trip-day aria-label="Day"></select></label>
      <label>Time<select data-trip-time aria-label="Time of day"><option value="any">Any time</option><option value="morning">Morning</option><option value="afternoon">Afternoon</option><option value="evening">Evening</option></select></label>
      <button type="button" class="btn btn-sm btn-ghost" data-trip-walk>${svg('map', 'ic-sm')} Map my list</button>
      <button type="button" class="btn btn-sm btn-ghost" data-trip-share>${svg('share', 'ic-sm')} <span>Share this list</span></button>
      <button type="button" class="btn btn-sm btn-ghost" data-trip-print>Print</button>
    </div>
    <div class="trip-print" aria-hidden="true"><div data-trip-qr></div><p>Open this list on a phone:<br><span data-trip-url></span></p></div>
  </div>`;
// Landmarks and events for the map layers and the saved page. Landmark pins
// reuse the site's float art; anything without its own drawing gets the arch.
const PIN_ART = { firstchristian: 'spire', northchristian: 'spire', courthouse: 'courthouse', firestation: 'firestation', bridge: 'bridge' };
const mapData = () => ({
  landmarks: LANDMARKS.map((l) => ({ s: l.slug, n: l.name, d: `${l.architect}, ${l.year}`, a: l.address, l: l.ll, art: PIN_ART[l.slug] || 'arch', street: l.street ? 1 : 0 })),
  events: EVENTS.map((e) => ({ s: e.slug, n: e.name, d: dateRange(e), a: e.venue, u: e.url, start: e.start, end: e.end, l: e.ll })),
});

const NOW_CATS = ['restaurants', 'coffee-sweets', 'bars', 'shopping', 'smoke', 'things-to-do'];
const LAYERS = [['b', 'Businesses'], ['l', 'Landmarks'], ['e', 'This weekend'], ['z', 'Social District']];

function explorePage({ assets }, { saved = false } = {}) {
  const body = `
${header(saved ? 'saved' : 'explore')}
<main id="main" class="explore" data-explore${saved ? ' data-saved-only' : ''}>
  ${saved ? '' : `<figure class="wrap ex-art" data-ex-art><div class="ex-art-in">
    <img width="${EXPLORE_ART.width}" height="${EXPLORE_ART.height}" decoding="async" sizes="(max-width: 1200px) calc(100vw - 32px), 1168px" srcset="/art/${EXPLORE_ART.small} 768w, /art/${EXPLORE_ART.file} ${EXPLORE_ART.width}w" src="/art/${EXPLORE_ART.file}" style="object-position:${EXPLORE_ART.pos}" alt="">
    <figcaption class="ed-tag">${EDITORIAL_CAPTION}</figcaption>
  </div></figure>`}
  <div class="ex-top wrap">
    <div>
      <p class="kicker">${saved ? 'Your list' : 'Explore'}</p>
      <h1>${saved ? 'Saved places' : 'Independent businesses in Columbus'}</h1>
    </div>
    ${saved ? tripBar() : ''}
    <div class="ex-views" role="group" aria-label="View">
      <button type="button" class="pill" data-view="list" aria-pressed="true">${svg('list', 'ic-sm')} List</button>
      <button type="button" class="pill" data-view="map" aria-pressed="false">${svg('map', 'ic-sm')} Map</button>
      ${saved ? '' : `<a class="pill pill-now" href="/explore/?view=map&amp;now=1" data-now-link>${svg('pin', 'ic-sm')} Near me now</a>`}
    </div>
  </div>
  <div class="ex-layout wrap">
    <aside class="ex-side" id="ex-side" data-ex-side>
      <label class="refine-q">${svg('search')}<input type="search" placeholder="Name, type or street" data-ex-q aria-label="Search"></label>
      <h2>Category</h2>
      <div class="ex-cats">
        <button type="button" class="ex-cat" data-ex-cat="" aria-pressed="true"><span>🗺️</span>Everything <small data-n-cat=""></small></button>
        ${CATEGORIES.map((c) => `<button type="button" class="ex-cat" data-ex-cat="${c.slug}" aria-pressed="false" style="--c:${c.color}"><span>${c.emoji}</span>${esc(c.label)} <small data-n-cat="${c.slug}"></small></button>
          ${c.subs.length > 1 ? `<div class="ex-subs" data-subs-of="${c.slug}" hidden>${c.subs.map((s) => `<button type="button" class="ex-sub" data-ex-sub="${s.slug}" aria-pressed="false">${s.emoji} ${esc(s.label)}</button>`).join('')}</div>` : ''}`).join('')}
      </div>
      <h2>Neighborhood</h2>
      <select data-ex-area aria-label="Neighborhood"><option value="">Anywhere in Columbus</option>${AREAS.map((a) => `<option value="${a.slug}">${esc(a.label)}</option>`).join('')}</select>
      <h2>Show</h2>
      <label class="check"><input type="checkbox" data-ex-phone> Has a public phone number</label>
      <label class="check"><input type="checkbox" data-ex-open> Open now</label>
      <label class="check"><input type="checkbox" data-ex-online> Order, book or shop online</label>
      <label class="check"><input type="checkbox" data-ex-demo> Storefront demo</label>
      ${ANY_ATTRS ? `<h2>On the map as <small class="muted">(OpenStreetMap)</small></h2>${ATTR_FILTERS.map(([k, l]) => `<label class="check"><input type="checkbox" data-ex-attr="${k}"> ${l}</label>`).join('')}` : ''}
      <h2>Sort</h2>
      <select data-ex-sort aria-label="Sort"><option value="match">Best match</option><option value="az">A to Z</option><option value="za">Z to A</option><option value="area">By neighborhood</option><option value="near">Nearest to me</option>${saved ? '<option value="walk">Walking order</option>' : ''}</select><p class="fine" data-ex-near-msg hidden></p>
    </aside>
    <section class="ex-main">
      <div class="ex-bar"><p data-ex-count tabindex="-1" aria-live="polite"></p><button type="button" class="pill ex-filters-btn" data-ex-toggle aria-controls="ex-side" aria-expanded="false">Filters</button></div>
      <div class="ex-map" data-ex-map hidden>
        ${saved ? '' : `<div class="now-bar" data-now-bar hidden><p data-now-msg aria-live="polite">Open now, nearest first.</p><div class="chips">${NOW_CATS.map((k) => { const c = CATEGORIES.find((x) => x.slug === k); return `<button type="button" class="pill" data-now-cat="${k}" aria-pressed="false">${c.emoji} ${esc(c.label)}</button>`; }).join('')}</div><a class="fine" href="/explore/?view=map" data-now-exit>Leave near me now</a></div>`}
        <div class="map-layers" role="group" aria-label="Show on the map">${LAYERS.map(([k, l]) => `<label class="check map-layer map-layer-${k}"><input type="checkbox" data-layer="${k}"${k === 'z' ? '' : ' checked'}> ${esc(l)}</label>`).join('')}</div>
        <div id="map"></div><p class="fine">Pins for ${directory.filter((b) => b.ll).length} of ${directory.length} places; the rest had no map pin in public listings. Landmark pins use our own drawings. Social District pins are businesses named in the city’s ordinance; see <a href="/visit/#social-district">the district map</a> for its edges.</p></div>
      ${saved ? '<div class="trip-extras" data-trip-extras hidden></div>' : ''}
      <div class="grid" data-ex-grid></div>
      <button type="button" class="btn btn-ghost more-btn" data-ex-more hidden>Show more</button>
      <div class="empty" data-ex-empty hidden><img src="/art/${saved ? 'empty-saved' : 'empty-search'}.webp" alt="" width="180" height="180">${saved ? '<p>Nothing saved yet. Tap the heart on any place to keep it here.</p><a class="btn" href="/explore/">Start exploring</a>' : '<p data-ex-why>Nothing matches those filters.</p><div class="btns" data-ex-recover></div>'}</div>
    </section>
  </div>
  <div class="compare-tray" data-compare-tray role="group" aria-label="Selected businesses" hidden>
    <div class="compare-tray-copy">
      <strong data-compare-count></strong>
      <ul data-compare-selection></ul>
      <p class="fine" data-compare-limit hidden>Remove a business to add another.</p>
    </div>
    <div class="compare-actions">
      <button type="button" class="btn btn-sm btn-ghost" data-compare-clear>Clear</button>
      <button type="button" class="btn btn-sm" data-compare-open aria-haspopup="dialog" disabled>Compare businesses</button>
    </div>
  </div>
  <p class="sr-only" role="status" data-compare-status></p>
  <dialog class="compare-dialog" data-compare-dialog aria-labelledby="compare-title">
    <div class="compare-heading">
      <h2 id="compare-title">Compare businesses</h2>
      <form method="dialog"><button type="submit" class="btn btn-sm btn-ghost" autofocus>Close</button></form>
    </div>
    <div class="compare-scroll" data-compare-table tabindex="0" role="region" aria-label="Side by side comparison"></div>
  </dialog>
</main>
${footer()}`;
  return page({
    title: saved ? 'Saved places | Heart of Columbus' : 'Explore independent businesses in Columbus, Indiana | Heart of Columbus',
    description: 'Search and map independent businesses in Columbus, Indiana.',
    body,
    scripts: saved ? ['site.js', 'trip.js', 'explore.js'] : ['site.js', 'explore.js'],
    styles,
    assets,
    data: mapData(),
  });
}

function creditsPage({ assets }) {
  const body = `
${header()}
<main id="main" class="wrap prose">
  <h1>Photo credits</h1>
  <p>The landmark photography on Heart of Columbus comes from Wikimedia Commons and the Library of Congress. Each image is public domain or shared under a Creative Commons license, used here with credit. Photos show Columbus landmarks, not the businesses listed.</p>
  <div class="credits">${Object.values(PHOTOS)
    .map((p) => `<figure><img src="${p.src}" alt="${esc(p.title)}" loading="lazy"><figcaption><strong>${esc(p.title)}</strong> (${esc(p.note)})<br>Photo: ${esc(p.credit)}. License: ${esc(p.license)}. <a href="${p.page}" target="_blank" rel="noopener">Source</a></figcaption></figure>`)
    .join('')}</div>
  <h2>Business photos</h2>
  ${Object.keys(MEDIA_ALL).filter((s) => mediaFor(s)).length ? `<p>Photos of a listed business come only from that business, shown with its permission and the credit it asked for.</p><ul>${Object.keys(MEDIA_ALL).filter((s) => mediaFor(s)).map((s) => `<li><a href="/b/${s}/">${t(directory.find((b) => b.slug === s)?.name || s)}</a>: ${esc(mediaFor(s).credit)}. Permission: ${esc(mediaFor(s).permission)}, checked ${esc(mediaFor(s).checked)}.</li>`).join('')}</ul>` : '<p>None yet. Photos of a listed business come only from that business, with its permission. Until an owner sends some, each listing shows our own illustration.</p>'}
  <p>Business details come from the Columbus Area Chamber of Commerce member directory, Visit Columbus Indiana listings and Google Maps, gathered October 2026. Map tiles on the explore page are from OpenStreetMap contributors.</p>
</main>
${footer()}`;
  return page({ title: 'Photo credits | Heart of Columbus', description: 'Credits for the photography on Heart of Columbus.', body, scripts: ['site.js'], styles, assets });
}

// Netlify serves dist/404.html for any path that isn't a page.
function notFoundPage({ assets }) {
  const body = `
${header()}
<main id="main" class="wrap prose">
  <div class="empty"><img src="/art/empty-search.webp" alt="" width="180" height="180">
    <h1>We couldn’t find that page</h1>
    <p>The link may be old, or the place may have closed. Search above, or start from one of these.</p>
    <p class="btns"><a class="btn" href="/explore/">Explore every business</a><a class="btn" href="/">Home</a></p>
  </div>
</main>
${footer()}`;
  return page({ title: 'Page not found | Heart of Columbus', description: 'That page is not on Heart of Columbus.', body, scripts: ['site.js'], styles, assets });
}

// A member's own cut-out art (media.mjs `stickers`), placed as decoration at a
// named spot on its page: 'card' (the corner of its main card), 'cover' (the
// corner of its cover picture), 'shop' (beside its shop heading) and
// 'member' (above its Founding Member card). Its own files, shown with its
// permission like the rest of its media; alt is empty because they add
// nothing a reader needs. `anchor` wraps one in a zero-height box for spots
// whose neighbor clips its overflow.
const stickerAt = (b, media, at, anchor = false) => {
  const html = (media?.stickers || []).filter((s) => s.at === at).map((s) => `<img class="brand-sticker at-${at}" src="${mediaSrc(b.slug, s)}" width="${s.width}" height="${s.height}" alt="" aria-hidden="true" loading="lazy" decoding="async">`).join('');
  return html && anchor ? `<div class="sticker-anchor">${html}</div>` : html;
};

// A business tied to the people who run Heart of Columbus (added.mjs `tie`)
// says so wherever its products are shown, not only at the top of its page.
const tieNote = (b) => (b.added?.tie ? `<p class="direct-note member-note shop-tie">★ <span><strong>Disclosure:</strong> ${esc(b.added.tie)}</span></p>` : '');

// Order tracking: our UTM tag on handoff links, except a link that is the
// business's own listed website, which the page (and its JSON-LD) shows as is.
const bare = (u) => String(u || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
const tagFor = (b, url, campaign) => (b.website && bare(url) === bare(b.website) ? url : tagUrl(url, campaign));

// Pickup details for the cart: the address and hours the page already shows.
const shopAttrs = (b) => `data-shop="${b.slug}" data-name="${esc(b.name)}"${b.snap ? ` data-snap="${b.snap.checked}"` : ''}${b.feed ? ' data-live' : ''}${b.shopLimit ? ` data-limit="${b.shopLimit}"` : ''}${b.address ? ` data-address="${esc(b.address)}"` : ''}${b.hours ? ` data-hours='${JSON.stringify(b.hours)}'` : ''}`;

function orderPage({ assets }) {
  const order = directory.filter((b) => b.order.length);
  const book = directory.filter((b) => b.book.length);
  const shops = directory.filter((b) => b.feed || (b.snap && b.snap.kind === 'shop'));
  const menus = directory.filter((b) => b.snap && b.snap.kind === 'menu');
  const stores = directory.filter((b) => b.store);
  const body = `
${header('order')}
<main id="main">
<section class="order-hero">
  <div class="wrap">
    <p class="kicker kicker-pill">Pickup, appointments and local shopping</p>
    <img src="/img/field-guide-stickers/order-ticket.webp" width="96" height="96" style="object-fit:contain" alt="" loading="lazy" decoding="async">
    <h1>Order straight from Columbus.<br><span class="hl">Skip the middleman.</span></h1>
    <p class="lede">These businesses already run their own online ordering, booking or store. Every button here goes to their own page, so they keep the whole ticket and the customer. No delivery-app markup, no commission to us.</p>
    <p><a class="btn btn-ghost" href="/apps/food/">Open the Columbus Food app</a></p>
    <div class="order-stats"><a href="#order"><b>${order.length}</b> order online</a><a href="#book"><b>${book.length}</b> book online</a><a href="#shop"><b>${shops.length + stores.length}</b> shop online</a></div>
  </div>
</section>
${shops.length ? `<section class="wrap shop-sec" id="shop"><p class="kicker">One cart, many local shops</p><h2>Shop Columbus stores online</h2>
  <p class="sub">Live products from local shops that sell on their own websites. Fill one cart across all of them, then each shop checks you out on its own site. Picking up? Your cart lists every stop and routes them in one map.</p>
  ${shops.map((b) => `<div class="shop-block"><div class="shop-block-h"><h3><a href="/b/${b.slug}/">${t(b.name)}</a></h3><a class="see-all" href="/b/${b.slug}/#shop">Their whole store ${svg('arrow', 'ic-sm')}</a></div>${tieNote(b)}<div ${shopAttrs(b)} data-limit="8"><p class="muted">Loading…</p></div></div>`).join('')}
</section>` : ''}
${menus.length ? `<section class="wrap list" id="menus"><div class="sec-head"><p class="kicker">From their own websites</p><h2>Look at the menu before you go</h2><p class="sub">Menus and prices as each restaurant’s own website lists them, saved by our daily check. Order or call them directly.</p></div>
  <div class="menu-links">${menus.map((b) => `<a class="menu-link" href="/b/${b.slug}/#menu"><strong>${t(b.name)}</strong><span>${b.snap.items} items</span></a>`).join('')}</div></section>` : ''}
${stores.length ? `<section class="wrap list" id="stores"><div class="sec-head"><p class="kicker">Their own web shops</p><h2>More local stores that sell online</h2><p class="sub">These shops sell on their own websites. Tap through to buy from them directly.</p></div>${listGrid(stores)}</section>` : ''}
<section class="wrap list" id="order"><div class="sec-head"><p class="kicker">Food and drink</p><h2>Order pickup direct</h2></div>${listGrid(order)}</section>
<section class="wrap list" id="book"><div class="sec-head"><p class="kicker">Appointments</p><h2>Book online</h2></div>${listGrid(book)}</section>
</main>
${footer()}`;
  return page({ title: 'Order, book and shop direct | Heart of Columbus', description: 'Columbus, Indiana businesses you can order from, book or shop online directly, with no app in the middle.', body, ld: [itemListLd('Order, book and shop direct in Columbus', [...new Map([...order, ...book, ...shops, ...stores].map((b) => [b.slug, b])).values()].map((b) => [b.name, `/b/${b.slug}/`]))], scripts: ['site.js', 'cart.js'], styles, assets, head: '<link rel="manifest" href="/order/manifest.webmanifest">' });
}

// The sticker set: the whole illustration family in one place, with what
// each one is for. Drawings inspired by Columbus, never business logos.
function stickersPage({ assets }) {
  const forCat = Object.fromEntries(Object.entries(CAT_STICKER).map(([c, id]) => [id, catBySlug[c].label]));
  const body = `
${header()}
<main id="main" class="wrap prose">
  ${breadcrumbs([['/', 'Home'], ['', 'The sticker set']])}
  <p class="kicker">Field guide</p>
  <h1>The Heart of Columbus sticker set</h1>
  <p>${STICKERS.length} hand-drawn stickers made for this guide: one for every category, plus the town, its trails and its weekends. They are illustrations. The landmark drawings are inspired by Columbus and are not exact records of any building, and none of them is the logo of a business or of the city.</p>
  <ul class="stk-gallery" role="list">
    ${STICKERS.map((id) => `<li>${sticker(id, { size: 128, alt: id.replace(/-/g, ' ') + ' sticker' })}<code>${id}</code>${forCat[id] ? `<span class="fine">${esc(forCat[id])}</span>` : ''}</li>`).join('')}
  </ul>
  <h2>Landmarks and local counters</h2>
  <ul class="stk-gallery" role="list">
    <li><a href="/img/field-guide-stickers/fire-station.webp" download><img src="/img/field-guide-stickers/fire-station.webp" width="128" height="128" style="object-fit:contain" alt="" loading="lazy" decoding="async"><span>fire station</span></a></li>
    <li><a href="/img/field-guide-stickers/bridge.webp" download><img src="/img/field-guide-stickers/bridge.webp" width="128" height="128" style="object-fit:contain" alt="" loading="lazy" decoding="async"><span>bridge</span></a></li>
    <li><a href="/img/field-guide-stickers/large-arch.webp" download><img src="/img/field-guide-stickers/large-arch.webp" width="128" height="128" style="object-fit:contain" alt="" loading="lazy" decoding="async"><span>large arch</span></a></li>
    <li><a href="/img/field-guide-stickers/city-hall.webp" download><img src="/img/field-guide-stickers/city-hall.webp" width="128" height="128" style="object-fit:contain" alt="" loading="lazy" decoding="async"><span>city hall</span></a></li>
    <li><a href="/img/field-guide-stickers/first-christian.webp" download><img src="/img/field-guide-stickers/first-christian.webp" width="128" height="128" style="object-fit:contain" alt="" loading="lazy" decoding="async"><span>first christian</span></a></li>
    <li><a href="/img/field-guide-stickers/diner.webp" download><img src="/img/field-guide-stickers/diner.webp" width="128" height="128" style="object-fit:contain" alt="" loading="lazy" decoding="async"><span>diner</span></a></li>
    <li><a href="/img/field-guide-stickers/pizza.webp" download><img src="/img/field-guide-stickers/pizza.webp" width="128" height="128" style="object-fit:contain" alt="" loading="lazy" decoding="async"><span>pizza</span></a></li>
    <li><a href="/img/field-guide-stickers/deli.webp" download><img src="/img/field-guide-stickers/deli.webp" width="128" height="128" style="object-fit:contain" alt="" loading="lazy" decoding="async"><span>deli</span></a></li>
    <li><a href="/img/field-guide-stickers/storefront.webp" download><img src="/img/field-guide-stickers/storefront.webp" width="128" height="128" style="object-fit:contain" alt="" loading="lazy" decoding="async"><span>storefront</span></a></li>
    <li><a href="/img/field-guide-stickers/clinking-mugs.webp" download><img src="/img/field-guide-stickers/clinking-mugs.webp" width="128" height="128" style="object-fit:contain" alt="" loading="lazy" decoding="async"><span>clinking mugs</span></a></li>
    <li><a href="/img/field-guide-stickers/order-ticket.webp" download><img src="/img/field-guide-stickers/order-ticket.webp" width="128" height="128" style="object-fit:contain" alt="" loading="lazy" decoding="async"><span>order ticket</span></a></li>
    <li><a href="/img/field-guide-stickers/neighborhood-map.webp" download><img src="/img/field-guide-stickers/neighborhood-map.webp" width="128" height="128" style="object-fit:contain" alt="" loading="lazy" decoding="async"><span>neighborhood map</span></a></li>
  </ul>
</main>
${footer()}`;
  return page({ title: 'The sticker set | Heart of Columbus', description: 'The illustrated sticker family of Heart of Columbus, the field guide to independent businesses in Columbus, Indiana.', body, scripts: ['site.js'], styles: ['hoc.css'], assets });
}

export function directoryPages(ctx) {
  const out = [];
  for (const c of CATEGORIES) {
    out.push({ path: `c/${c.slug}/index.html`, html: categoryPage(c, null, ctx) });
    if (c.subs.length > 1) for (const s of c.subs) out.push({ path: `c/${c.slug}/${s.slug}/index.html`, html: categoryPage(c, s, ctx) });
  }
  for (const a of AREAS) out.push({ path: `n/${a.slug}/index.html`, html: areaPage(a, ctx) });
  for (const b of directory) out.push({ path: `b/${b.slug}/index.html`, html: bizPage(b, ctx) });
  out.push({ path: 'explore/index.html', html: explorePage(ctx) });
  out.push({ path: 'saved/index.html', html: explorePage(ctx, { saved: true }) });
  out.push({ path: 'reviews/index.html', html: reviewsPage(ctx) });
  out.push({ path: 'credits/index.html', html: creditsPage(ctx) });
  out.push({ path: 'stickers/index.html', html: stickersPage(ctx) });
  out.push({ path: 'order/index.html', html: orderPage(ctx) });
  out.push({ path: '404.html', html: notFoundPage(ctx) });
  return out;
}
