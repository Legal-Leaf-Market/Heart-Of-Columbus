// The newspaper's own facts: name, masthead, who owns and funds it, and the
// launch switch. docs/newspaper-plan.md explains the choices still open.
// Every TODO(owner) here is a decision for the publisher, not for code.

export const PAPER = {
  // TODO(owner): the paper's name and motto. Until then the masthead uses
  // the site's name and no motto.
  name: 'Heart of Columbus',
  motto: '',
  publisher: 'jacob-kennedy', // a slug in src/data/staff.mjs
  // The editor (a staff slug). Jake Kennedy named Eli Wire Chief Editor on
  // 2026-11-25 (staff.mjs), so /about/ names her instead of "still being decided".
  editor: 'eli-wire',
  // TODO(owner): free with members, sponsors, grants, or a mix. The plan
  // recommends free to read with a membership ask and labeled sponsors.
  funding: '',
  // TODO(owner): a public newsroom address for tips, letters and corrections.
  email: '',
};

// Turns the News link on in the header and lets the front page be announced.
// Every news page is built either way (and stays noindex), so a preview can
// be checked before anyone is told. Netlify deploy previews set it to 1.
export const NEWS_LIVE = process.env.NEWS_LIVE === '1';

// Funders and in-kind supporters, newest first: { name, what, since, url }.
// "About our funding" lists every one; an empty list says so.
export const FUNDERS = [];

// The morning newsletter. We never build email delivery: a newsletter
// service (Buttondown, beehiiv, Ghost...) handles double opt-in, sending
// and one-click unsubscribe. TODO(owner): pick the service, then set its
// public signup form address here; until then /newsletter/ says it's coming.
// The newsletter runs on Buttondown. Set HOC_BUTTONDOWN_USER (the newsletter's
// Buttondown username) in Netlify and the signup form turns on at the next
// build; BUTTONDOWN_API_KEY turns on the morning draft job
// (netlify/functions/newsletter.mjs). Both unset: the page says signup opens soon.
// Resend instead: set HOC_NEWSLETTER=resend at build (plus the RESEND_* keys for
// the functions) and the form posts to our own /api/subscribe, double opt in.
const BD_USER = (process.env.HOC_BUTTONDOWN_USER || '').trim().replace(/[^a-z0-9_-]/gi, '');
const RESEND = (process.env.HOC_NEWSLETTER || '').trim().toLowerCase() === 'resend';
export const NEWSLETTER = {
  provider: RESEND ? 'resend' : BD_USER ? 'buttondown' : '',
  signupAction: RESEND ? '/api/subscribe' : BD_USER ? `https://buttondown.com/api/emails/embed-subscribe/${BD_USER}` : '',
  archive: !RESEND && BD_USER ? `https://buttondown.com/${BD_USER}/archive/` : '',
};

// TODO(owner): memberships mean taking payment, which CLAUDE.md rules out
// for business orders but doesn't decide for the paper itself. Until you
// decide (and choose Stripe or the newsletter's paid tier), /members/ only
// explains the plan and no page asks for money.
export const MEMBERSHIP = { open: false, joinUrl: '' };
