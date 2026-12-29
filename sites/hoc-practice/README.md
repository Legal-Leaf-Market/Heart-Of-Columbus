# HOC practice site

**For the three phone rehearsal only. Invented people, pretend payments, one made up shop called Practice Kitchen.** Never connect a live key, a real database or a real domain.

- `driver.html` is the real driver page with a practice bar added at build time. The database uses the app's own migrations, so claims, returns, pay and access follow the real rules.
- `src/server.mjs` stands in for the hosted sign in service. It calls no outside service. Payments use the test simulator.
- `host.html` makes practice orders, offers them, takes returns, removes access and shows the fee record.
- `PRACTICE_LOGINS` holds salted password hashes. Passwords are never in this repo. Without it, nobody can sign in.

## What it proves, and what it does not

It proves separate logins, offers reaching three open apps, one winner, reassignment, one payday and removed access. "App got it" times mean an open driver page received the offer. **It does not prove phone notifications.** The driver page only plays a sound while it is open, and the sender for locked phone notifications is not in this repo.

## Checks

Both need an empty throwaway PostgreSQL database in `PRACTICE_TEST_DB`, a new one for each run.

```
npm install && node build.mjs
node --test tests/practice.test.mjs
node tests/browser.cjs
```

## Hosting

A separate, password protected Netlify project with its own Netlify Database, approved by the owner on December 29, 2026. The address and passwords are not in this repo. It is not connected to GitHub, so a push or merge never changes it.

The upload is a self contained folder: `dist`, the generated migration, and `practice.mjs` bundled into one file. Keep `export const config` in the bundled file, because Netlify reads the routes from it. The first migration is applied, so never edit it. Add a new one instead.

Ask the owner before deleting the project and its database after the rehearsal.

## Found by the first run

The driver page says "your pay, with tip" and "tips included", but it shows the delivery fee only: $10.50 on an order where the fee record correctly owes the driver $15.50. The tip must reach the driver page, or the wording must change, before any driver relies on it.
