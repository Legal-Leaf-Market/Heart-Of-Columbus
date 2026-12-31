// Single shared browser adapter for the existing /api/handoff engine.
// Handoffs are not payments or conversions. Never send customer fields.
(function () {
  'use strict';
  if (window.HoCAttribution) return;
  var REF = 'heartofcolumbus';
  var bare = function (o) { return String(o || '').replace(/\/+$/, ''); };
  var hosts = {'mitierra.heartofcolumbus.shop':'mi-tierra','cookieparadise.heartofcolumbus.shop':'cookie-paradise-llc','apnakitchen.heartofcolumbus.shop':'apna-kitchen','winniemochi.heartofcolumbus.shop':'winnie-mochi-donut','zwanzigz.heartofcolumbus.shop':'zwanzigz-pizza-and-brewing'};
  var kinds = ['order','book','shop','website','gift','cart','product'];
  function storefront() { return document.body && document.body.getAttribute('data-hoc-storefront'); }
  function endpoint(slug) {
    if (location.protocol !== 'https:' || /^\/preview(?:\/|$)/.test(location.pathname)) return null;
    if (storefront() && storefront() !== slug) return null;
    if (['heartofcolumbus.shop','www.heartofcolumbus.shop','heartofcolumbus.netlify.app'].indexOf(location.hostname) !== -1) return '/api/handoff';
    if (storefront() === slug && hosts[location.hostname] === slug) return 'https://heartofcolumbus.shop/api/handoff';
    return null;
  }
  function visitId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function utm(campaign, click) { return 'utm_source=' + REF + '&utm_medium=referral&utm_campaign=' + campaign + (click ? '&utm_content=' + click : ''); }
  function tag(u, campaign, click) {
    var url;
    try { url = new URL(u); } catch (e) { return u; }
    if (!/^https?:$/.test(url.protocol) || /(^|\.)(google\.[a-z.]+|goo\.gl|facebook\.com|instagram\.com|tiktok\.com|x\.com|twitter\.com)$/i.test(url.hostname)) return u;
    if (url.searchParams.has('utm_source')) return u;
    new URLSearchParams(utm(campaign, click)).forEach(function (value, key) { url.searchParams.set(key, value); });
    return url.toString();
  }
  function beacon(slug, kind, extra) {
    var dest = endpoint(slug);
    if (!dest || !/^[a-z0-9][a-z0-9-]{1,80}$/.test(slug) || kinds.indexOf(kind) === -1) return false;
    var payload = { slug: slug, kind: kind };
    if (kind === 'cart' && extra) ['click','ids','items','total'].forEach(function (k) { if (extra[k] !== undefined) payload[k] = extra[k]; });
    try { return !!(navigator.sendBeacon && navigator.sendBeacon(dest, JSON.stringify(payload))); } catch (x) { return false; }
  }
  function shopifyUrl(origin, lines, pickup, click, untracked) {
    origin = bare(origin);
    var parts = lines.filter(function (l) { return l.available !== false && l.variantId; }).map(function (l) { return encodeURIComponent(l.variantId) + ':' + l.qty; });
    var q = untracked ? '' : (pickup ? 'note=' + encodeURIComponent('Pickup, please. Sent from Heart of Columbus.') + '&' : '') + 'ref=' + REF + (click ? '&attributes%5Bhoc_click%5D=' + click + '&' + utm('cart', click) : '');
    return (parts.length ? origin + '/cart/' + parts.join(',') : origin + '/cart') + (q ? '?' + q : '');
  }

  function storefrontUrl(url, slug, kind) { return endpoint(slug) ? tag(url, kind) : url; }
  function prepareLinks() {
    if (!storefront()) return;
    Array.prototype.forEach.call(document.querySelectorAll('a[data-hoc]'), function (a) {
      var p = a.getAttribute('data-hoc').split('|');
      if (p[0] === storefront()) a.href = storefrontUrl(a.href, p[0], p[1]);
    });
  }
  function linkClick(e) {
    var a = e.target.closest && e.target.closest('a[data-hoc]');
    if (!a || (e.type === 'auxclick' && e.button !== 1)) return;
    var p = a.getAttribute('data-hoc').split('|');
    if (storefront() && storefront() !== p[0]) return;
    if (storefront()) a.href = storefrontUrl(a.href, p[0], p[1]);
    beacon(p[0], p[1]);
  }
  document.addEventListener('click', linkClick, true);
  document.addEventListener('auxclick', linkClick, true);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', prepareLinks);
  else prepareLinks();
  window.HoCAttribution = Object.freeze({visitId:visitId,tag:tag,beacon:beacon,shopifyUrl:shopifyUrl,storefrontUrl:storefrontUrl,enabled:function(slug){return !!endpoint(slug);}});
})();
