# Settings in the address

Everything the page remembers can also be said in the address. Three kinds of words, all in `?name=value&name=value`:

- **A setting by its name**: `windUnits=3`, `kiosk=true`, `airportIcao=LPPT`. Checkboxes take `true` or `false`; menus take the number of the choice.
- **A preset**: `mode=work` (work mode and widescreen) or `mode=home` (work mode off). What is written next to it wins: `mode=work&wide=false`.
- **The screens**: `screens=metar,departures,radar` turns those on and every other screen off. A single screen can still be set with its own name: `news-checkbox=true`. The names are the ids of the screens (`hazards`, `current-weather`, `hourly`, `hourly-graph`, `travel`, `regional-forecast`, `extended-forecast`, `almanac`, `radar`, `pollen`, `work-schedule`, `departures`, `cancellations`, `overhead`, `metar`, `news`, `f1-last-race`, `f1-grid`, `f1-telemetry`, `f1-standings`, `f1-next-race`, `f1-jet`, `f1-photo`, `plex`, `plex-now`, `status`, and `birthday`, which is off).
- **Changes on top of the defaults**: `on=status,plex` and `off=news`. This is what the permalink writes, so it stays short.
- **The place**: `place=Maia, Porto, Portugal&latLon=41.2382,-8.6481`. The long form (`latLonQuery=` and `latLon={"lat":41.2382,"lon":-8.6481}`) still works.
- **`clean=true`**: what this browser remembered is ignored, so the address says everything and the rest is the default. **Copy permalink** adds it.

The **long names** keep working and win over the short ones: `settings-windUnits-select=3.00`, `settings-kiosk-checkbox=true`, `metar-checkbox=true`. The Pi scripts read them in the TV address (work mode, music), so the **TV command** (Copy TV command) and the address on the Pi stay in the long form.

**Copy permalink** writes only what is not the default, in the short form, with the place (`place=` and `latLon=lat,lon`) and `clean=true`; the screens that differ from the defaults go in `on=` and `off=`.

## The settings

| Name | Values | Where it is |
|---|---|---|
| `airportIcao` | text, the ICAO code (`LPPT`) | on the page: Location |
| `ipmaArea` | number of the IPMA warning area, `0` is none | on the page: Location |
| `travelCity` | number of the city on the second Travel page | on the page: Location |
| `windUnits` | 1 m/s, 2 km/h, 3 knots, 4 mph, 5 bft | on the page: Units |
| `temperatureUnits` | 1 C, 2 F, 3 K | on the page: Units |
| `distanceUnits` | 1 km, 2 mi, 3 ft, 4 meters, 5 bananas | on the page: Units |
| `pressureUnits` | 1 hPa, 2 inHG, 3 mmHG | on the page: Units |
| `hoursFormat` | 1 12-hour, 2 24-hour | on the page: Units |
| `speed` | 0.5 Very Fast, 0.75 Fast, 1 Normal, 1.25 Slow, 1.5 Very Slow | on the page: Rotation |
| `musicStream` | true: music from the Smooth FM radio (read by the Pi) | on the page: Music (Pi) |
| `darkMode` | 1 Off, 2 On, 3 Auto (default) | on the page: Look |
| `wide` | true (default): widescreen, 16:9 | on the page: Look |
| `scanLines`, `vignette`, `colorFringe` | true (default) or false: the old picture tube look | on the page: Look |
| `christmas`, `halloween` | 1 Off, 2 On, 3 Auto | on the page: Seasons |
| `snow` | true or false: the falling snow of the Christmas effects | on the page: Seasons |
| `kiosk` | true: the page fills the window, no controls | on the page: Advanced |
| `workMode` | true: the work screens (`mode=work` also sets `wide`) | only in the address |
| `personalSchedule` | 1 Off, 2 On (the partner's schedule under the shifts) | only in the address |
| `personalGates` | 1 Off, 2 On (only the owner's gates) | only in the address |
| `newsTicker` | true (default): breaking news in the bottom line (Pi) | only in the address |
| `debugMode` | true: version, track and the Status screen | only in the address |
| `screenOrder` | text, screen ids with commas (`radar,hourly`): those first | only in the address |

The values of the menus are the numbers in the code (`settings.mjs`); the on and off of the effects and of the personal settings are `1` and `2` as in the table, and `3` is Auto. A unit test checks that every setting of `settings.mjs` is in this table.

## The defaults of each mode

What the page does with an empty address and nothing remembered. The browser keeps one choice per screen for each mode.

| | Normal mode | Work mode |
|---|---|---|
| Screens on | all but Status, Birthday and Today's Team | Birthday, Today's Team, Current Conditions, Work Schedule (only its Gates page), Departures, Cancellations, Overhead, Airport METAR |
| Allowed, off by default | | Hazards, Hourly Graph, Travel, Extended, Almanac, News |
| Never shown | Birthday | Hourly list, Regional, Local Radar, Air & Pollen, Plex, Plex Now, F1, Status |
| Today's Team (`team-today`) | off | on |
| Birthday | never | on (only shows on a day with a birthday) |
| Merry Christmas | never | on (only shows on 24 and 25 December) |
| Happy New Year | never | on (only shows on 31 December and 1 January) |
| Fuel Cost | on (only shows on a Pi with stations) | off (not a work mode screen) |
| Flyover | on | on (only shows in the 2 days before a flyover) |
| Units | km/h, C, km, hPa, 24-hour | the same |
| Speed | Normal | the same |
| Dark mode | Auto | the same |
| Christmas, Halloween | Auto | the same (snow falls only in normal mode) |
| Widescreen | on | always on |
| Scan lines, vignette, colour fringe, news ticker | on | the same |
| Kiosk, debug | off | the same |
| Personal Schedule, Personal Gates | On | not used (Gates shows everybody's) |
| Music | the files of the Pi | the files of the Pi (the radio never plays in work mode) |
| Logo | Sky Paddock | Lufthansa |

Kiosk stays off by default: it hides the page's controls, so a visitor with no address could not reach the settings. The TV command turns it on.
