# Sky Paddock

Weather, aviation and Formula 1 on a TV, in the style of The Weather Channel's WeatherStar 4000 from the 1990s.

<div align="center">
    <img src="./skypaddock-preview.gif" alt="Sky Paddock: one rotation of the screens" width="480">
</div>

<p align="center"><em>One rotation in 4:3 with scan lines, vignette and colour fringe, three seconds per screen (sample location: Lisbon; the screens that only work on the Raspberry Pi are left out).</em></p>

**Live version:** https://hmirpereira.github.io/Sky-Paddock

Sky Paddock is a personal project. It runs full screen on 1080p TVs from Raspberry Pis (DietPi, Chromium in kiosk mode, widescreen, 24-hour clock), with background music: one TV at home and one in a work break room. It started as a fork of [WeatherStar 4000+ International](https://github.com/mwood77/ws4kp-international) and keeps its engine, fonts and look; the screens, data sources and much of the rest are its own. See [Credits and licence](#credits-and-licence).

There are two ways to see it, chosen in the address:

- **Normal mode**: weather, aviation, news, Plex and Formula 1, with the Sky Paddock logo and the seasonal effects (Christmas lights and snow, Halloween cobwebs).
- **Work mode** (`mode=work`): for a break room. Only the aviation screens and a few weather screens (gates, departures, cancellations, aircraft overhead, METAR, current conditions), always widescreen, with the work logo and a notice in the bottom line. Details: [Aviation](docs-src/screens/aviation.md) and [Design rules](docs-src/design-rules.md).

Both have their own version number: the site (for example 1.64.1) and the work screen (W0.64.1), always in step.

## Contents

- [Screens](#screens)
- [Normal mode and work mode](#normal-mode-and-work-mode)
- [Settings and the TV address](#settings-and-the-tv-address)
- [The Raspberry Pi side](#the-raspberry-pi-side)
- [Development](#development)
- [Credits and licence](#credits-and-licence)

More detail lives in `docs-src/`:

- Screens: [Weather](docs-src/screens/weather.md), [Aviation](docs-src/screens/aviation.md), [Formula 1](docs-src/screens/formula-1.md), [News](docs-src/screens/news.md), [Plex](docs-src/screens/plex.md)
- [Settings in the address](docs-src/url-settings.md): every setting by name, the `mode=` presets, the `screens=` list, `clean=true` and the defaults of each mode
- [Design rules](docs-src/design-rules.md): the rules that keep every screen coherent (canvas and safe zone, colour, type, nothing overlapping, aviation layout, work mode, how to check a design change)
- [Look and feel](docs-src/look-and-feel.md): the page, scrolling, bottom bar, themes, icons, analogue look, Debug mode, Status, display options, Dark Mode, Christmas and Halloween Effects
- [Sources and limits](docs-src/sources.md): every outside source, how often it is asked, its limits and what happens when it refuses
- [Development](docs-src/development.md): running, testing and publishing in full
- [Fixes to the original](docs-src/fixes-to-the-original.md)
- [CHANGELOG](CHANGELOG.md): one line per version

## Screens

In rotation order. "Pi" means the screen only works on the Raspberry Pi and is skipped anywhere else.

| Screen | What it shows | Source |
|---|---|---|
| Hazards | IPMA warnings for one Portuguese district (in Portuguese); skipped when there are none | [IPMA](https://api.ipma.pt) |
| Current Conditions | Temperature, sky, wind, humidity, pressure and more | [Open-Meteo](https://open-meteo.com) |
| Hourly Forecast, Hourly Graph | The next 24 hours, as a list and as a graph (temperature line with its highest and lowest marked, cloud cover line, precipitation chance as bars, a yellow "now" edge and the weekday after midnight) | Open-Meteo |
| Travel Forecast | Page 1: five European cities, high and low. Page 2: current weather and local time of one city chosen in the settings (Montreal by default) | Open-Meteo |
| Regional Forecast | Portugal: district and island capitals on six maps | Open-Meteo; maps from [Esri](https://www.esri.com) tiles; coast lines from [Natural Earth](https://www.naturalearthdata.com) |
| Extended Forecast, Almanac | The next days; sun and moon | Open-Meteo |
| Local Radar | Precipitation radar | [RainViewer](https://www.rainviewer.com) |
| Air & Pollen | European Air Quality Index now and daily pollen levels, on one screen | Open-Meteo (CAMS) |
| Work Schedule (Pi) | Shifts for the next 7 days, with the weather at those times; the day's gates with staff, stand and ETA | Private spreadsheets, kept on the Pi; stand and ETA from TAP's public FLIC pages for OPO |
| Departures (Pi) | The day's departures of a list of airlines from one airport, with the ETD and the status (departed, delayed, cancelled, boarding, boarded) | TAP's public FLIC page; [AeroDataBox](https://aerodatabox.com) only as a backup when the FLIC page is not answering |
| Today's Team (Pi; on by default in work mode, off outside it) | Everybody on the team roster today, one column per start time with the shift codes (tomorrow's team after the last flight): who is on now, the supervisors, own start times, Ops marked in green among check-in | The private roster read by the Pi service (`/schedule.json`, `team`) |
| Birthday (Pi, work mode; on by default there) | On a day somebody of the shift roster has a birthday: a cake with the names on its plaque and a wish, on confetti | The private roster read by the Pi service (`/schedule.json`) |
| Merry Christmas (work mode; on by default there) | On 24 and 25 December only: a Christmas tree and the season's wishes | none |
| Flyover | From 2 days before a Portuguese Air Force pass over Porto until its time: the Air Force logo and the estimated time in Porto, a countdown and the route through the north with the aircraft on it (times typed in by hand) | none |
| Cancellations (Pi) | Cancelled departures from the same airport, all airlines but GN and VJT | TAP's public FLIC page; AeroDataBox only as a backup |
| Overhead (Pi) | Closest aircraft, a 50 km radar and the airport plan with the aircraft on the ground | Own ADS-B receiver, [adsb.fi](https://adsb.fi), [adsb.lol](https://adsb.lol) (backup), [OpenSky](https://opensky-network.org), [adsbdb](https://www.adsbdb.com), [OpenStreetMap](https://www.openstreetmap.org) |
| Airport METAR | METAR of one airport decoded into plain English | [metar.vatsim.net](https://metar.vatsim.net) |
| News (Pi) | Latest Portuguese headlines, opening with a lead story with a big picture, breaking and top stories first, each with the logos of its sources and how long ago it came out; then a page of aviation news and a last page with Formula 1 news; breaking news can also crawl in the bottom line | RSS feeds of [RTP](https://www.rtp.pt/noticias), [Expresso](https://expresso.pt), [Publico](https://www.publico.pt), [CNN Portugal](https://cnnportugal.iol.pt), for aviation [Aviacao TV](https://aviacao.tv) and, for F1, [FlyingLapF1](https://flyinglapf1.com), [F1PT](https://www.f1pt.pt) and [PlanetF1](https://www.planetf1.com) |
| Plex Recommends (Pi) | Two pages: the movie added most recently to the Plex library and an unwatched movie picked at random, each with its poster, title, year, runtime, Rotten Tomatoes scores (critics and audience) and synopsis | [Tautulli](https://tautulli.com) (connected to Plex) |
| Fuel Cost (Pi) | Whether diesel goes up or down next week and by how much (from precocombustiveis.pt, or news headlines if that fails, with date and source), and the price of diesel, simple and special, at the pumps configured on the Pi (`/etc/skypaddock-fuel.json`); skipped anywhere else | DGEG, Petroprix, precocombustiveis.pt, Google News
| Plex Now Playing (Pi) | What is playing on the Plex server now, one page per session (3 at most): poster, title (with season, episode and name for a series), playing or paused, who is watching and on which device, a progress bar with the time played and when it ends, and the synopsis. Skipped when nothing is playing | Tautulli |
| F1 Last Race | Podium and fastest lap of the latest Grand Prix or sprint | [Jolpica F1](https://github.com/jolpica/jolpica-f1), [OpenF1](https://openf1.org) |
| F1 Photo (Pi) | One random picture a day from the top of r/F1Porn, with the title of the post under it | [r/F1Porn](https://www.reddit.com/r/F1Porn/) (public feed) |
| F1 Grid | Starting order of the next sprint or race | Jolpica F1, OpenF1 |
| F1 Telemetry | The two fastest laps of the latest practice or qualifying: times, the track coloured by who was faster where, and speed along the lap | OpenF1 |
| F1 Drivers | Drivers' championship, scrolling through the field | Jolpica F1 |
| F1 Next Race | Track, details and countdown; weekend schedule and race forecast | Jolpica F1, [f1-circuits](https://github.com/bacinger/f1-circuits), Open-Meteo |
| Verstappen Jet (Pi) | Where Max Verstappen's jet is and its last flight, with a map of the route | [adsb.fi](https://adsb.fi) (ADS-B), OpenSky, [OurAirports](https://ourairports.com), [Celebplanes](https://www.celebplanes.com) (missing airports, once a day), Natural Earth |

Every screen can be switched on or off on the page. How often each source is asked and what limits it has: [Sources and limits](docs-src/sources.md).

## Normal mode and work mode

| | Normal mode | Work mode (`mode=work`) |
|---|---|---|
| Screens on by default | all but Status, Birthday and Today's Team | Birthday, Today's Team, Current Conditions, Gates (Work Schedule), Departures, Cancellations, Overhead, Airport METAR |
| Allowed, off by default | | Hazards, Hourly Graph, Travel, Extended, Almanac, News |
| Never shown | Birthday | Hourly list, Regional, Radar, Air & Pollen, Plex, F1, Status |
| Page | 16:9 by default (4:3 with `wide=false`) | always 16:9, text kept clear of the TV's edges |
| Logo | Sky Paddock | work logo |
| Music | the files of the Pi, or the Smooth FM radio | the files of the Pi only |

The **Birthday** screen (a cake with the names and a wish, on confetti, on the day somebody of the shift roster has a birthday) is on by default in work mode (never in the other one) and is skipped on days with no birthday. All defaults: [Settings in the address](docs-src/url-settings.md#the-defaults-of-each-mode).

## Settings and the TV address

Every choice on the page goes into the address, so a whole setup is one link. **Copy permalink** (Link tab) writes only what is not the default, in short names, for example `?mode=work&screens=metar,departures&windUnits=3&clean=true`; the long names (`settings-windUnits-select=3.00`, `metar-checkbox=true`) still work. `clean=true` makes the address say everything and ignores what the browser remembered.

The settings and screens that only work on the Raspberry Pi (work mode, the news line, debug) are not on the page: the TV's address is changed by hand on the Pi with `skypaddock-tv url '<address>'` (**Copy TV command** writes it), which keeps the previous address and restarts the browser. The TV address stays in the long names because the Pi scripts read it. Kiosk mode can be added to any link with `&kiosk=true`.

See [Look and feel](docs-src/look-and-feel.md) for the page and the display options, and [Settings in the address](docs-src/url-settings.md) for every setting by name, the `mode=work` and `mode=home` presets, the `screens=` list and the compact permalink.

## The Raspberry Pi side

The Pi-only screens read their data from services on the Pi that are not in this repository, because they hold private keys, the home position and personal data:

- `skypaddock-hub` (the Pi's data service, called `skypaddock-voos` until 1.5.0; one core file plus `hub_*.py` modules for the news, Plex, airport and F1 photo data since 30 October 2026) serves `http://127.0.0.1:8095/`: `flights.json` and `cancelled.json` (AeroDataBox), `taf.json` (aviationweather.gov), `overhead.json` (ADS-B receiver, adsb.lol, OpenSky for the aircraft on the ground at the airport, adsbdb, airport plan), `f1jet.json` (adsb.lol, OurAirports), `news.json` (Portuguese RSS feeds), `schedule.json`, `health.json`, and `beat` and `kiosk.json` for the kiosk watchdog.
- `skypaddock-horario` turns the private schedule spreadsheets into JSON for the Work Schedule screen (and, once installed, the birthdays of the Birthday screen).
- Small scripts around them: the kiosk watchdog, the music player (files or radio), the TV address tool, the absence mode (for periods when nobody is home) and a status panel. They live in a private repository, with the keys, the home position and the roster.

Chromium on the Pi lets the public site read the local service through the `LocalNetworkAccessAllowedForUrls` and `LoopbackNetworkAllowedForUrls` policies. Anywhere else those requests fail and the screens are skipped.

**Kiosk watchdog**: in kiosk mode the page tells the Pi service each time the rotation moves to another screen, at most once a minute (`utils/pi-heartbeat.mjs`). A timer on the Pi (`skypaddock-kiosk`) restarts the browser when there has been no sign of life for 6 minutes (a blank page after a power cut, a frozen page or one that never loaded), unless the TV was switched off on purpose, the internet is down (a restart would not help) or it already restarted in the last 10 minutes (at most 3 times an hour). Each restart is written to a log on the SD card with the reason.

**Pi warnings**: when something on the Pi stops updating (flight data refused or failing, flight quota low, schedule stale, ADS-B receiver, OpenSky or Plex down), its screen is skipped, so the bottom line adds a short red warning such as `Schedule stale since Tue 14:07` (`utils/pi-health.mjs`, checked every 5 minutes). Nothing is shown when all is well or off the Pi.


**Pictures and fonts are kept on the device** (`server/sw.js`, built site only): after the first load they come from the device, without asking the site again. The cache is named after the version in `package.json`, so a changed picture or font only reaches the screens when the version goes up.

## Development

You need Node.js.

```
npm install
npm run dev
```

Open http://localhost:8080/ (Vite: changes to the code and the styles show at once). `npm run preview` builds and serves the finished site.

- `npm run lint`, `npm run build` and `npm run test:unit` (about 130 unit tests) before every change goes up; `npm test` runs the Playwright smoke tests after a build (about 80: every screen in both layouts, work mode, the defaults of each mode, the address and the permalink, and that no text or picture is on top of another on any aviation page).
- The Airport METAR has a smoke test at 1920 x 1080 in both modes over seventeen made-up skies (close layers, high layers, a storm forecast, a wind along the runway, long weather): it measures that no label, cloud, arrow or text overlaps, that no value is cut and that every layer has its cloud on its base line. It measures element boxes in Chromium at 1920 x 1080; it does not measure how sharp the text is on a real TV.
- To publish, push to `main`: GitHub Actions lints, builds, tests and deploys to GitHub Pages, and publishes nothing if a step fails.
- Sky Paddock has its own version number in `package.json` (the last number for fixes, the middle one for new screens or features), and the work version follows it (`workVersion`: 1.64.1 is W0.64.1); `bump.mjs` raises both; add the version to the [CHANGELOG](CHANGELOG.md).

The whole story (requests and retries, the tests, text from other sites, layout, versions) is in [Development](docs-src/development.md).

## Credits and licence

- Built on [WeatherStar 4000+ International](https://github.com/mwood77/ws4kp-international) by [@mwood77](https://github.com/mwood77), itself based on [ws4kp](https://github.com/netbymatt/ws4kp) by [@netbymatt](https://github.com/netbymatt) and the original project by [Mike Battaglia](https://github.com/vbguyny/ws4kp), who wrote the code that draws the weather displays and the background graphics.
- Fonts and weather icons from [TWCClassics](https://twcclassics.com/downloads.html): fonts by Nick Smith; icons by Charles Abel, Nick Smith and Malek Masoud.
- Track outlines from [bacinger/f1-circuits](https://github.com/bacinger/f1-circuits), MIT License, Copyright (c) 2019-2025 Tomislav Bacinger. Lap records and corner names (`utils/circuit-facts.mjs`) are facts taken from public sources such as Wikipedia, not copied text. The positions of the start lines and corners were checked against [tobi/track-atlas](https://github.com/tobi/track-atlas) (geometry from OpenStreetMap contributors, ODbL; corner data from Lovely-Sim-Racing); none of its data is included, only our own measurements of where things are on our outlines.
- Map data: [Natural Earth](https://www.naturalearthdata.com) (public domain); airport plans (c) OpenStreetMap contributors, [ODbL](https://opendatacommons.org/licenses/odbl/).
- Data: Open-Meteo, IPMA, RainViewer, metar.vatsim.net, aviationweather.gov, Jolpica F1, OpenF1, RTP, Expresso, Publico, CNN Portugal, Aviacao TV, FlyingLapF1, F1PT, PlanetF1, Tautulli and Plex, AeroDataBox, adsb.fi, airplanes.live, adsb.lol, The OpenSky Network, adsbdb, OurAirports.
- Falling snow (near flakes): the snowflake (`images/christmas/floco.svg`) is drawn after [Four SVG Snowflakes](https://commons.wikimedia.org/wiki/File:Four_SVG_Snowflakes.svg) by pd4u, CC0 (Wikimedia Commons); the credit is a courtesy.
- Licence: MIT, as the projects it is built on (the original copyright notice is kept, Sky Paddock's own is added); see [LICENSE](LICENSE).

**Disclaimer**: this is a personal, non-commercial project. Do not rely on it in dangerous weather or for flight operations; the data can be late, wrong or missing. The WeatherSTAR 4000 belongs to The Weather Channel. Sky Paddock is not affiliated with The Weather Channel, Formula 1, the FIA, the Lufthansa Group, Max Verstappen or any team or airline; their names and marks (including the MV logo) belong to their owners.

