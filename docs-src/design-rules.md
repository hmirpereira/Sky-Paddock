[Back to the README](../README.md)

# Design rules

The rules that keep every screen looking like the same project. They are the decisions already made (each one is also in the page of the screen it came from); when a new screen or a change needs something that is not here, look at the closest screen first and do what it does, then add the rule here. A rule marked *(test)* is checked by a smoke test.

**The first rule, above all the others: text and graphics are never on top of each other.** No text over text, no picture over text, no label over a drawing, no box that touches another, on any screen, in any mode, with any data (a long name, four layers of cloud, six flights). A design that needs two things to overlap is a design that is wrong: make the text shorter, the drawing smaller or drop what does not fit (section 4). A change is not finished until it has been looked at on a screenshot at 1920 x 1080 and, where the screen has a smoke test of overlaps, that test passes.

## 1. The canvas

- **16:9 only** (decided 15 Dec 2026). Design for 16:9; nothing is restricted for 4:3, and nothing is checked there.
- The page is drawn in a 640 px column (normal) or 854 px (widescreen and work mode) by 480 px and scaled to the TV: at 1920 x 1080 the widescreen page is 2.25 times bigger. Sizes in the SCSS and in the SVG drawings are in these page pixels, not in screen pixels.
- **Safe zone (overscan)**: the TV cuts its edges. Backgrounds may go to the edge; text, logos, the clock and data stay at least **30 px from the sides** and **16 px from the top and the bottom** of the page *(test: the METAR hero and tiles)*.
- A screen that is hidden has no size: anything measured in JavaScript (text widths, box sizes) is measured again when the screen is shown (a `ResizeObserver`, and again when the fonts have loaded).

## 2. Colour

- **Weather screens**: the WeatherStar blue (the gradients and the `$blue-box` of `shared/_colors.scss`), white text with a black outline, orange headings. Dark Mode swaps the backgrounds for the recoloured copies and uses dim amber instead of the bright orange.
- **Aviation screens** (Airport METAR, Departures, Cancellations, Overhead, Work Schedule) use the navy and silver of `_aviation-theme.scss`: rows alternate `$av-row-1` / `$av-row-2`, the column header is `$av-column-header`, secondary text is `$av-light-blue`.
- **The yellow of the aviation screens is orange**, `$av-yellow` (`#ffad00`): flight numbers, titles, labels, the owner's name, a delayed flight. Never `yellow`, `#ffff00` or another yellow *(test)*.
- **Formula 1 screens**: red and black (`_f1-theme.scss`). Team and driver colours are those of OpenF1, made lighter when they do not read on the background.
- **Flight categories** have one colour each everywhere they appear (VFR green, MVFR blue, IFR red, LIFR purple): the badge, the visibility scale, the ceiling, the forecast timeline and its chips.
- A colour that carries meaning is always followed by words or a shape (the category letters, a tick): never colour alone.

## 3. Type

- The fonts are the Star4000 family (`Star4000 Large`, `Star4000`, `Star4000 Small`, `Star4000 Extended`), as in the original WeatherStar. No other font, except the plain fallback that a font that has not loaded yet shows.
- Text sits on a black outline and a shadow, from the mixin `text-shadow` of `shared/_utils.scss` (offset 3 px, outline 1.5 px; 2 px and 1 px in the small bottom bar). White text always has it.
- Titles: the title of a screen is the big line of the header band, with a smaller line under it where it says something new. Work mode has larger titles (27 pt) and no subtitle where it only repeats.
- Words: short, in English, in the words a pilot or a ramp agent would use. A long text is made shorter (the weather of a forecast row is "showers", not "rain showers"; "300° 18G30", not "300 degrees at 18 knots gusting 30"), not smaller.

## 4. Nothing on top of anything

- **No text, picture or bar overlaps or touches another** *(test: every METAR case, and every page of Gates, Departures, Cancellations, Overhead and News, in both modes; the weather and Formula 1 screens are still only looked at)*: the smoke tests measure the boxes of the letters and of the pictures. The line box of a font is taller than its letters, so a test leaves out 15 % above and below the letters; the two lines of the title and the clock of the header are a design of their own and are left out. Stacked labels have air between them (the labels of the cloud chart: at least 5 screen px).
- **Nothing is cut or runs out of its box.** What does not fit is dropped whole, from the end, and counted ("+2", "+1 more"); a text is never cut in the middle of a word and never goes without a sign that something was left out.
- A cloud, an arrow or a figure keeps clear of the others: the clouds of a chart stand on their own base line and stay to the left of the labels at their height; the figures of the wind stay 10 screen px from the north mark.
- **A line and its subtitle sit close together, and the pair is centred vertically in its row**: the same space above the capitals as below the subtitle. A line that stands alone (no big text above or below it) is centred too. Look at the tops of the large letters: a tight line box cuts them.
- Rows that fill a screen fill it to the bottom: the dark of the last row goes down to the progress bar, so the lighter page behind never shows as a strip *(test: Gates)*.

## 5. Layout of the aviation screens

- Header band (silver to steel blue, the logo at the left, the title, the clock at the right), column headers, rows on alternating stripes, the countdown bar, the bottom line.
- **The column headers of the Gates page are the standard** for every aviation list (Gates, Departures, Cancellations, the list of the Overhead radar page, and any new one): a 30 px bar in `$column-header`, the words (FLIGHT, STAFF, STAND, ETA...) in Star4000 Small, 24 pt, `$av-yellow`, with the screen's text shadow, 4 px up (`top: -4px`) so that they clear the logo. Do not make a header smaller, another colour or lower on a new screen: change this rule first. (The small panel of the airport plan, 14 pt, is a legend and not a list.)
- The bottom bar of a screen (sources, the update time, the page counter) is one still line, centred, at half opacity, 28 px high.
- One page per screen where it can be; more pages only when the content needs them, as even as possible, with the counter at the right of the bottom bar.
- The same thing is drawn the same way on every screen: the **north mark** is a solid arrow head with an N under it, in `$av-light-blue`, on the Airport METAR as on the Overhead Ground page; an aircraft, a stand or a runway number looks the same wherever it is. When a second screen needs something one already has, copy that drawing, do not invent another.
- Information that is not certain looks less certain: an aircraft the schedule says is on its stand, but the radar never saw, is drawn dimmer (40 %) with its flight number.

## 6. Work mode (the break-room TV)

- Only the screens listed in [Look and feel](look-and-feel.md): the weather screens that are on (not the Hourly Forecast list), News, Gates, Departures, Cancellations, Overhead and Airport METAR.
- The logo is always the Lufthansa Services Portugal one, white, with no shadow of its own.
- No personal marks: no name highlighted, no star, no personal schedule. The TV is for everyone.
- The falling snow is not shown (the garland and the pile of snow are); the scan lines are lighter (30 %) than in the normal mode.
- The Gates page says "Information only. Changes may occur. Confirm with the duty supervisor." in the bottom line, in orange, the whole time.
- The aviation screens go round 2 times in a row, then the rotation moves on.

## 7. Logos and pictures

- Only image files given by the owner, used as given (cropping and resizing are fine). The Formula 1 logos have their own outline (1 px red on the white F1 logo, 1 px black on the Plex one).
- Pictures that cover the page (the garland, the pile of snow) never cover text: they go behind the data or in the bands where there is none.
- Airline tails are `images/airlines/<IATA code>.png`, all the same size, always with the thin white outline (`filter: url(#tail-outline)`, defined in `index.ejs`) wherever they are drawn: Gates, Departures, Cancellations and the closest aircraft of the Overhead screen. The airlines that have a picture are listed once, in `utils/airline-tails.mjs`.

## 8. How to check a design change

1. Look at it, do not only run the tests: take a screenshot at **1920 x 1080** in kiosk mode, with the options of the TV (widescreen, work mode, scan lines, colour fringe, Christmas), not only with the defaults. A test can pass on a screen that looks wrong, as the clouds did.
2. Try the hard data: a long text, four layers of cloud, six flights, no data. The smoke tests keep a set of such cases (`METAR_CASES`).
3. Look at the real TV after publishing (a capture of its screen, or a photo): the Raspberry Pi has its own browser, fonts and speed.
4. Run `npm run lint`, `npm run build` and `npm test`; update the page of `docs-src/` the change affects, the `CHANGELOG.md` and **both version numbers** (`version` and, for work mode, `workVersion` in `package.json`), always in step: 1.64.1 is W0.64.1.
