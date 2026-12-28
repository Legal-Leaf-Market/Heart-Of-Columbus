# Mi Tierra website draft

Standalone bilingual (English and Spanish) site for Mi Tierra, the Mexican
grocery, meat counter and taqueria at 1461 Central Ave, Columbus, Indiana.
Built 2026-12-27 at Jacob Kennedy's request, for the owners to review; redesigned 2026-12-28 with original illustrative food imagery and a responsive visual system. Home:
mitierra.heartofcolumbus.shop. The main build also serves it at
`/preview/mi-tierra/` (`DRAFTS` in `build.mjs`). Sources are listed at the top
of `index.html`.

## Do not use restaurantmitierra.com

Yellow Pages, Superpages and Snapchat list it as this store's website. It
belongs to an unrelated restaurant in Monroe, Washington (checked 2026-12-27).
Other Mi Tierras in Fort Wayne, Indiana and Columbus, Ohio are unrelated too.

## Confirm with the owners

- The menu and prices. The dishes shown are only the ones customers name in
  public reviews; no price was found in a source we could read, so none shows.
- Hours (every listing says 9 AM to 9 PM daily) and holiday hours.
- Tamales: pork and chicken, Saturdays (one listing says so).
- Cards accepted (several directories). SNAP/EBT is on one directory only, so
  it is not on the page.
- The year they opened: directories disagree (2005 and 2006), so it is left out.
- Whether to mention check cashing: a directory lists "Check Cashing Mi Tierra
  LLC" as another name. Left out.
- A fluent speaker should read the Spanish.
- Photos and logo. The current wordmark and generated concept photos are illustrative draft assets, not official branding or photos of Mi Tierra. Replace them with owner-approved branding and real photography.

## Going live

After they approve: remove the draft bar, the owners section, the `noindex`
meta tag and the `X-Robots-Tag` line in `netlify.toml`.
