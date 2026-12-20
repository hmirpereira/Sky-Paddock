# Sky Paddock

A fork of WeatherStar 4000+ International shown on a kitchen TV: weather, aviation, F1 and
news screens in the 1990s WeatherStar look. It runs as a Chromium kiosk on a Raspberry Pi 3
(DietPi, 1080p, widescreen), loading the site published on GitHub Pages. Screens marked "Pi" read a
local service on the Pi (`skypaddock-hub`, http://127.0.0.1:8095) and are skipped anywhere else.

`README.md` is the overview; each screen and option is described in `docs-src/` (`screens/*.md`, `look-and-feel.md`, `sources.md`); read the page of a screen before changing it, and `docs-src/design-rules.md` before designing or changing how anything looks.
Personal notes (owner, Pi, deploy, history) are in `CLAUDE.local.md`, which is not committed.

## Commands

- `npm ci` once, then `npm run dev` (Vite dev server at http://localhost:8080/, reloads on change)
- `npm run lint` (ESLint, Airbnb style with tabs), `npm run build` (Vite, into `docs/`) and `npm test`
  (Playwright smoke test of the build; `npx playwright install chromium` once); `npm run test:unit` for the
  Node tests of the pure logic (`tests/unit/`, no browser)
- `.claude/`: the `/publicar` skill (the steps of a release, with `bump.mjs` for the version) and a hook that lints each `.mjs` Claude edits.
- Publishing: push to `main`. `.github/workflows/pages.yml` runs `npm ci`, lint, build, checks
  (`docs/index.html`, assets, `docs/images/flags`, the `package.json` version inside `docs/index.html`),
  the smoke test, and deploys to Pages. `docs/` is built by Actions and is not committed.

## Layout

- `views/index.ejs` and `views/partials/*.ejs`: the page, rendered with EJS by `vite.config.mjs`
  (`server/index.html` only includes it). One partial per screen; `scroll.ejs` is the bottom line.
- `server/scripts/main.mjs`: the single entry; imports every screen in rotation order.
- `server/scripts/modules/*.mjs`: one module per screen, each a `WeatherDisplay` subclass
  registered with `registerDisplay(new X(elemId, defaultActive))`.
- `server/styles/scss/`: one file per screen, all imported by `main.scss`; themes in
  `_f1-theme.scss`, `_aviation-theme.scss`. **Colour rule of the aviation screens** (Airport METAR, Departures, Cancellations, Overhead, Work Schedule): where yellow would be used it is always orange `#ffad00` (`$av-yellow`); never `yellow`, `#ffff00` or another yellow (a smoke test scans them).
- `server/images/`: copied as they are to the build (screens load them by name at run time).

## Things that break easily

- The rotation order is `DISPLAY_ORDER` (elemIds) in `navigation.mjs`; a screen's navId is its position there, given by `registerDisplay`, which throws for an elemId that is not in the list. A new screen: add its elemId there. The owner can change the order with `settings-screenOrder-text` in the TV address (ids with commas; the ones left out follow in the default order); `DEFAULT_ORDER` holds the default, and `skypaddock-status` (Sky-Paddock-Pi) keeps a copy of it.
- `STATUS` values are Symbols: wrap them in `String()` inside template strings.
- The page has a Content-Security-Policy (`csp.mjs`, added to `docs/index.html` as a `<meta>` by `vite.config.mjs`): no inline `<script>`, no eval, and fetches only to the hosts listed there. A new host (a fetch, a map tile, a picture source) must be added to `csp.mjs`; `npm run test:unit` and the smoke test fail otherwise. Pictures may come from any https host, scripts only from the site itself.
- Text from other sites is never HTML: `fillTemplate` fills strings with `textContent` (HTML only as `{ html }`), and hand-built markup runs outside text through `escapeHtml` (`utils/html.mjs`).
- Templates (`.template`) are removed from the DOM at start-up and cloned by `fillTemplate`.
- Many boxes use `white-space: pre`. The build compacts the HTML (`html-minifier-terser`,
  `collapseWhitespace`) so the line breaks of the templates do not show; keep that in `vite.config.mjs`.
- The Star4000 fonts have no accented letters: pass text through `plainText` (`utils/news.mjs`).
- The page is 640x480, scaled; widescreen (`.wide`) widens the background and the bottom line to 854.
- The Verstappen Jet map draws a jump of more than 3 degrees between two positions dashed (no receiver saw the jet there), never as a solid track.
- The countdown bar (`scroll.ejs`, `syncCountdown` in `weatherdisplay.mjs`) is hidden on screens that
  scroll (those with `baseCountChange`).
- Keep the Pi light: avoid per-frame animations and constant DOM updates (it has no GPU worth using).
- Seasonal decorations (`halloween.mjs`, `christmas.mjs`) are still pictures, except the Christmas snow (normal mode, `utils/snow.mjs`; setting Falling Snow turns it off): anything that moves across the page made the Hourly Forecast
  crawl on the Pi (measured); only opacity and `transform` animations, and measure on the Pi before adding one. Under `.christmas`,
  `.header` and `.scroll` are lifted above the overlay (z-index 31) so the text stays over the pictures; the boxes and the countdown bar stay under.

## Testing

- `npm run test:unit`: `node --test` on the pure modules (decoders, conversions, text helpers, telemetry maths). Logic that
  does not need the page goes in modules without DOM imports, so it can be tested there.
- `npm test` (after `npm run build`): unit tests, then the Playwright smoke test of every screen, 16:9 and 4:3, with the external
  sites replayed from `tests/recorded/sites.har` and the Pi service replaced by `tests/pi-fixtures.mjs`
  (made up: never put real Pi data there) and the Jolpica F1 answers by `tests/f1-fixtures.mjs` (made up, built from the test time, so the F1 screens end the same way whatever day the sites were recorded; OpenF1 stays in the recording). Actions runs it before publishing. `npm run test:record` records
  the sites again (needed when a screen asks for new data); check the new `recorded.json` statuses.
- For a screen changed, also look at screenshots (`SCREENSHOTS=1 npm test`, in `test-results/`) in 16:9. The project is for 16:9 screens only (decided 15 Dec 2026): design for 16:9, do not restrict anything for 4:3; the 4:3 code and tests that exist stay until they are removed on purpose.
- Run `npm run lint`, `npm run build` and `npm test` before every commit.

## Rules (always)

- Versions: `package.json` (and the two version fields in `package-lock.json`); the last number for
  fixes, the middle one for new screens or features. Update the README or the page of `docs-src/` that the change affects, and `CHANGELOG.md`, with every change.
- The repository is public: no personal data, no home coordinates, no API keys, tokens or passwords.
  Keys and credentials live only in the Pi's configuration.
- Do not scrape flightradar24. Do not spoof `Referer`/`Origin` or otherwise get round a site's
  protection (F1 Jet Tracker and Swiss Timing refuse such requests: that is accepted).
- Do not redistribute MultiViewer data.
- The AvioADSB key (`AVIOADSB_KEY`) lives only in the Pi's configuration; AvioADSB data is CC BY-NC 4.0 and is credited in the Jet footer.
- Logos and marks: only image files supplied by the owner, used as given (cropping or resizing is fine).
- Ask before deleting any of the owner's files.
