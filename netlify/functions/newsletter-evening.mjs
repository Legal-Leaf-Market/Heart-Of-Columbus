// The evening edition: the same job as newsletter.mjs, on the evening clock.
// Draft and note at 5:30 PM, send at 6:00 PM, Columbus time, every day. The
// cron wakes at both possible UTC hours (21:30 and 22:30); only the first
// wake at or after 5:30 PM acts (src/news/paper-mail.mjs, EDITIONS.evening).
//
// OFF (Jake, 2026-12-06): like the morning job, this sent "Evening edition
// [date]" beside the evening newsletter a Claude scheduled task now writes,
// so readers could get two evening emails. No schedule means Netlify never
// runs it, and the handler refuses a direct call. To bring it back: restore
// `schedule: EDITIONS.evening.wake` ('30 21,22 * * *') and
// `export default runFor('evening')` (import runFor from './newsletter.mjs').
export const config = {};

export default async () => new Response('The evening edition job is off.', { status: 410, headers: { 'content-type': 'text/plain; charset=utf-8' } });
