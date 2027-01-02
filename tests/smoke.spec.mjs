// smoke test of the built site: every screen turned on, in kiosk mode, at 16:9 and at 4:3.
// It checks that no screen fails or stays loading, that each loaded screen is drawn without a page error,
// and (when replaying) that each screen ends as it did when the answers were recorded.
//
// The weather, F1 and other sites are not asked: their answers were recorded once (npm run test:record)
// into tests/recorded/sites.har, and the page clock is set to the time of that recording, so the result
// is the same every time. The Pi service is replaced by made-up answers (tests/pi-fixtures.mjs).
// With SCREENSHOTS=1 every page of every screen is saved in test-results/.
import fs from 'node:fs';
import path from 'node:path';
import { test as base, expect } from '@playwright/test';
import { DateTime } from 'luxon';
import piResponses from './pi-fixtures.mjs';
import jolpicaResponses from './f1-fixtures.mjs';

const test = base.extend({ record: [false, { option: true }] });

const RECORDED = path.resolve('tests', 'recorded');
const HAR = path.join(RECORDED, 'sites.har');
const META = path.join(RECORDED, 'recorded.json');
// what is recorded and replayed: every https site
const SITES = /^https:\/\//;
const TILE = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#222"/><path d="M0 128H256M128 0V256" stroke="#888" stroke-width="2"/><circle cx="128" cy="128" r="60" fill="none" stroke="#666" stroke-width="6"/></svg>';
const PHOTO = '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#222"/><circle cx="450" cy="300" r="200" fill="#e10600"/></svg>';

// a public place, not anyone's home
const LOCATION = {
	query: 'Lisbon, PRT', latLon: { lat: 38.7223, lon: -9.1393 }, airportIcao: 'LPPT', ipmaArea: '11',
};
// screens that load without pages of their own when there is nothing to show (Hazards: no warnings)
const MAY_HAVE_NO_PAGES = ['hazards'];
const STATUS_CLASSES = ['loading', 'press-here', 'failed', 'no-data', 'disabled', 'retrying'];
const STATUS_NAMES = {
	loading: 'loading', 'press-here': 'loaded', failed: 'failed', 'no-data': 'no data', disabled: 'disabled', retrying: 'retrying',
};

const readMeta = () => JSON.parse(fs.readFileSync(META, 'utf8'));

// status of each screen, read from its checkbox under the page ({ 'hazards': 'loaded', ... })
const screenStatuses = (page) => page.evaluate(({ classes, names }) => Object.fromEntries(
	[...document.querySelectorAll('#enabledDisplays label')].map((label) => {
		const cls = classes.find((c) => label.classList.contains(c));
		return [label.id.replace(/-label$/, ''), names[cls] ?? 'unknown'];
	}),
), { classes: STATUS_CLASSES, names: STATUS_NAMES });

const shownScreen = (page) => page.evaluate(() => document.querySelector('.weather-display.show')?.id.replace(/-html$/, '') ?? null);

[true, false].forEach((wide) => {
	const name = wide ? '16:9' : '4:3';
	test(`every screen loads and draws (${name})`, async ({ page, record }, testInfo) => {
		// one recording is enough: both layouts ask for the same data
		test.skip(record && !wide, 'recorded in the 16:9 run');

		const meta = record ? { time: Date.now() } : readMeta();
		const pi = piResponses(meta.time);

		// page errors (uncaught exceptions and unhandled rejections)
		const pageErrors = [];
		page.on('pageerror', (error) => pageErrors.push(error.message));
		const consoleErrors = [];
		page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
		// the Content-Security-Policy of the page (csp.mjs) refuses anything that is not listed: every refusal is a failure
		await page.addInitScript(() => {
			window.cspViolations = [];
			document.addEventListener('securitypolicyviolation', (event) => window.cspViolations.push(`${event.violatedDirective} ${event.blockedURI}`));
		});

		// anything outside the page and the Pi that was not recorded is refused (and listed)
		const missing = [];
		if (!record) {
			await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => {
				missing.push(route.request().url());
				return route.abort();
			});
		}
		// the Overhead radar map: made-up tiles (a grid), or the real ones with LIVE_TILES=1 to look at the map
		await page.route('https://tile.openstreetmap.org/**', (route) => {
			if (process.env.LIVE_TILES) return route.continue();
			return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: TILE });
		});
		await page.route('http://127.0.0.1:8095/**', (route) => {
			const answer = pi[new URL(route.request().url()).pathname];
			// the F1 Photo is a picture, not JSON: a made-up one (3:2, red and black)
			if (['/f1photo.jpg', '/plexnow-poster-10.jpg', '/plexnow-avatar-4.jpg'].includes(new URL(route.request().url()).pathname)) {
				return route.fulfill({
					status: 200, contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' }, body: PHOTO,
				});
			}
			if (!answer) return route.fulfill({ status: 404, body: '' });
			return route.fulfill({
				status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(answer),
			});
		});
		if (record) {
			fs.mkdirSync(RECORDED, { recursive: true });
			await page.routeFromHAR(HAR, {
				url: SITES, update: true, updateContent: 'embed', updateMode: 'minimal',
			});
		} else {
			await page.routeFromHAR(HAR, { url: SITES, notFound: 'fallback' });
			await page.clock.install({ time: meta.time });
		}
		// the weather of the Disruptions airports is made up (not recorded)
		await page.route(/^https:\/\/metar\.vatsim\.net\/(EDDF|EDDM|LSZH|LSGG)$/, (route) => route.fulfill({
			status: 200, contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body: `${route.request().url().slice(-4)} 281300Z 24008KT 9999 FEW030 05/01 Q1018`,
		}));
		// Jolpica F1 is made up too (registered after the recording, so it wins over it) (tests/f1-fixtures.mjs), so the F1 screens do not depend on the day the sites were recorded
		const jolpica = jolpicaResponses(meta.time);
		await page.route('https://api.jolpi.ca/**', (route) => {
			const answer = jolpica[new URL(route.request().url()).pathname];
			if (!answer) return route.fulfill({ status: 404, body: '' });
			return route.fulfill({
				status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(answer),
			});
		});

		// the list of screens comes from the page, so new screens are tested too
		await page.goto('./', { waitUntil: 'domcontentloaded' });
		const screens = await page.locator('#enabledDisplays input[type=checkbox]')
			.evaluateAll((inputs) => inputs.map((input) => input.id.replace(/-checkbox$/, '')));
		expect(screens.length).toBeGreaterThan(20);

		const params = new URLSearchParams();
		screens.forEach((screen) => params.set(`${screen}-checkbox`, 'true'));
		params.set('latLonQuery', LOCATION.query);
		params.set('latLon', JSON.stringify(LOCATION.latLon));
		params.set('settings-airportIcao-text', LOCATION.airportIcao);
		params.set('settings-ipmaArea-select', LOCATION.ipmaArea);
		params.set('settings-wide-checkbox', String(wide));
		// as on the TV
		params.set('kiosk', 'true');
		params.set('settings-scanLines-checkbox', 'true');
		params.set('settings-debugMode-checkbox', 'true');
		// other settings for a look at the screenshots: EXTRA_PARAMS="settings-personalGates-select=1.00"
		new URLSearchParams(process.env.EXTRA_PARAMS ?? '').forEach((value, key) => params.set(key, value));
		await page.goto(`./?${params}`, { waitUntil: 'domcontentloaded' });

		// every screen has finished loading (loaded, no data, or failed)
		await page.waitForFunction((count) => {
			const labels = [...document.querySelectorAll('#enabledDisplays label')];
			const done = ['press-here', 'failed', 'no-data', 'disabled'];
			return labels.length === count && labels.every((label) => done.some((c) => label.classList.contains(c)));
		}, screens.length, { timeout: 120_000 });
		const statuses = await screenStatuses(page);
		await testInfo.attach('statuses.json', { body: JSON.stringify(statuses, null, 1), contentType: 'application/json' });

		// go through every page of every screen with the Next button
		const loaded = Object.keys(statuses).filter((screen) => statuses[screen] === 'loaded' && !MAY_HAVE_NO_PAGES.includes(screen));
		await page.waitForFunction(() => document.querySelector('.weather-display.show'), null, { timeout: 30_000 });
		const seen = new Set();
		let escaped = false;
		const first = await shownScreen(page);
		let steps = 0;
		for (; steps < 200; steps += 1) {
			const screen = await shownScreen(page);
			seen.add(screen);
			// text from other sites is shown as text: the fixture headline has <b>x</b> and a bare < in it
			if (screen === 'news' && !escaped) {
				escaped = await page.evaluate(() => {
					const news = document.querySelector('#news-html');
					return news.innerText.includes('<b>x</b> & a < b') && !news.querySelector('.news-lines b');
				});
			}
			if (process.env.SCREENSHOTS) {
				await page.locator('#container').screenshot({ path: testInfo.outputPath(`${String(steps).padStart(3, '0')}-${screen}.png`) });
			}
			if (steps > 0 && screen === first && loaded.every((s) => seen.has(s))) break;
			await page.evaluate(() => document.querySelector('#NavigateNext').click());
			// drawing is asynchronous (some screens fetch a little more when shown)
			await page.waitForTimeout(400);
		}

		if (missing.length) await testInfo.attach('not-recorded.txt', { body: [...new Set(missing)].join('\n'), contentType: 'text/plain' });
		if (consoleErrors.length) await testInfo.attach('console-errors.txt', { body: consoleErrors.join('\n'), contentType: 'text/plain' });

		expect(pageErrors, 'page errors').toEqual([]);
		expect(await page.evaluate(() => window.cspViolations), 'Content-Security-Policy violations (add the host to csp.mjs)').toEqual([]);
		expect(await page.evaluate(() => !!document.querySelector('meta[http-equiv="Content-Security-Policy"]')), 'the page has its Content-Security-Policy').toBe(true);
		expect(Object.entries(statuses).filter(([, status]) => status === 'failed' || status === 'unknown'), 'failed screens').toEqual([]);
		expect(loaded.filter((screen) => !seen.has(screen)), 'loaded screens never shown').toEqual([]);
		expect(escaped, 'a news headline with < and & must be shown as text').toBe(true);

		if (record) {
			fs.writeFileSync(META, `${JSON.stringify({ time: meta.time, recorded: new Date(meta.time).toISOString(), statuses }, null, '\t')}\n`);
		} else {
			expect(statuses, 'screens that ended differently from the recording').toEqual(meta.statuses);
		}
	});
});

// the city of the airport comes from the Pi service and is shown as text (no script runs); a link edited by hand with a location that is not JSON
// does not stop the page from starting
test('a link with odd settings shows the airport city as text', async ({ page }) => {
	const pageErrors = [];
	page.on('pageerror', (error) => pageErrors.push(error.message));
	await page.routeFromHAR(HAR, { url: SITES, notFound: 'fallback' });
	// the time of the recording, like the other tests: with the real date the recorded forecast stops covering today
	await page.clock.install({ time: readMeta().time });
	// a location that is not JSON: the page still starts (and asks for a location)
	await page.route('http://127.0.0.1:8095/airport.json*', (route) => route.fulfill({
		status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ icao: 'LPPT', city: '<b>x</b>' }),
	}));
	await page.goto('./?latLonQuery=x&latLon=abc', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('#divTwc')).toBeVisible();
	const params = new URLSearchParams({
		'metar-checkbox': 'true',
		latLonQuery: LOCATION.query,
		latLon: JSON.stringify(LOCATION.latLon),
		'settings-airportIcao-text': LOCATION.airportIcao,
	});
	await page.goto(`./?${params}`, { waitUntil: 'domcontentloaded' });
	// the other screens that are on by default come first: go on until the Airport METAR is shown
	for (let steps = 0; steps < 100 && !(await page.evaluate(() => document.querySelector('.weather-display.show')?.id === 'metar-html')); steps += 1) {
		await page.evaluate(() => document.querySelector('#NavigateNext').click());
		await page.waitForTimeout(300);
	}
	// the title is drawn as text (the tags are visible), not as the element they would make
	await page.waitForFunction(() => document.querySelector('#metar-html .title.dual .top')?.textContent.includes('<b>'), null, { timeout: 60_000 });
	expect(await page.locator('#metar-html .title.dual .top b').count()).toBe(0);
	expect(pageErrors, 'page errors').toEqual([]);
});

// the METAR screen: nothing is on top of anything else, whatever the data (a busy sky with a forecast, a calm clear one, the recording), in both modes
const METAR_CASES = {
	recording: null,
	busy: {
		metar: 'LPPT 111330Z 10028G40KT 2000 +TSRA BR FEW030 BKN090 BKN160CB OVC250 18/17 Q0991 TEMPO 3000 TSRA',
		taf: (t) => `TAF LPPT ${t.toFormat('ddHHmm')}Z ${t.toFormat('ddHH')}/${t.plus({ hours: 24 }).toFormat('ddHH')} 10015KT 9999 FEW020 `
			+ `BECMG ${t.plus({ hours: 2 }).toFormat('ddHH')}/${t.plus({ hours: 4 }).toFormat('ddHH')} 15020G35KT 4000 RA BKN012 `
			+ `TEMPO ${t.plus({ hours: 5 }).toFormat('ddHH')}/${t.plus({ hours: 10 }).toFormat('ddHH')} 2000 +TSRA BKN008CB `
			+ `PROB30 ${t.plus({ hours: 11 }).toFormat('ddHH')}/${t.plus({ hours: 14 }).toFormat('ddHH')} 0800 FG VV002 `
			+ `FM${t.plus({ hours: 15 }).toFormat('ddHH')}00 VRB03KT CAVOK BECMG ${t.plus({ hours: 20 }).toFormat('ddHH')}/${t.plus({ hours: 22 }).toFormat('ddHH')} 28012KT 9999 SCT030`,
	},
	// the layers the owner saw touching: a few metres apart, and four close ones under a forecast
	low: { metar: 'LPPT 111330Z 10011KT 1500 BR FEW001 BKN003 FEW015TCU 16/16 Q0991', taf: null },
	close: { metar: 'LPPT 111330Z 10011KT 4000 -RA FEW005 SCT006 BKN007CB OVC008 16/15 Q0991', taf: 'busy' },
	// long weather, a strong wind, a negative dew point and a forecast with a long row
	extreme: {
		metar: 'LPPT 111330Z 12025G37KT 0800 +TSRAGS SHRASN BR VCFG BKN002 OVC005CB M12/M20 Q0968 TEMPO 0400 +TSGRRA',
		taf: 'busy',
	},
	// six layers (four are drawn), many weather groups, and a forecast with the long words of a storm
	six: { metar: 'LPPT 111330Z 25012KT 9999 FEW009 SCT030 BKN045CB BKN100 OVC200 OVC300 12/08 Q1004', taf: 'busy' },
	gale: { metar: 'LPPT 111330Z 12040G55KT 0300 +TSGRRA +SHSNRAGS FZFG BLSN VCSH VCTS DRSN OVC001 M02/M03 Q0950', taf: null },
	storm: {
		metar: 'LPPT 111330Z 20030G45KT 1200 +TSRA BR BKN001 OVC004CB 14/13 Q0985',
		taf: (t) => `TAF LPPT ${t.toFormat('ddHHmm')}Z ${t.toFormat('ddHH')}/${t.plus({ hours: 24 }).toFormat('ddHH')} 20025G40KT 1200 +TSRAGR BR BKN001 OVC004CB `
			+ `TEMPO ${t.plus({ hours: 3 }).toFormat('ddHH')}/${t.plus({ hours: 8 }).toFormat('ddHH')} 0400 +TSRAGS FG VV001 `
			+ `BECMG ${t.plus({ hours: 9 }).toFormat('ddHH')}/${t.plus({ hours: 12 }).toFormat('ddHH')} 27010KT 9999 NSW SCT020`,
	},
	// the owner's low layers with a forecast (a shorter chart), four high layers, and four layers at the same height
	ownerTaf: { metar: 'LPPT 111330Z 10011KT 1500 BR FEW001 BKN003 FEW015TCU 16/16 Q0991', taf: 'busy' },
	high4: { metar: 'LPPT 111330Z 21020KT 9999 FEW100 SCT110TCU BKN120CB OVC130 08/04 Q1010', taf: 'busy' },
	cluster4: { metar: 'LPPT 111330Z 21012KT 6000 FEW003 SCT003 BKN003 OVC003 12/11 Q1010', taf: 'busy' },
	// layers one after the other at a rainy day's height; a forecast with PROB groups and rows of the next day (their time is the longest)
	edge7: { metar: 'LPPT 111330Z 21014KT 4000 RA FEW010 SCT015 BKN020 OVC025 12/10 Q1004', taf: 'busy' },
	prob: {
		metar: 'LPPT 111330Z 21014KT 4000 RA BKN020 12/10 Q1004',
		taf: (t) => `TAF LPPT ${t.toFormat('ddHHmm')}Z ${t.toFormat('ddHH')}/${t.plus({ hours: 30 }).toFormat('ddHH')} 21012KT 9999 SCT030 `
			+ `PROB30 TEMPO ${t.plus({ hours: 3 }).toFormat('ddHH')}/${t.plus({ hours: 6 }).toFormat('ddHH')} 4000 +FZRASN FZFG VV000 `
			+ `PROB40 ${t.plus({ hours: 20 }).toFormat('ddHH')}/${t.plus({ hours: 24 }).toFormat('ddHH')} 3000 -RA BKN012 `
			+ `BECMG ${t.plus({ hours: 26 }).toFormat('ddHH')}/${t.plus({ hours: 28 }).toFormat('ddHH')} 24015KT 9999 SCT025`,
	},
	// the wind of Lisbon from the north-west (the figures near the north mark), five layers, and a long weather with a wind in a forecast row
	nw: { metar: 'LPPT 111330Z 33012KT 9999 FEW020 14/08 Q1018', taf: 'busy' },
	five: { metar: 'LPPT 111330Z 21012KT 9999 FEW008 SCT012 BKN020 BKN035 OVC080 12/08 Q1004', taf: 'busy' },
	longwx: {
		metar: 'LPPT 111330Z 22025KT 1200 +SHRASNGS BKN006CB 08/07 Q0995',
		taf: (t) => `TAF LPPT ${t.toFormat('ddHHmm')}Z ${t.toFormat('ddHH')}/${t.plus({ hours: 24 }).toFormat('ddHH')} 21012KT 9999 SCT030 `
			+ `PROB40 TEMPO ${t.plus({ hours: 2 }).toFormat('ddHH')}/${t.plus({ hours: 6 }).toFormat('ddHH')} 22025KT 1200 +SHRASNGS BKN006CB `
			+ `TEMPO ${t.plus({ hours: 7 }).toFormat('ddHH')}/${t.plus({ hours: 10 }).toFormat('ddHH')} 3000 +TSGRRA BKN010CB`,
	},
	// a wind along the runway (03/21): the arrow must not reach the numbers
	along: { metar: 'LPPT 111330Z 21028G42KT 9999 SCT030 15/09 Q1002', taf: null },
	calm: { metar: 'LPPT 111330Z VRB02KT CAVOK 22/08 Q1021 NOSIG', taf: null },
};
Object.entries(METAR_CASES).forEach(([name, sky]) => ['work mode', 'personal mode'].forEach((mode) => test(`METAR (${name}, ${mode}): no text or picture is on top of another`, async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	const meta = readMeta();
	const pi = piResponses(meta.time);
	const tafOf = sky?.taf === 'busy' ? METAR_CASES.busy.taf : sky?.taf;
	if (tafOf) {
		pi['/taf.json'] = { station: 'LPPT', raw: tafOf(DateTime.fromMillis(meta.time, { zone: 'utc' }).minus({ hours: 1 })), fetched: new Date(meta.time).toISOString() };
	}
	const routes = sky ? (p) => p.route('https://metar.vatsim.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: sky.metar })) : null;
	await page.setViewportSize({ width: 1920, height: 1080 });
	await openRotation(page, pi, ['metar'], mode === 'work mode' ? { 'settings-workMode-checkbox': 'true' } : { 'settings-wide-checkbox': 'true' }, routes);
	await expect(page.locator('#metar-html .metar-hero .badge .cat')).toHaveText(/^(VFR|MVFR|IFR|LIFR|—)$/);
	await page.waitForTimeout(1200);
	const clashes = await page.evaluate(() => {
		const root = document.querySelector('#metar-html .main.metar');
		// the things that are read or seen: elements with text of their own, the cloud drawings and labels, the badge, the bars and their marker
		const own = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
		const items = [...root.querySelectorAll('*')].filter((e) => !e.closest('[hidden]') && getComputedStyle(e).display !== 'none'
			&& (own(e) || e.matches('.puffs, .pill rect, .badge, .meter, .mark, .lane')));
		// a text is measured where its letters are (not the whole line box, which is as wide as the tile)
		const box = (e) => {
			if (!own(e)) return e.getBoundingClientRect();
			const range = document.createRange();
			range.selectNodeContents(e);
			// (the lines a clamped text hides are not seen)
			const frame = e.getBoundingClientRect();
			const clipped = getComputedStyle(e).overflow === 'hidden';
			const parts = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0 && !(clipped && r.bottom > frame.bottom + 1));
			const left = Math.min(...parts.map((r) => r.left));
			const right = Math.max(...parts.map((r) => r.right));
			const top = Math.min(...parts.map((r) => r.top));
			const bottom = Math.max(...parts.map((r) => r.bottom));
			return {
				left, right, top, bottom, width: right - left, height: bottom - top,
			};
		};
		const GRAPHIC = '.puffs, .pill rect, .mark, .lane';
		const rects = items.map((e) => ({ e, r: box(e) })).filter(({ r }) => r.width > 0 && r.height > 0);
		const label = (e) => `${`${e.closest('[class]')?.className?.baseVal ?? e.className}`.slice(0, 40)}:${(e.textContent || '').trim().slice(0, 24)}`;
		const out = [];
		rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => {
			// (a label and its own text are one thing)
			if (a.e.contains(b.e) || b.e.contains(a.e) || (a.e.closest('.pill') && a.e.closest('.pill') === b.e.closest('.pill'))) return;
			const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
			const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
			if (w > 1.5 && h > 1.5) out.push(`${label(a.e)} x ${label(b.e)} (${w.toFixed(1)} x ${h.toFixed(1)})`);
			// stacked things do not touch: their boxes have some air between them (the font boxes are taller than the letters, so a gap of 0 is already tight)
			else if (w > 2 && h > -0.5 && h <= 1.5 && (a.e.matches(GRAPHIC) || b.e.matches(GRAPHIC))) out.push(`${label(a.e)} / ${label(b.e)} touch (${(-h).toFixed(1)} px apart)`);
		}));
		// nothing runs out of its frame: the hero's last block ends inside the hero, and the tiles inside the screen
		const frame = (outer, inner) => {
			const o = root.querySelector(outer);
			const last = [...root.querySelectorAll(inner)].filter((e) => e.getClientRects().length).pop();
			if (o && last && last.getBoundingClientRect().bottom > o.getBoundingClientRect().bottom + 0.5) out.push(`${inner} runs out of ${outer}`);
		};
		frame('.metar-hero', '.metar-hero .hero-text > :not([hidden])');
		// the clouds stand on their own base line, and a thicker cover has no fewer clouds than a thinner one
		const drawnLayers = [...root.querySelectorAll('.sky .puffs')];
		drawnLayers.filter((g) => !g.dataset.merged).forEach((g) => {
			if (!g.querySelector('ellipse')) out.push(`${g.classList[1]} layer has no cloud`);
			const baseY = Number(g.previousElementSibling?.getAttribute('d')?.match(/^M[\d.]+ ([\d.]+)/)?.[1]);
			const bottom = Math.max(...[...g.querySelectorAll('ellipse')].map((e) => Number(e.getAttribute('cy')) + Number(e.getAttribute('ry'))));
			if (Math.abs(bottom - baseY) > 2) out.push(`${g.classList[1]} cloud is ${(baseY - bottom).toFixed(1)} units off its base line`);
		});
		// the arrow of the wind keeps 12 units from the runway numbers
		const wind = root.querySelector('.rwyview .wind');
		if (wind) {
			const [tx, ty, wx, wy] = wind.getAttribute('d').match(/-?[\d.]+/g).map(Number);
			root.querySelectorAll('.rwyview .number').forEach((n) => {
				const [nx, ny] = [Number(n.getAttribute('x')), Number(n.getAttribute('y')) - 5];
				const [dx, dy] = [wx - tx, wy - ty];
				const t = Math.max(0, Math.min(1, ((nx - tx) * dx + (ny - ty) * dy) / (dx * dx + dy * dy || 1)));
				if (Math.hypot(nx - (tx + t * dx), ny - (ty + t * dy)) < 12) out.push(`the wind arrow runs over the runway number ${n.textContent}`);
			});
		}
		// a forecast row whose weather was cut says so, and never ends on the intensity of a weather alone
		[...root.querySelectorAll('.period .text')].filter((e) => e.getClientRects().length).forEach((e) => {
			if (['hvy', 'light', 'sm'].includes(e.firstElementChild?.textContent)) out.push(`forecast row shows only an intensity: ${e.textContent}`);
		});
		// the "+N" of a forecast row is the number of its parts that are not shown whole
		[...root.querySelectorAll('.period .text')].filter((e) => e.getClientRects().length && e.parts).forEach((e) => {
			const kids = [...e.children];
			const marker = kids.find((c) => c.className === 'dropped');
			const shownParts = kids.filter((c) => c !== marker);
			const cut = shownParts[0]?.textContent !== e.parts[0];
			const expected = e.parts.length - shownParts.length + (cut ? 1 : 0);
			if (Number(marker?.textContent.replace('+', '') ?? 0) !== expected) out.push(`forecast row says ${marker?.textContent ?? 'nothing'} but ${expected} parts are not shown: ${e.textContent.slice(0, 40)}`);
			if (/[&\s]$/.test(shownParts[0]?.textContent ?? '')) out.push(`forecast weather ends on half a word: ${shownParts[0].textContent}`);
		});
		// the ceiling that makes a period IFR or LIFR is shown with it
		[...root.querySelectorAll('.period .text')].filter((e) => e.getClientRects().length && e.parts).forEach((e) => {
			const ceiling = e.parts.find((part) => /^(BKN|OVC|VV)/.test(part));
			if (ceiling && /^L?IFR$/.test(e.previousElementSibling?.textContent ?? '') && ![...e.children].some((c) => c.textContent === ceiling)) out.push(`${e.previousElementSibling.textContent} row hides its ceiling: ${e.textContent}`);
		});
		// the captions of one cloud chart are in one style (all with the unit, or none)
		const captions = [...root.querySelectorAll('.sky .pill text')].map((t) => t.textContent);
		if (new Set(captions.map((c) => / m( |$)/.test(c))).size > 1) out.push(`cloud captions in two styles: ${captions.join(' | ')}`);
		// the labels of the cloud chart have 5 screen px of air between them
		const pills = [...root.querySelectorAll('.sky .pill rect')].map((r) => r.getBoundingClientRect());
		pills.forEach((a, i) => {
			pills.slice(i + 1).forEach((b) => {
				const air = Math.max(a.top - b.bottom, b.top - a.bottom);
				if (air < 5 && Math.min(a.right, b.right) > Math.max(a.left, b.left)) out.push(`two cloud labels are ${air.toFixed(1)} px apart`);
			});
		});
		// the figures of the wind stay 10 screen px from the north mark
		const north = [...root.querySelectorAll('.rwyview .north, .rwyview .north-line')].map((n) => n.getBoundingClientRect());
		root.querySelectorAll('.rwyview .figure').forEach((f) => {
			const figureBox = f.getBoundingClientRect();
			north.forEach((n) => {
				const [gx, gy] = [Math.max(0, n.left - figureBox.right, figureBox.left - n.right), Math.max(0, n.top - figureBox.bottom, figureBox.top - n.bottom)];
				if (Math.hypot(gx, gy) < 10) out.push(`the wind figure "${f.textContent}" is ${Math.hypot(gx, gy).toFixed(1)} px from the north mark`);
			});
		});
		// a forecast row ends inside its box, and says so when it drops parts
		[...root.querySelectorAll('.period .text')].filter((e) => e.getClientRects().length).forEach((e) => {
			const edge = e.getBoundingClientRect().right;
			if ([...e.children].some((c) => c.getBoundingClientRect().right > edge + 0.5)) out.push(`forecast row runs out sideways: ${e.textContent.slice(0, 30)}`);
		});
		// nothing is cut: no value or sentence runs out of its box, and a forecast row shows at least its weather and its ceiling (what does not fit is the end: visibility, wind)
		[...root.querySelectorAll('.sub, .hero-weather, .value')].filter((e) => e.getClientRects().length && e.scrollWidth > e.clientWidth + 1)
			.forEach((e) => out.push(`${e.className}:${e.textContent.slice(0, 20)} is cut`));
		return out;
	});
	expect(clashes).toEqual([]);
})));

// loads the built site with the recorded answers and the made-up answers of the Pi (`pi`), with only the screens in `on` turned on
// (null: all of them); `extra`: other parameters of the address
const { workVersion } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const openRotation = async (page, pi, on, extra = {}, routes = null, time = null) => {
	const meta = readMeta();
	await page.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: TILE }));
	await page.route('http://127.0.0.1:8095/**', (route) => {
		const answer = pi[new URL(route.request().url()).pathname];
		if (!answer) return route.fulfill({ status: 404, body: '' });
		return route.fulfill({
			status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(answer),
		});
	});
	await page.routeFromHAR(HAR, { url: SITES, notFound: 'fallback' });
	// routes of one test, after the recording so that they win over it
	if (routes) await routes(page);
	await page.clock.install({ time: time ?? meta.time });
	await page.goto('./', { waitUntil: 'domcontentloaded' });
	const screens = await page.locator('#enabledDisplays input[type=checkbox]')
		.evaluateAll((inputs) => inputs.map((input) => input.id.replace(/-checkbox$/, '')));
	const params = new URLSearchParams();
	screens.forEach((screen) => params.set(`${screen}-checkbox`, String(!on || on.includes(screen))));
	params.set('latLonQuery', LOCATION.query);
	params.set('latLon', JSON.stringify(LOCATION.latLon));
	params.set('settings-airportIcao-text', LOCATION.airportIcao);
	params.set('settings-ipmaArea-select', LOCATION.ipmaArea);
	Object.entries(extra).forEach(([key, value]) => params.set(key, value));
	await page.goto(`./?${params}`, { waitUntil: 'domcontentloaded' });
	await page.waitForFunction(() => document.querySelector('.weather-display.show'), null, { timeout: 90_000 });
};

// within 3 hours of the start of a shift the aviation screens go round 2 times before the rotation moves on; further away, once
[[2, 2], [5, 1]].forEach(([hours, passes]) => {
	test(`the aviation screens go round ${passes} time(s) when the shift starts in ${hours} hours`, async ({ page, record }) => {
		test.skip(record, 'it does not ask the sites');
		test.setTimeout(240_000);
		const meta = readMeta();
		const pi = piResponses(meta.time);
		// the first day has one shift, starting `hours` hours after the page clock
		const start = DateTime.fromMillis(meta.time, { zone: 'Europe/Lisbon' }).plus({ hours });
		pi['/schedule.json'].days = [{
			date: start.toISODate(), code: 'M', start: start.toFormat('HH:mm'), end: start.plus({ hours: 8 }).toFormat('HH:mm'), off: false,
		}];
		// only the aviation screens and the News, so the rotation leaves the aviation block for a screen that is easy to see
		await openRotation(page, pi, ['work-schedule', 'metar', 'departures', 'cancellations', 'overhead', 'news']);
		// walk the rotation: count the times the Airport METAR is entered, until the News is shown
		let entered = 0;
		let last = null;
		for (let steps = 0; steps < 400; steps += 1) {
			// eslint-disable-next-line no-await-in-loop
			const shown = await shownScreen(page);
			if (shown === 'metar' && last !== 'metar') entered += 1;
			if (shown === 'news') break;
			last = shown;
			// eslint-disable-next-line no-await-in-loop
			await page.evaluate(() => document.querySelector('#NavigateNext').click());
			// eslint-disable-next-line no-await-in-loop
			await page.waitForTimeout(150);
		}
		expect(await shownScreen(page)).toBe('news');
		expect(entered).toBe(passes);
	});
});

// Today's Team comes after the Gates, also with a saved order made before it existed
test("Today's Team follows the Gates, also with an older saved order", async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	await openRotation(page, piResponses(readMeta().time), ['work-schedule', 'team-today', 'metar'], {
		'settings-workMode-checkbox': 'true', 'settings-screenOrder-text': 'work-schedule,metar',
	});
	const seen = [];
	for (let steps = 0; steps < 40 && seen.at(-1) !== 'metar'; steps += 1) {
		// eslint-disable-next-line no-await-in-loop
		const shown = await shownScreen(page);
		if (shown !== seen.at(-1)) seen.push(shown);
		// eslint-disable-next-line no-await-in-loop
		if (shown !== 'metar') await page.evaluate(() => document.querySelector('#NavigateNext').click());
		// eslint-disable-next-line no-await-in-loop
		await page.waitForTimeout(150);
	}
	// work mode: the Gates come back between the others
	expect(seen).toEqual(['work-schedule', 'team-today', 'work-schedule', 'metar']);
});

test('work mode: the Gates come back after every other screen', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await openRotation(page, piResponses(readMeta().time), ['work-schedule', 'departures', 'cancellations', 'news'], WORK);
	const seen = [];
	for (let steps = 0; steps < 150 && seen.length < 11; steps += 1) {
		// eslint-disable-next-line no-await-in-loop
		const shown = await shownScreen(page);
		if (shown !== seen.at(-1)) seen.push(shown);
		// eslint-disable-next-line no-await-in-loop
		await page.evaluate(() => document.querySelector('#NavigateNext').click());
		// eslint-disable-next-line no-await-in-loop
		await page.waitForTimeout(150);
	}
	const others = seen.filter((id) => id !== 'work-schedule');
	expect(seen.every((id, i) => (id === 'work-schedule') === (i % 2 === 0))).toBe(true);
	expect([...new Set(others)].sort()).toEqual(['cancellations', 'departures', 'news']);
});

// work mode (a break room): with every screen turned on, only the screens for it are shown, and of the Work Schedule only the Gates page, of everybody's gates
test('work mode shows only the work screens, News and the weather screens that are on', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(240_000);
	const pi = piResponses(readMeta().time);
	await openRotation(page, pi, null, { 'settings-workMode-checkbox': 'true', 'settings-debugMode-checkbox': 'true' });
	const seen = new Set();
	const titles = new Set();
	let radar = [];
	const radarTitles = new Set();
	for (let steps = 0; steps < 150; steps += 1) {
		// eslint-disable-next-line no-await-in-loop
		const shown = await shownScreen(page);
		seen.add(shown);
		// eslint-disable-next-line no-await-in-loop
		if (shown === 'overhead') {
			radarTitles.add(await page.locator('#overhead-html .header .title.dual .bottom').textContent());
			// eslint-disable-next-line no-await-in-loop
			radar = await page.locator('#overhead-html .overhead-lines .dist').allTextContents();
		}
		// eslint-disable-next-line no-await-in-loop
		if (shown === 'work-schedule') titles.add(await page.locator('#work-schedule-html .header .title.dual .bottom').textContent());
		// eslint-disable-next-line no-await-in-loop
		await page.evaluate(() => document.querySelector('#NavigateNext').click());
		// eslint-disable-next-line no-await-in-loop
		await page.waitForTimeout(100);
	}
	// the work screens are always there; the others can only be the weather screens and News (work-mode allowed list, utils/work-mode.mjs)
	const allowed = ['work-schedule', 'team-today', 'departures', 'cancellations', 'disruptions', 'overhead', 'metar', 'flyover', 'metro', 'news', 'hazards', 'current-weather', 'hourly-graph',
		'travel', 'regional-forecast', 'extended-forecast', 'almanac', 'radar', 'pollen'];
	expect(['cancellations', 'departures', 'extended-forecast', 'metar', 'overhead', 'work-schedule'].every((screen) => seen.has(screen))).toBe(true);
	expect([...seen].every((screen) => allowed.includes(screen))).toBe(true);
	expect([...titles].every((title) => title && !/^(All|Next)/.test(title))).toBe(true); // work mode: just the day ("Today"), not "All Gates Today"
	// the logo of work mode (images/workmode-logo.png, which the build gives a new name) instead of the Sky Paddock logo
	expect(await page.locator('.weather-display.show .header .logo img').evaluate((img) => getComputedStyle(img).content)).toMatch(/workmode-logo/);
	// work mode forces the widescreen page (and the scaling follows it), whatever the Widescreen setting says
	await expect(page.locator('#divTwc')).toHaveClass(/\bwide\b/);
	expect(await page.locator('#container').evaluate((c) => c.getBoundingClientRect().right <= window.innerWidth + 1)).toBe(true);
	// the TV's overscan: the header's text (logo, title, clock) stays at least 25 px from the sides of the 854 px canvas
	const edges = await page.locator('.weather-display.show .header .date-time, .weather-display.show .header .logo img').evaluateAll((els) => {
		const box = document.querySelector('#container').getBoundingClientRect();
		const k = box.width / 854;
		return els.map((e) => [(e.getBoundingClientRect().left - box.left) / k, (box.right - e.getBoundingClientRect().right) / k]);
	});
	edges.forEach(([left, right]) => { expect(left).toBeGreaterThan(25); expect(right).toBeGreaterThan(25); });
	// the screens that are not shown (height 0) stay clipped: a header that goes out of the 640 px box must not paint over the shown screen
	const unclipped = await page.locator('.weather-display:not(.show)').evaluateAll((els) => els.filter((e) => getComputedStyle(e).overflow !== 'hidden').length);
	expect(unclipped).toBe(0);
	// the star of a gate with the owner and a colleague together (the Pi marks it, also on the gates of everybody) is never drawn in work mode
	await expect(page.locator('#work-schedule-html .assign-gate .star')).toHaveCount(0);
	// ... and the owner is not put first, nor in capitals (the names as the Pi sends them)
	const names = await page.locator('#work-schedule-html .assign-gate:has(.number:text("LX2067")) .crew > div').allTextContents();
	expect(names).toEqual(['Lia F|Nuno P']); // work mode: all the names of a gate on one line (the wide rows)
	// Debug mode: the dot of the network connection is green, and red when the browser goes offline
	await expect(page.locator('#version-mark .net.on')).toHaveCount(1);
	await page.context().setOffline(true);
	await expect(page.locator('#version-mark .net.on')).toHaveCount(0);
	await page.context().setOffline(false);
	await expect(page.locator('#version-mark .net.on')).toHaveCount(1);
	// the Overhead is the radar page only, measured from the airport of the settings (not from home): the distances are those from the airport
	expect([...radarTitles]).toEqual(['Within 50 km', 'LIS Ground']);
	const airport = pi['/airport.json'];
	const km = (a, b) => {
		const rad = (d) => (d * Math.PI) / 180;
		const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
		return 2 * 6371 * Math.asin(Math.sqrt(h));
	};
	const expected = pi['/overhead.json'].aircraft.filter((ac) => !ac.ground).map((ac) => km(airport, ac)).filter((d) => d <= 50).map((d) => String(Math.round(d)))
		.sort();
	expect(radar.sort()).toEqual(expected);
});

// work mode: the notice that the Gates list is only information is in the bottom line while the Gates page is on, whole, and on no other screen
test('work mode: the Gates notice is in the bottom line on the Gates page only', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	const notice = page.locator('.weather-display.show .scroll .fixed .text-layer.notice:not(.exit)');
	await openRotation(page, piResponses(readMeta().time), ['metar'], { 'settings-workMode-checkbox': 'true' });
	await page.waitForTimeout(6000);
	await expect(notice).toHaveCount(0);
	await openRotation(page, piResponses(readMeta().time), ['work-schedule'], { 'settings-workMode-checkbox': 'true' });
	// as soon as the Gates page is shown (a check twice a second), not at the next step of the bottom line
	await expect(notice).toHaveCount(1, { timeout: 2000 });
	await expect(notice).toHaveText('Information only. Changes may occur.Confirm with the duty supervisor.');
});

// the track playing on the Pi is one of the lines that go round in the bottom line, with the Now Playing: label
test('the bottom line shows the track playing on the Pi', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await openRotation(page, piResponses(readMeta().time), ['metar']);
	const music = page.locator('.weather-display.show .scroll .fixed .text-layer.news:not(.exit)');
	let shown = '';
	for (let i = 0; i < 40 && !shown.includes('Departure Lounge'); i += 1) {
		await page.clock.runFor(4000);
		await page.waitForTimeout(100);
		shown = (await music.allTextContents()).join('');
	}
	expect(shown).toBe('Now Playing: Departure Lounge, 89F');
});

// work mode: the METAR screen (a hero with the compass, the category and the wind, and tiles) stays inside the margins of the TV overscan
[['work mode', { 'settings-workMode-checkbox': 'true' }], ['personal mode', { 'settings-wide-checkbox': 'true' }]].forEach(([mode, settings]) => test(`${mode}: the METAR hero and tiles are whole and 30 px in from the sides`, async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await openRotation(page, piResponses(readMeta().time), ['metar'], settings);
	await expect(page.locator('#metar-html .metar-hero .badge .cat')).toHaveText(/^(VFR|MVFR|IFR|LIFR|—)$/);
	const canvas = await page.locator('#container').boundingBox();
	// the canvas is 854 units wide: 30 units are this many pixels
	const margin = (canvas.width / 854) * 29;
	const unit = canvas.width / 854;
	const main = await page.locator('#metar-html .main.metar').boundingBox();
	const boxes = await Promise.all(['.metar-hero', '.tile.temperature', '.tile.pressure', '.tile.humidity', '.tile.visibility', '.tile.clouds']
		.map((selector) => page.locator(`#metar-html ${selector}`).boundingBox()));
	boxes.forEach((box) => {
		expect(box.x - canvas.x, 'left margin').toBeGreaterThanOrEqual(margin);
		expect(canvas.x + canvas.width - (box.x + box.width), 'right margin').toBeGreaterThanOrEqual(margin);
		// and clear of the header band above and of the bottom line below
		expect(box.y - main.y, 'top gap').toBeGreaterThanOrEqual(unit * 7);
		expect(main.y + main.height - (box.y + box.height), 'bottom gap').toBeGreaterThanOrEqual(unit * 7);
	});
	// without a runway plan the compass is drawn, and it has its styles (an SVG shape without them is a black disc)
	if (await page.locator('#metar-html .compass').isVisible()) {
		expect(await page.locator('#metar-html .compass .ring').evaluate((e) => getComputedStyle(e).fill)).not.toBe('rgb(0, 0, 0)');
	}
	// the marker of the visibility scale is on the scale
	const track = await page.locator('#metar-html .vis-scale .track').boundingBox();
	const mark = await page.locator('#metar-html .vis-scale .mark').boundingBox();
	expect(mark.x).toBeGreaterThanOrEqual(track.x - 3);
	expect(mark.x + mark.width).toBeLessThanOrEqual(track.x + track.width + 3);
}));

// the version mark: the site's number, or in work mode the one of the work screen (a beta)
test('the version mark says the work version (package.json) in work mode and the site version outside it', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	const mark = page.locator('#version-mark .version');
	await openRotation(page, piResponses(readMeta().time), ['metar'], { 'settings-debugMode-checkbox': 'true' });
	expect(await mark.evaluate((e) => e.innerText)).toMatch(/^v\d+\.\d+\.\d+ /);
	await openRotation(page, piResponses(readMeta().time), ['metar'], { 'settings-debugMode-checkbox': 'true', 'settings-workMode-checkbox': 'true' });
	expect(await mark.evaluate((e) => e.innerText)).toMatch(new RegExp(`^W${workVersion.replaceAll('.', '\\.')} beta `));
});

// outside work mode the star of the gate of the owner with a colleague (the Pi marks it) is drawn on the Gates page
// the supervisors and the update time are only on the Gates page: on Next 7 Days the bar is empty (it kept what the Gates page had put in it, over the last day)
test('Work Schedule: the bar is empty on the Next 7 Days page and has the supervisors on the Gates page', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await openRotation(page, piResponses(readMeta().time), ['work-schedule']);
	const barText = () => page.evaluate(() => document.querySelector('#work-schedule-html .source-footer .sources').textContent.trim());
	const pageShown = () => page.evaluate(() => [...document.querySelectorAll('#work-schedule-html .schedule-page')].find((e) => getComputedStyle(e).display !== 'none')?.classList[1]);
	// a whole turn of the pages and a second one, in which the bar still has the text of the Gates page
	const seen = [];
	for (let steps = 0; steps < 9; steps += 1) {
		// eslint-disable-next-line no-await-in-loop
		seen.push([await pageShown(), await barText()]);
		// eslint-disable-next-line no-await-in-loop
		await page.evaluate(() => document.querySelector('#NavigateNext').click());
		// eslint-disable-next-line no-await-in-loop
		await page.waitForTimeout(300);
	}
	expect(seen.filter(([name]) => name === 'assignments').some(([, text]) => /Updated|SPV/.test(text))).toBe(true);
	expect(seen.filter(([name]) => name !== 'assignments').map(([, text]) => text)).toEqual(seen.filter(([name]) => name !== 'assignments').map(() => ''));
});

test('Gates: an ETA of the evening before is marked (-1) and has no countdown', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await openRotation(page, piResponses(readMeta().time), ['work-schedule']);
	for (let steps = 0; steps < 20; steps += 1) {
		// eslint-disable-next-line no-await-in-loop
		const title = await page.locator('#work-schedule-html .header .title.dual .bottom').textContent();
		if (title.includes('Gates')) break;
		// eslint-disable-next-line no-await-in-loop
		await page.evaluate(() => document.querySelector('#NavigateNext').click());
		// eslint-disable-next-line no-await-in-loop
		await page.waitForTimeout(200);
	}
	const etas = await page.locator('#work-schedule-html .assign-lines .etas').evaluateAll((els) => els.map((e) => [e.firstChild?.textContent, !!e.querySelector('.left')]));
	expect(etas.find(([text]) => text === '22:41 (-1)')).toEqual(['22:41 (-1)', false]);
	expect(etas.some(([, countdown]) => countdown)).toBe(true);
});

test('Overhead Ground: a flight put on its stand by the schedule is drawn dimmer, with its flight number', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await openRotation(page, piResponses(readMeta().time), ['overhead']);
	for (let steps = 0; steps < 12; steps += 1) {
		// eslint-disable-next-line no-await-in-loop
		if ((await page.locator('#overhead-html .header .title.dual .bottom').textContent()).includes('Ground')) break;
		// eslint-disable-next-line no-await-in-loop
		await page.evaluate(() => document.querySelector('#NavigateNext').click());
		// eslint-disable-next-line no-await-in-loop
		await page.waitForTimeout(200);
	}
	await expect(page.locator('#overhead-html .plan-targets .target.parked.scheduled .label')).toContainText('LH1785');
	expect(await page.locator('#overhead-html .group-list .row').allTextContents()).toEqual(expect.arrayContaining([expect.stringContaining('LH1785')]));
});

// a full apron: every aircraft has its box, none over another or over an aircraft, the far ones joined by a line
['work', 'normal'].forEach((mode) => test(`Overhead Ground (${mode} mode): aircraft side by side, no box covers another`, async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	const pi = piResponses(readMeta().time);
	const data = pi['/overhead.json'];
	const stands = data.airport.stands.slice(0, 3);
	const near = ['DLH1AB', 'CLH2CD', 'SWR3EF', 'AUA4GH', 'TAP5IJ', 'RYR6KL', 'EZY7MN', 'VLG8OP', 'BAW9QR'].map((callsign, i) => ({
		callsign,
		flight: `${['LH', 'LH', 'LX', 'OS', 'TP', 'FR', 'U2', 'VY', 'BA'][i]}${1000 + i}`,
		ground: true,
		gs: 0,
		track: 90,
		lat: stands[i % stands.length][1] + Math.floor(i / 3) * 0.0003,
		lon: stands[i % stands.length][2] + (i % 2) * 0.0003,
	}));
	data.aircraft = [...data.aircraft, ...near];
	await openRotation(page, pi, ['overhead'], mode === 'work' ? WORK : PERSONAL_TV);
	for (let steps = 0; steps < 12; steps += 1) {
		// eslint-disable-next-line no-await-in-loop
		if ((await page.locator('#overhead-html .header .title.dual .bottom').textContent()).includes('Ground')) break;
		// eslint-disable-next-line no-await-in-loop
		await page.evaluate(() => document.querySelector('#NavigateNext').click());
		// eslint-disable-next-line no-await-in-loop
		await page.waitForTimeout(200);
	}
	const found = await page.evaluate(() => {
		const plan = document.querySelector('#overhead-html .overhead-page.ground');
		const boxes = [...plan.querySelectorAll('.target .label')].map((e) => e.getBoundingClientRect());
		const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
		const list = plan.querySelector('.group-list').getBoundingClientRect();
		return {
			boxes: boxes.length,
			targets: plan.querySelectorAll('.target').length,
			over: boxes.filter((a, i) => boxes.some((b, j) => i !== j && hit(a, b)) || (list.width && hit(a, list))).length,
			lines: plan.querySelectorAll('.leader').length > 0,
			cut: [...plan.querySelectorAll('.label > div')].filter((e) => e.scrollWidth > e.clientWidth).length,
		};
	});
	expect(found).toEqual({
		boxes: found.targets, targets: found.targets, over: 0, lines: true, cut: 0,
	});
	expect(found.targets).toBeGreaterThanOrEqual(9);
	if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-ground-${mode}.png` });
}));

test('the star of a gate is drawn on the Gates page outside work mode', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await openRotation(page, piResponses(readMeta().time), ['work-schedule']);
	for (let steps = 0; steps < 20; steps += 1) {
		// eslint-disable-next-line no-await-in-loop
		const title = await page.locator('#work-schedule-html .header .title.dual .bottom').textContent();
		if (title.includes('Gates')) break;
		// eslint-disable-next-line no-await-in-loop
		await page.evaluate(() => document.querySelector('#NavigateNext').click());
		// eslint-disable-next-line no-await-in-loop
		await page.waitForTimeout(200);
	}
	await expect(page.locator('#work-schedule-html .assign-gate .star')).toHaveCount(1);
	// the owner is first on his gate and in capitals; the others are written as before
	const names = await page.locator('#work-schedule-html .assign-gate:has(.number:text("LX2067")) .crew > div').allTextContents();
	expect(names).toEqual(['NUNO P', 'Lia F']);
});

// the owner's settings are not on the settings page (only the TV address sets them), but the address still reaches them:
// the Pi's music service looks for Music from the Smooth FM radio there (that one is on the page, off by default)
test('the owner settings are not shown but are read from the address', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	await page.goto('./?settings-musicStream-checkbox=true', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('#settings-musicStream-checkbox')).toHaveCount(1);
	await expect(page.locator('#settings-workMode-checkbox')).toHaveCount(0);
	await expect(page.locator('#settings-debugMode-checkbox')).toHaveCount(0);
	await expect(page.locator('#settings-personalSchedule-select')).toHaveCount(0);
	// only the weather screens are listed, but the page still builds the address from the checkboxes of all of them
	await Promise.all(['departures', 'f1-grid', 'news'].map(async (id) => {
		await expect(page.locator(`#${id}-checkbox`)).toBeHidden();
		await expect(page.locator(`#${id}-checkbox`)).toHaveCount(1);
	}));
	await Promise.all(['hourly', 'radar', 'metar'].map((id) => expect(page.locator(`#${id}-checkbox`)).toBeVisible()));
	const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('Settings')).musicStream);
	expect(stored).toBe(true);
});

// the owner can change the rotation order with settings-screenOrder-text; the screens left out follow in the default order
test('the order of the screens follows the address', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	await page.goto('./?settings-screenOrder-text=radar,hourly', { waitUntil: 'domcontentloaded' });
	const ids = await page.locator('#enabledDisplays input[type=checkbox]').evaluateAll((boxes) => boxes.map((b) => b.id.replace('-checkbox', '')));
	expect(ids.slice(0, 3)).toEqual(['radar', 'hourly', 'hazards']);
});

// the rotation starts on the first screen of the order, even when the weather loads before it
test('the rotation starts on the first screen of the order', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await openRotation(page, piResponses(readMeta().time), ['work-schedule', 'current-weather', 'hourly'], { 'settings-screenOrder-text': 'work-schedule,hazards,current-weather,hourly' });
	expect(await shownScreen(page)).toBe('work-schedule');
});

// with Personal Gates off every name is like any other: no capitals, no colour, no first place
test('no name is highlighted on the Gates page with Personal Gates off', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await openRotation(page, piResponses(readMeta().time), ['work-schedule'], { 'settings-personalGates-select': '1.00' });
	for (let steps = 0; steps < 20; steps += 1) {
		// eslint-disable-next-line no-await-in-loop
		const title = await page.locator('#work-schedule-html .header .title.dual .bottom').textContent();
		if (title.includes('Gates')) break;
		// eslint-disable-next-line no-await-in-loop
		await page.evaluate(() => document.querySelector('#NavigateNext').click());
		// eslint-disable-next-line no-await-in-loop
		await page.waitForTimeout(200);
	}
	await expect(page.locator('#work-schedule-html .assign-gate')).not.toHaveCount(0);
	await expect(page.locator('#work-schedule-html .crew .me, #work-schedule-html .crew .partner')).toHaveCount(0);
	const names = await page.locator('#work-schedule-html .crew').allTextContents();
	expect(names.join(' ')).not.toMatch(/NUNO P/);
});

// Hourly Forecast: the headings (TEMP, LIKE, WIND) are not in the box that scrolls and do not move with it (a sticky heading trembled on the Pi)
test('the Hourly Forecast headings stay where they are while the list scrolls', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await openRotation(page, piResponses(readMeta().time), ['hourly'], {});
	const main = page.locator('#hourly-html .main.hourly');
	const heads = page.locator('#hourly-html .hourly-headers');
	await expect(heads).toBeVisible();
	expect(await heads.evaluate((e) => !e.closest('.main'))).toBe(true);
	const tops = [];
	await [0, 7, 31, 100, 180].reduce(async (done, y) => {
		await done;
		await main.evaluate((e, to) => { e.scrollTo(0, to); }, y);
		tops.push(await heads.evaluate((e) => e.getBoundingClientRect().top));
	}, Promise.resolve());
	expect(new Set(tops).size).toBe(1);
	// the first row starts under the headings
	await main.evaluate((e) => { e.scrollTo(0, 0); });
	const [headBottom, rowTop] = await page.evaluate(() => [document.querySelector('#hourly-html .hourly-headers').getBoundingClientRect().bottom, document.querySelector('#hourly-html .hourly-row:not(.template)').getBoundingClientRect().top]);
	expect(rowTop).toBeGreaterThanOrEqual(headBottom - 0.5);
});

// Christmas snow: flakes fall in normal mode (they move), and in work mode they are not shown
test('the Christmas snow falls in normal mode and is hidden in work mode', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	await openRotation(page, piResponses(readMeta().time), ['metar'], { 'settings-christmas-select': '2.00' });
	const flake = page.locator('#christmas .flakes i').first();
	await expect(flake).toBeVisible();
	// three layers; the snow adds at most 140 elements, runs at most 140 animations and animates only transform, opacity and rotate
	expect(await page.locator('#christmas .flakes .layer').count()).toBe(3);
	expect(await page.locator('#christmas .flakes *').count()).toBeLessThanOrEqual(140);
	const motion = await page.evaluate(() => {
		const running = document.getAnimations().filter((a) => a.effect?.target?.closest?.('#christmas'));
		const keys = new Set();
		const fallOpacity = new Set();
		running.forEach((a) => a.effect.getKeyframes().forEach((k) => {
			Object.keys(k).forEach((key) => keys.add(key));
			if (k.opacity !== undefined && a.animationName === 'snow-fall') fallOpacity.add(String(k.opacity));
		}));
		// the opacity a flake reaches at the top of its fall: the variable --o of the flake
		const dots = [...document.querySelectorAll('#christmas .flakes i')].map((e) => Number(e.style.getPropertyValue('--o')));
		return {
			count: running.length, keys: [...keys], dots, fallOpacity: [...fallOpacity],
		};
	});
	expect(motion.count).toBeLessThanOrEqual(140);
	motion.keys.filter((key) => !['offset', 'easing', 'composite', 'computedOffset'].includes(key))
		.forEach((key) => expect(['transform', 'opacity', 'rotate']).toContain(key));
	// the fall fades between 0 and the flake's own opacity, which is a real opacity (more than 0, at most 1)
	expect(motion.fallOpacity.length).toBeGreaterThan(1);
	motion.fallOpacity.forEach((value) => expect(Number(value)).toBeLessThanOrEqual(1));
	expect(Math.min(...motion.dots)).toBeGreaterThan(0);
	// the near flakes (the big ones) are at most 60 % opaque, and the header and the bottom text lie over the whole overlay
	expect(await page.evaluate(() => Math.max(...[...document.querySelectorAll('#christmas .near i')].map((e) => Number(e.style.getPropertyValue('--o')))))).toBeLessThanOrEqual(0.6);
	expect(await page.evaluate(() => {
		const z = (el) => Number.parseInt(getComputedStyle(el).zIndex, 10);
		return Math.min(...['.header', '.scroll'].map((q) => z(document.querySelector(`.weather-display ${q}`)))) > z(document.querySelector('#christmas'));
	})).toBe(true);
	// the setting Falling Snow turns the snow off and leaves the lights and the pile
	await openRotation(page, piResponses(readMeta().time), ['metar'], { 'settings-christmas-select': '2.00', 'settings-snow-checkbox': 'false' });
	await expect(page.locator('#christmas .flakes')).toBeHidden();
	await expect(page.locator('#christmas .lights')).toBeVisible();
	// the warnings screen has no decorations
	await openRotation(page, piResponses(readMeta().time), ['hazards'], { 'settings-christmas-select': '2.00' });
	await expect(page.locator('#christmas')).toBeHidden();
	await openRotation(page, piResponses(readMeta().time), ['metar'], { 'settings-christmas-select': '2.00', 'settings-workMode-checkbox': 'true' });
	await expect(page.locator('#christmas .flakes')).toBeHidden();
});

// Debug mode: the text in the corner (version, network dot, track) lies over every other layer, with the Christmas pictures on
test('the debug text is over every other layer', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	await openRotation(page, piResponses(readMeta().time), ['metar'], {
		'settings-debugMode-checkbox': 'true', 'settings-christmas-select': '2.00', 'settings-scanLines-checkbox': 'true', 'settings-vignette-checkbox': 'true',
	});
	await expect(page.locator('#divTwc.christmas')).toHaveCount(1);
	const layers = await page.evaluate(() => {
		const z = (el, pseudo) => Number.parseInt(getComputedStyle(el, pseudo).zIndex, 10);
		const mine = z(document.querySelector('#version-mark'));
		const others = [];
		document.querySelectorAll('#divTwc *, #divTwc').forEach((el) => {
			['', '::before', '::after'].forEach((pseudo) => {
				const value = z(el, pseudo);
				if (el.id !== 'version-mark' && !el.closest('#version-mark') && value >= mine) others.push(`${el.id || el.className || el.tagName}${pseudo}:${value}`);
			});
		});
		return { mine, others };
	});
	expect(layers.mine).toBeGreaterThan(40);
	expect(layers.others).toEqual([]);
});

// the rule of the aviation screens: where yellow would be used it is orange (#ffad00, $av-yellow in _aviation-theme.scss)
test('the aviation screens use no yellow', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(180_000);
	await openRotation(page, piResponses(readMeta().time), ['work-schedule', 'metar', 'departures', 'cancellations', 'overhead']);
	const found = {};
	for (let steps = 0; steps < 60; steps += 1) {
		// eslint-disable-next-line no-await-in-loop
		const r = await page.evaluate(() => {
			const out = [];
			document.querySelectorAll('.weather-display.show *').forEach((el) => {
				const c = getComputedStyle(el).color;
				if (c === 'rgb(255, 255, 0)' || c === 'rgb(255, 233, 122)') out.push(`${el.closest('.weather-display').id}:${el.className || el.tagName}:${(el.textContent || '').trim().slice(0, 15)}`);
			});
			return out;
		});
		r.forEach((x) => { found[x] = true; });
		// eslint-disable-next-line no-await-in-loop
		await page.evaluate(() => document.querySelector('#NavigateNext').click());
		// eslint-disable-next-line no-await-in-loop
		await page.waitForTimeout(150);
	}
	expect(Object.keys(found)).toEqual([]);
});

// the Gates rows stop above the bottom bar: the dark of the rows fills the rest, so the lighter page behind does not show as a strip over the progress bar
test('Gates: no light strip over the progress bar', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1920, height: 1080 });
	await openRotation(page, piResponses(readMeta().time), ['work-schedule'], { 'settings-workMode-checkbox': 'true', 'settings-wide-checkbox': 'true', kiosk: 'true' });
	const colour = await page.evaluate(() => getComputedStyle(document.querySelector('#work-schedule-html .main.work-schedule')).backgroundColor);
	expect(colour).toBe('rgb(2, 11, 46)');
});

// the cloud chart fills its tile (the box is the tile less the label row and the padding), whatever the browser makes of percentages in the flex column:
// on the Raspy3 it was once 23 px wide and the chart spilled out of it
test('METAR: the cloud chart box fills its tile', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1920, height: 1080 });
	await openRotation(page, piResponses(readMeta().time), ['metar'], { 'settings-workMode-checkbox': 'true', 'settings-wide-checkbox': 'true', kiosk: 'true' });
	await page.waitForTimeout(1200);
	const gap = await page.evaluate(() => {
		const tile = document.querySelector('#metar-html .tile.clouds').getBoundingClientRect();
		const sky = document.querySelector('#metar-html .tile.clouds .sky').getBoundingClientRect();
		return {
			left: sky.left - tile.left, right: tile.right - sky.right, top: sky.top - tile.top, bottom: tile.bottom - sky.bottom, h: sky.height, wide: sky.width / tile.width,
		};
	});
	expect(gap.wide).toBeGreaterThan(0.8);
	console.log(JSON.stringify(gap));
});

// nothing on top of anything, on every aviation screen and the News, in both modes, on every page: the boxes of the letters (the line box less the room the font
// keeps above and below the letters) and of the pictures of a screen do not overlap; the header (the clock, the two lines of the title) is a design of its own
['work', 'personal'].forEach((mode) => ['work-schedule', 'team-today', 'departures', 'cancellations', 'overhead', 'news', 'birthday', 'metro'].filter((id) => mode === 'work' || id !== 'birthday').forEach((id) => {
	test(`${id} (${mode}): no text or picture is on top of another, on any page`, async ({ page, record }) => {
		test.skip(record, 'it does not ask the sites');
		test.setTimeout(180_000);
		await page.setViewportSize({ width: 1920, height: 1080 });
		const pi = piResponses(readMeta().time);
		// the Birthday screen only shows on a day with a birthday: two people (the names are made up)
		if (id === 'birthday') pi['/schedule.json'].days[0].birthdays = BIRTHDAYS.two;
		await openRotation(page, pi, [id], { 'settings-wide-checkbox': 'true', kiosk: 'true', ...(mode === 'work' ? { 'settings-workMode-checkbox': 'true' } : {}) });
		await page.waitForTimeout(1500);
		const found = [];
		for (let step = 0; step < 4; step += 1) {
			// eslint-disable-next-line no-await-in-loop
			found.push(...await page.evaluate(() => {
				const shown = document.querySelector('.weather-display.show .main');
				const own = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
				const seen = (e) => {
					for (let n = e; n && n !== shown.parentElement; n = n.parentElement) {
						const s = getComputedStyle(n);
						if (n.hidden || s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
					}
					return true;
				};
				const items = [...shown.querySelectorAll('*')].filter((e) => !e.closest('svg') && !e.closest('.date-time, .header .title') && seen(e) && (own(e) || e.matches('img:not(.leaflet-tile)')));
				const box = (e) => {
					if (!own(e)) return e.getBoundingClientRect();
					const range = document.createRange();
					range.selectNodeContents(e);
					const parts = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
					if (!parts.length) return null;
					const [left, right] = [Math.min(...parts.map((r) => r.left)), Math.max(...parts.map((r) => r.right))];
					const [top, bottom] = [Math.min(...parts.map((r) => r.top)), Math.max(...parts.map((r) => r.bottom))];
					const room = (bottom - top) * 0.15;
					return {
						left, right, top: top + room, bottom: bottom - room,
					};
				};
				const cut = (e, r) => {
					const out = { ...r };
					for (let n = e.parentElement; n && n !== shown.parentElement; n = n.parentElement) {
						if (getComputedStyle(n).overflow !== 'visible') {
							const b = n.getBoundingClientRect();
							out.left = Math.max(out.left, b.left);
							out.right = Math.min(out.right, b.right);
							out.top = Math.max(out.top, b.top);
							out.bottom = Math.min(out.bottom, b.bottom);
						}
					}
					return out;
				};
				const rects = items.map((e) => ({ e, r: box(e) })).filter(({ r }) => r).map(({ e, r }) => ({ e, r: cut(e, r) })).filter(({ r }) => r.right - r.left > 1 && r.bottom - r.top > 1);
				const label = (e) => `${`${e.className?.baseVal ?? e.className ?? ''}`.slice(0, 24)}:${(e.textContent || '').trim().slice(0, 20)}`;
				const out = [];
				rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => {
					if (a.e.contains(b.e) || b.e.contains(a.e)) return;
					const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
					const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
					if (w > 1.5 && h > 1.5) out.push(`${label(a.e)} x ${label(b.e)} (${w.toFixed(0)} x ${h.toFixed(0)})`);
				}));
				return out;
			}));
			// eslint-disable-next-line no-await-in-loop
			await page.evaluate(() => document.querySelector('#NavigateNext').click());
			// eslint-disable-next-line no-await-in-loop
			await page.waitForTimeout(500);
		}
		expect([...new Set(found)]).toEqual([]);
	});
}));

// Today's Team (work mode only): the team of the day from the Pi (invented names)
// both widths: 854 px in work mode, 640 px outside it
['work', 'normal'].forEach((mode) => test(`Today's Team (${mode} mode): a column per shift, own hours and the supervisor, nothing cut`, async ({ page }) => {
	const pi = piResponses(readMeta().time);
	// the biggest day in two years: 27 people, one shift with 14 (split in two)
	const usual = pi['/schedule.json'].days[0].team.map((p) => ({ ...p, code: p.start === '03:30' ? 'CM8' : 'CV8' }));
	const crowd = Array.from({ length: 9 }, (_, i) => ({
		name: `Extra ${i}`, code: i ? 'CM8' : 'OM8', start: '03:30', end: '11:30', own: null, spv: false,
	}));
	const long = [['10:00', '16:00', 'Guilherme'], ['12:00', '20:00', 'B. Quental'], ['12:15', '20:15', 'Conceicao']].map(([start, end, name]) => ({
		name, code: 'CN8', start, end, own: null, spv: true,
	}));
	// Ops with other hours than the check-in column they join
	const ops = {
		name: 'Valdemar', code: 'OM8', start: '04:30', end: '12:30', own: null, spv: false,
	};
	pi['/schedule.json'].days[0].team = [...usual, ...crowd, ...long, ops];
	await openRotation(page, pi, ['team-today'], mode === 'work' ? WORK : PERSONAL_TV);
	expect(await shownScreen(page)).toBe('team-today');
	const shown = await page.evaluate(() => {
		const screen = document.querySelector('#team-today-html');
		const main = screen.querySelector('.main').getBoundingClientRect();
		const summary = screen.querySelector('.team-summary').getBoundingClientRect();
		return {
			heads: [...screen.querySelectorAll('.head .start')].map((e) => e.textContent),
			people: screen.querySelectorAll('.person').length,
			total: screen.querySelector('.in').textContent,
			own: screen.querySelector('.person.own:not(.ops) i').textContent,
			ops: [...screen.querySelectorAll('.person.ops')].map((e) => e.textContent).sort(),
			spv: screen.querySelector('.person.spv span').textContent,
			key: [...screen.querySelectorAll('.team-summary > span')].filter((e) => e.offsetParent && e.getBoundingClientRect().right <= main.right && e.getBoundingClientRect().left >= main.left).length,
			// every column as wide as the others (the split one twice)
			widths: (() => { const all = [...screen.querySelectorAll('.team-column')].map((e) => e.getBoundingClientRect().width / (e.classList.contains('crowded') ? 2 : 1)); return Math.max(...all) - Math.min(...all) < 4; })(),
			sizes: new Set([...screen.querySelectorAll('.people:not(.split)')].map((e) => e.style.fontSize)).size,
			// the hours of one heading do not run into the next column
			wideHeads: [...screen.querySelectorAll('.head > div')].filter((e) => e.scrollWidth > e.clientWidth).length,
			cut: [...screen.querySelectorAll('.person')].filter((e) => {
				const box = e.getBoundingClientRect();
				return box.bottom > summary.top || box.left < main.left || box.right > main.right || e.firstChild.scrollWidth > e.clientWidth;
			}).length,
		};
	});
	expect(shown).toEqual({
		key: 5, ops: ['Extra 0', 'Valdemar4:30'], heads: ['CM8', 'CV8', 'CV8', 'CN8', 'CV8', 'CN8', 'CN8'], people: 31, total: '31', own: '9h', spv: 'Baltasar', widths: true, sizes: 1, wideHeads: 0, cut: 0,
	});
	// the sky of a heading follows the shift code
	await expect(page.locator('#team-today-html .team-column').first()).toHaveClass(/sky-night/);
	await expect(page.locator('#team-today-html .team-column').nth(1)).toHaveClass(/sky-day/);
	if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${mode}.png` });
}));

// once the last flight of the day has left: tomorrow's team, with nobody marked as on shift
// a usual big shift (9 more) and one bigger than any day so far (25 more): all above the legend
[['work', 9], ['work', 25], ['normal', 9]].forEach(([mode, more]) => test(`Today's Team shows tomorrow's team after the last flight (${mode} mode, ${more} more in one shift)`, async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	const pi = piResponses(readMeta().time);
	const [today, tomorrow] = pi['/schedule.json'].days;
	today.allGates = [{ dests: ['MUC'], with: [], flights: [{ time: '00:00' }] }];
	const big = Array.from({ length: more }, (_, i) => ({
		name: `Extra ${i}`, code: 'CM8', start: '03:30', end: '11:30', own: null, spv: false,
	}));
	tomorrow.team = [...big, ...today.team.map((p) => ({ ...p, code: p.start === '03:30' ? 'CM8' : 'CV8' }))];
	await openRotation(page, pi, ['team-today'], mode === 'work' ? WORK : PERSONAL_TV);
	const screen = page.locator('#team-today-html');
	await expect(screen.locator('.header .title.dual .top')).toHaveText("Tomorrow's Team");
	// on one line
	expect((await screen.locator('.header .title.dual .top').boundingBox()).height).toBeLessThan(80);
	await expect(screen.locator('.team-summary')).toContainText(`${tomorrow.team.length} people - Thu 12 Nov`);
	await expect(screen.locator('.team-summary .key-now')).toBeHidden();
	await expect(screen.locator('.person')).toHaveCount(tomorrow.team.length);
	const summaryTop = (await screen.locator('.team-summary').boundingBox()).y;
	const bottoms = await screen.locator('.person').evaluateAll((people) => people.map((p) => p.getBoundingClientRect().bottom));
	expect(Math.max(...bottoms)).toBeLessThanOrEqual(summaryTop);
	await expect(screen.locator('.head .start').first()).toHaveText('CM8');
	await expect(screen.locator('.team-column.now, .team-column.done')).toHaveCount(0);
	if (process.env.SHOT && more === 9) await page.screenshot({ path: `${process.env.SHOT}-tomorrow-${mode}.png` });
}));

// Cancellations with what the Pi really sends: city names (accents, long ones), an airline with no tail picture, a flight not sure, tomorrow's
['work', 'normal'].forEach((mode) => test(`Cancellations (${mode} mode): every flight whole, inside the page`, async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	const pi = piResponses(readMeta().time);
	const day = new Date(readMeta().time).toISOString().slice(0, 10);
	pi['/cancelled.json'] = {
		...pi['/cancelled.json'],
		flights: [['UA 145', 'EWR', 'Newark', 'T12:35'], ['FR 5047', 'AGP', 'Málaga', 'T14:50'], ['EC 9044', 'BSL', 'Bâle / Mulhouse', 'T16:05'],
			['LH 1179', 'FRA', 'Frankfurt-am-Main', 'T17:20'], ['TP 1934', 'FNC', 'Funchal', 'T19:00'], ['LX 2067', 'BSL', 'Bâle / Mulhouse', 'T31:00']]
			.map(([number, destination, destinationName, time], i) => ({
				number, airline: null, destination, destinationName, scheduled: new Date(Date.parse(`${day}T00:00:00Z`) + time.slice(1, 3) * 3600_000 + time.slice(4) * 60_000).toISOString(), uncertain: i >= 4,
			})),
	};
	await openRotation(page, pi, ['cancellations'], mode === 'work' ? WORK : PERSONAL_TV);
	const screen = page.locator('#cancellations-html');
	const boxes = screen.locator('.cancellations-row');
	// a title per airline, the group's first; six flights do not fit in one column
	await expect(screen.locator('.cancellations-airline .name')).toHaveText(['Lufthansa', 'Swiss', 'United', 'Ryanair', 'easyJet', 'TAP']);
	await expect(screen.locator('.cancellations-row .flight')).toHaveText(['LH1179', 'LX2067', 'UA145', 'FR5047', 'EC9044', 'TP1934']);
	await expect(screen.locator('.cancellations-row.ours')).toHaveCount(2);
	await expect(screen.locator('.check')).toHaveCount(2);
	await expect(screen.locator('.cancellations-row.gone')).toHaveCount(1);
	await expect(screen.locator('.cancellations-total')).toHaveText('6 cancelled');
	const cut = await boxes.evaluateAll((list) => list.filter((row) => {
		const main = row.closest('.main').getBoundingClientRect();
		const box = row.getBoundingClientRect();
		// nothing leaves its card or row, or the page
		return box.right > main.right || box.bottom > main.bottom
			|| [...row.querySelectorAll('*')].some((e) => e.getBoundingClientRect().right > box.right + 1);
	}).length);
	expect(cut).toBe(0);
	if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${mode}.png` });
}));

// the Birthday screen (work mode only): a day with a birthday in the roster of the Pi (the names are made up)
const BIRTHDAYS = {
	one: [{ name: 'Ana Mar', pronoun: 'her' }],
	two: [{ name: 'Ana Mar', pronoun: 'her' }, { name: 'Rui T.', pronoun: 'him' }],
	many: ['Ana Mar', 'Rui Teixeira', 'Tom Xavier Pereira', 'Eva Santos', 'Ivo Soares'].map((name) => ({ name, pronoun: 'them' })),
};
const birthdayPi = (people) => {
	const pi = piResponses(readMeta().time);
	if (people) pi['/schedule.json'].days[0].birthdays = people;
	return pi;
};
// the TV outside work mode: the same frame, with the 640 px page in the middle
const PERSONAL_TV = { 'settings-wide-checkbox': 'true', kiosk: 'true' };
const WORK = { 'settings-wide-checkbox': 'true', 'settings-workMode-checkbox': 'true', kiosk: 'true' };

[['one', 'Wish her a happy birthday today!'], ['two', 'Wish them a happy birthday today!'], ['many', 'Wish them a happy birthday today!']].forEach(([count, wanted]) => {
	test(`Birthday (work mode, ${count}): the names, the wish, the cake and the confetti, all inside the page`, async ({ page, record }) => {
		test.skip(record, 'it does not ask the sites');
		test.setTimeout(120_000);
		await page.setViewportSize({ width: 1920, height: 1080 });
		await openRotation(page, birthdayPi(BIRTHDAYS[count]), ['birthday'], WORK);
		expect(await shownScreen(page)).toBe('birthday');
		const shown = await page.evaluate(() => {
			const screen = document.querySelector('#birthday-html');
			const scale = screen.querySelector('.main').getBoundingClientRect().width / 854;
			const names = [...screen.querySelectorAll('.names div')];
			const wish = screen.querySelector('.wish').getBoundingClientRect();
			const room = screen.querySelector('.main').getBoundingClientRect();
			return {
				greeting: screen.querySelector('.greeting').textContent,
				names: names.map((n) => n.textContent),
				line: screen.querySelector('.line').textContent,
				plaque: [...screen.querySelectorAll('.plaque text')].map((t) => t.textContent),
				plaqueFits: [...screen.querySelectorAll('.plaque text')].every((t) => t.getComputedTextLength() <= 136),
				confetti: screen.querySelector('.confetti').children.length,
				// the names stay 30 page px in from the right edge, and inside the box of the text
				rightMargin: (room.right - Math.max(...names.map((n) => n.firstElementChild.getBoundingClientRect().right))) / scale,
				inside: names.every((n) => n.firstElementChild.getBoundingClientRect().right <= wish.right + 0.5),
			};
		});
		expect(shown.greeting).toBe('Happy Birthday');
		expect(shown.names).toEqual(BIRTHDAYS[count].map((p) => p.name));
		expect(shown.line).toBe(wanted);
		expect(shown.plaque).toContain('Happy Birthday');
		expect(shown.plaque).toEqual(expect.arrayContaining(BIRTHDAYS[count].length > 3 ? ['5 birthdays'] : BIRTHDAYS[count].map((p) => p.name)));
		expect(shown.plaqueFits).toBe(true);
		expect(shown.confetti).toBeGreaterThan(100);
		expect(shown.rightMargin).toBeGreaterThanOrEqual(30);
		expect(shown.inside).toBe(true);
	});
});

test('Birthday: the confetti is new each time the screen is drawn', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1920, height: 1080 });
	await openRotation(page, birthdayPi(BIRTHDAYS.one), ['birthday'], WORK);
	const confetti = () => page.evaluate(() => document.querySelector('#birthday-html .confetti').innerHTML);
	const first = await confetti();
	// next and back: the screen is the only one, so it is drawn again
	await page.evaluate(() => document.querySelector('#NavigateNext').click());
	await page.waitForTimeout(1500);
	expect(await confetti()).not.toBe(first);
});

[['work mode, nobody has a birthday today', null, WORK], ['the other mode, with a birthday today', BIRTHDAYS.one, { 'settings-wide-checkbox': 'true', kiosk: 'true' }]].forEach(([name, people, extra]) => {
	test(`Birthday: not shown in ${name}`, async ({ page, record }) => {
		test.skip(record, 'it does not ask the sites');
		test.setTimeout(240_000);
		await page.setViewportSize({ width: 1920, height: 1080 });
		// the News (the other screen on) is shown, never the Birthday
		await openRotation(page, birthdayPi(people), ['birthday', 'news'], extra);
		for (let i = 0; i < 3; i += 1) {
			// eslint-disable-next-line no-await-in-loop
			expect(await shownScreen(page)).not.toBe('birthday');
			// eslint-disable-next-line no-await-in-loop
			await page.evaluate(() => document.querySelector('#NavigateNext').click());
			// eslint-disable-next-line no-await-in-loop
			await page.waitForTimeout(500);
		}
	});
});

// the address: short names, presets, the list of screens, clean=true and the compact permalink (docs-src/url-settings.md)
test('address: short names, mode=work, screens= and clean=true; the permalink is short', async ({ page, context, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(240_000);
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await openRotation(page, piResponses(readMeta().time), ['metar'], WORK);
	const place = `latLonQuery=${encodeURIComponent(LOCATION.query)}&latLon=${encodeURIComponent(JSON.stringify(LOCATION.latLon))}`;
	// what the browser remembers (hourly on, by the first load) does not count with clean=true
	await page.goto(`./?mode=work&screens=metar,departures&windUnits=3&airportIcao=LPPT&clean=true&${place}`, { waitUntil: 'domcontentloaded' });
	await page.waitForFunction(() => document.querySelector('.weather-display.show'), null, { timeout: 90_000 });
	const state = await page.evaluate(() => ({
		on: [...document.querySelectorAll('#enabledDisplays input[type=checkbox]')].filter((box) => box.checked).map((box) => box.id.replace(/-checkbox$/, '')),
		work: document.body.classList.contains('work-mode'),
		wide: document.querySelector('#divTwc').classList.contains('wide'),
		wind: document.documentElement.getAttribute('wind-units'),
		airport: document.querySelector('#settings-airportIcao-text').value,
	}));
	expect({ ...state, on: state.on.sort() }).toEqual({
		on: ['departures', 'metar'], work: true, wide: true, wind: '3', airport: 'LPPT',
	});
	// the permalink: only what is not the default, in the short names
	await page.evaluate(() => document.querySelector('#share-link').click());
	await page.waitForFunction(() => navigator.clipboard.readText().then((text) => text.includes('clean=true')));
	const link = new URL(await page.evaluate(() => navigator.clipboard.readText()));
	const keys = [...link.searchParams.keys()].sort();
	// of the default screens only those that differ: the others off (on= has none of the defaults that stay on)
	expect(link.searchParams.get('screens')).toBeNull();
	expect(link.searchParams.get('on')).toBeNull();
	expect(link.searchParams.get('off').split(',')).not.toContain('metar');
	expect(link.searchParams.get('off').split(',')).not.toContain('departures');
	expect(link.searchParams.get('windUnits')).toBe('3.00');
	expect(link.searchParams.get('airportIcao')).toBe('LPPT');
	expect(link.searchParams.get('clean')).toBe('true');
	expect(link.searchParams.get('place')).toBe(LOCATION.query);
	expect(link.searchParams.get('latLon')).toBe(`${LOCATION.latLon.lat},${LOCATION.latLon.lon}`);
	expect(link.searchParams.get('latLonQuery')).toBeNull();
	expect(keys.filter((key) => /^settings-|-checkbox$|-select$/.test(key))).toEqual([]);
	expect(keys.length).toBeLessThan(10);
});

// the defaults of each mode (docs-src/url-settings.md): an empty address, nothing remembered
[['normal', ''], ['work', 'mode=work']].forEach(([mode, query]) => {
	test(`defaults (${mode} mode): the screens and settings that are on with an empty address`, async ({ page, record }) => {
		test.skip(record, 'it does not ask the sites');
		test.setTimeout(120_000);
		await page.route('http://127.0.0.1:8095/**', (route) => route.fulfill({ status: 404, body: '' }));
		await page.goto(`./?${query}&clean=true&latLonQuery=${encodeURIComponent(LOCATION.query)}&latLon=${encodeURIComponent(JSON.stringify(LOCATION.latLon))}`, { waitUntil: 'domcontentloaded' });
		await page.waitForSelector('#enabledDisplays input[type=checkbox]');
		const on = await page.evaluate(() => [...document.querySelectorAll('#enabledDisplays input[type=checkbox]:checked')].map((box) => box.id.replace(/-checkbox$/, '')).sort());
		const look = await page.evaluate(() => ({
			scan: document.querySelector('#settings-scanLines-checkbox').checked,
			vignette: document.querySelector('#settings-vignette-checkbox').checked,
			dark: document.querySelector('#settings-darkMode-select').value,
			wide: document.querySelector('#settings-wide-checkbox').checked,
			kiosk: document.querySelector('#settings-kiosk-checkbox').checked,
		}));
		expect(look).toEqual({
			scan: true, vignette: true, dark: '3.00', wide: true, kiosk: false,
		});
		if (mode === 'work') {
			expect(on).toEqual(['birthday', 'cancellations', 'current-weather', 'departures', 'disruptions', 'flyover', 'merry-christmas', 'metar', 'metro', 'new-year', 'overhead', 'team-today', 'work-schedule']);
		} else {
			expect(on).toContain('hazards');
			expect(on).toContain('plex');
			expect(on).toContain('news');
			expect(on).not.toContain('status');
			expect(on).not.toContain('birthday');
			expect(on).not.toContain('merry-christmas');
			expect(on).not.toContain('new-year');
		}
	});
});

// the Disruptions screen: made-up weather of the four airports, flights and a strike headline from the Pi
['work', 'personal'].forEach((mode) => test(`Disruptions (${mode} mode): four airports, the strike band, nothing cut`, async ({ page }) => {
	const reports = {
		EDDF: '24008KT 3000 -SN BKN015 M02/M03', EDDM: '00000KT 0200 FG VV001 00/00', LSZH: '25006KT 9999 FEW030 03/01', LSGG: '23022G34KT 9999 SCT040 05/00',
	};
	await page.route('https://metar.vatsim.net/**', (route) => {
		const icao = route.request().url().slice(-4);
		route.fulfill({ status: 200, contentType: 'text/plain', body: `${icao} ${String(new Date(readMeta().time).getUTCDate()).padStart(2, '0')}${new Date(readMeta().time).toISOString().slice(11, 16).replace(':', '')}Z ${reports[icao]} Q1012` });
	});
	const at = new Date(readMeta().time + 3 * 3600000).toISOString();
	const pi = piResponses(readMeta().time);
	pi['/flights.json'] = {
		flights: ['FRA', 'MUC', 'ZRH', 'GVA'].map((destination, i) => ({
			number: `LH 117${i}`, destination, scheduled: at, estimated: i ? at : new Date(Date.parse(at) + 55 * 60000).toISOString(), status: 'ON TIME',
		})),
	};
	pi['/taf.json'] = { destinations: {} };
	pi['/news.json'] = { items: [], atcStrike: { title: 'Greve dos controladores aéreos em França cancela centenas de voos na Europa esta terça-feira', source: 'RTP', time: at } };
	await openRotation(page, pi, ['disruptions'], mode === 'work' ? WORK : PERSONAL_TV);
	const screen = page.locator('#disruptions-html');
	await expect(screen.locator('.airport .iata')).toHaveText(['FRA', 'MUC', 'ZRH', 'GVA']);
	await expect(screen.locator('.airport .level')).toHaveText(['Watch', 'Severe', 'Unsure', 'Watch']);
	await expect(screen.locator('.strike')).toBeVisible();
	await expect(screen.locator('.airport').first().locator('.next .small')).toContainText('+55 min');
	// no line of text on another, or out of its own row (the boxes of the lines, not of the letters)
	const clashes = await page.evaluate(() => {
		const lines = [...document.querySelectorAll('#disruptions-html .board *')]
			.filter((e) => e.offsetParent && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
			.map((e) => ({ text: e.textContent, box: e.getBoundingClientRect(), own: e.closest('.airport, .strike, .columns').getBoundingClientRect() }));
		const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
		const out = lines.filter((l) => l.box.top < l.own.top - 1 || l.box.bottom > l.own.bottom + 1).map((l) => `outside: ${l.text}`);
		const main = document.querySelector('#disruptions-html .main').getBoundingClientRect();
		lines.filter((l) => l.box.bottom > main.bottom + 1).forEach((l) => out.push(`cut off: ${l.text}`));
		lines.forEach((a, n) => lines.slice(n + 1).forEach((b) => { if (hit(a.box, b.box)) out.push(`${a.text} / ${b.text}`); }));
		return out;
	});
	expect(clashes, 'text on text').toEqual([]);
	const cut = await screen.locator('.airport').evaluateAll((list) => list.filter((box) => {
		const main = box.closest('.main').getBoundingClientRect();
		const edge = box.getBoundingClientRect();
		return edge.bottom > main.bottom || [...box.querySelectorAll('.big, .level, .small, .iata')].some((e) => e.getBoundingClientRect().right > edge.right + 1);
	}).length);
	expect(cut).toBe(0);
	if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${mode}.png` });
}));

// the Merry Christmas screen: work mode, on 24 and 25 December only
[
	['shown on 24 December in work mode', '2026-12-24T12:00:00Z', WORK, true],
	['shown on 25 December in work mode', '2026-12-25T12:00:00Z', WORK, true],
	['not shown on 23 December', '2026-12-23T12:00:00Z', WORK, false],
	['not shown on 26 December', '2026-12-26T12:00:00Z', WORK, false],
	['not shown in the other mode on 24 December', '2026-12-24T12:00:00Z', { 'settings-wide-checkbox': 'true', kiosk: 'true' }, false],
].forEach(([name, date, extra, shown]) => {
	test(`Merry Christmas: ${name}`, async ({ page, record }) => {
		test.skip(record, 'it does not ask the sites');
		test.setTimeout(120_000);
		await page.setViewportSize({ width: 1920, height: 1080 });
		await openRotation(page, piResponses(Date.parse(date)), ['merry-christmas', 'news'], extra, null, Date.parse(date));
		if (shown) {
			expect(await shownScreen(page)).toBe('merry-christmas');
			const title = await page.locator('#merry-christmas-html .title .top').evaluate((el) => el.offsetHeight / parseFloat(getComputedStyle(el).fontSize));
			expect(title).toBeLessThan(2);
			await page.clock.runFor(2000);
			if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${date.slice(0, 10)}.png` });
			const boxes = await page.evaluate(() => {
				const screen = document.querySelector('#merry-christmas-html .main');
				const box = screen.getBoundingClientRect();
				const scale = box.width / 854;
				return [...screen.querySelectorAll('.tree, .wish')].map((el) => {
					const r = el.getBoundingClientRect();
					return [(r.left - box.left) / scale, (box.right - r.right) / scale, el.complete ?? true];
				});
			});
			expect(boxes).toHaveLength(2);
			boxes.forEach(([left, right, loaded]) => {
				expect(left).toBeGreaterThanOrEqual(30);
				expect(right).toBeGreaterThanOrEqual(30);
				expect(loaded).toBe(true);
			});
		} else {
			for (let i = 0; i < 4; i += 1) {
				// eslint-disable-next-line no-await-in-loop
				expect(await shownScreen(page)).not.toBe('merry-christmas');
				// eslint-disable-next-line no-await-in-loop
				await page.clock.runFor(8000);
			}
		}
	});
});

// the New Year screen (work mode): a countdown on 31 December, the wishes from midnight and on 1 January
[
	['counts down on 31 December', '2026-12-31T12:00:00Z', /^(12:00:00|11:59:\d\d)$/],
	['counts down in the evening', '2026-12-31T21:30:00Z', /^02:(30:00|29:\d\d)$/],
	['wishes on 1 January', '2027-01-01T12:00:00Z', /^2027$/],
	['turns into the wishes at midnight', '2026-12-31T23:59:00Z', /^00:00:\d\d$/],
	['not shown on 30 December', '2026-12-30T12:00:00Z', null],
].forEach(([name, date, text]) => {
	test(`New Year: ${name}`, async ({ page, record }) => {
		test.skip(record, 'it does not ask the sites');
		test.setTimeout(120_000);
		await page.setViewportSize({ width: 1920, height: 1080 });
		await openRotation(page, piResponses(Date.parse(date)), ['new-year', 'news'], WORK, null, Date.parse(date));
		if (!text) {
			expect(await shownScreen(page)).not.toBe('new-year');
			return;
		}
		expect(await shownScreen(page)).toBe('new-year');
		const year = page.locator('#new-year-html .year');
		await expect(year).toHaveText(text);
		const title = await page.locator('#new-year-html .title .top').evaluate((el) => el.offsetHeight / parseFloat(getComputedStyle(el).fontSize));
		expect(title).toBeLessThan(2);
		await page.clock.runFor(2000);
		if (process.env.SHOT) {
			await page.waitForTimeout(400); // the flaps finish turning
			await page.screenshot({ path: `${process.env.SHOT}-${date.slice(0, 10)}-${date.slice(11, 13)}.png` });
		}
		if (date.includes('T23:59')) {
			await page.clock.runFor(60_000);
			await expect(year).toHaveText('2027');
		}
	});
});

// the short names of the Pi (`nomes`, from its private file of equivalences): on the Gates page and in the supervisors of the bottom bar
test('the Gates page shows the short names the Pi sends, and the roster name without one', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	const pi = piResponses(readMeta().time);
	pi['/schedule.json'].nomes = { 'ANA L': 'Ana', 'EVA S': 'Eva' };
	await openRotation(page, pi, ['work-schedule'], { 'settings-wide-checkbox': 'true', 'settings-workMode-checkbox': 'true', kiosk: 'true' });
	await expect(page.locator('#work-schedule-html .assign-gate').first()).toBeVisible();
	const crew = (await page.locator('#work-schedule-html .crew').allTextContents()).join(' ');
	expect(crew).toMatch(/\bAna\b/);
	expect(crew).not.toMatch(/Ana L/);
	expect(crew).toMatch(/Paulo R/); // no short name for him: the roster name
	expect(await page.locator('#work-schedule-html .source-footer').textContent()).toContain('Eva (SM1)');
});

// Overhead, the closest aircraft: the tail of every airline that has a picture (Eurowings too), with the white outline of every tail
test('Overhead closest aircraft: an airline with a tail (Eurowings) shows it, with the thin white outline', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	const pi = piResponses(readMeta().time);
	pi['/overhead.json'].aircraft.forEach((ac) => {
		Object.assign(ac, {
			callsign: 'EWG9XY', flight: 'EW9123', airline: 'Eurowings', iataAirline: 'EW',
		});
	});
	await openRotation(page, pi, ['overhead'], { 'settings-wide-checkbox': 'true', kiosk: 'true' }); // not work mode: it has no closest page
	const tail = page.locator('#overhead-html .overhead-page.closest .tail');
	await expect(tail).toBeVisible();
	expect(await tail.getAttribute('src')).toMatch(/airlines\/EW\.png$/);
	expect(await tail.evaluate((img) => getComputedStyle(img).filter)).toContain('tail-outline');
});

// the route service knows the airline (Volotea) but gives no IATA code: the tail comes from the callsign
test('Overhead closest aircraft: a Volotea flight without an IATA code from the service still shows its tail', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	const pi = piResponses(readMeta().time);
	pi['/overhead.json'].aircraft.forEach((ac) => {
		Object.assign(ac, {
			callsign: 'VOE81AA', flight: null, airline: 'Volotea', iataAirline: null,
		});
	});
	await openRotation(page, pi, ['overhead'], { 'settings-wide-checkbox': 'true', kiosk: 'true' });
	const tail = page.locator('#overhead-html .overhead-page.closest .tail');
	await expect(tail).toBeVisible();
	expect(await tail.getAttribute('src')).toMatch(/airlines\/V7\.png$/);
});

// the page tells the Pi how long each screen stayed (the Pi log of timings), only a short name and a number, and only in kiosk mode
test('kiosk: the page reports how long a screen stayed to the Pi, with no address in it', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	const sent = [];
	await openRotation(page, piResponses(readMeta().time), ['departures', 'cancellations'], WORK, (p) => p.route('http://127.0.0.1:8095/timing**', (route) => {
		sent.push(route.request().url());
		return route.fulfill({
			status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"ok":true}',
		});
	}));
	// Next goes through the pages and then to the next screen: the first change only starts the count, the next one reports
	for (let i = 0; i < 12; i += 1) await page.evaluate(() => document.querySelector('#NavigateNext').click());
	const names = () => sent.map((url) => new URL(url).searchParams.get('what'));
	await expect.poll(() => names().some((name) => name.startsWith('screen:')), { timeout: 10_000 }).toBe(true);
	expect(names()).toContain('reload');
	sent.forEach((url) => {
		expect(new URL(url).searchParams.get('what')).toMatch(/^(screen:[a-z-]+|reload|reload-failed|slow:[a-z0-9.:-]+\/[a-z0-9._-]*)$/);
		expect(new URL(url).searchParams.get('ms')).toMatch(/^\d+$/);
	});
	// nothing but the name and the number goes out
	sent.forEach((url) => expect([...new URL(url).searchParams.keys()]).toEqual(['what', 'ms']));
});

// the 10-minute reload: the forecast is fetched a minute early, while the screens keep rotating (a weak connection used to hold a screen)
test('the forecast of the next reload is fetched a minute before it', async ({ page }) => {
	await page.routeFromHAR(HAR, { url: SITES, notFound: 'fallback' });
	await page.clock.install({ time: readMeta().time });
	let forecasts = 0;
	page.on('request', (request) => { if (request.url().startsWith('https://api.open-meteo.com/v1/forecast?latitude=38.7223&longitude=-9.1393&daily=')) forecasts += 1; });
	const params = new URLSearchParams({ latLonQuery: LOCATION.query, latLon: JSON.stringify(LOCATION.latLon) });
	await page.goto(`./?${params}`, { waitUntil: 'domcontentloaded' });
	await expect.poll(() => forecasts, { timeout: 60_000 }).toBeGreaterThan(0);
	await page.waitForTimeout(1000);
	const first = forecasts;
	await page.clock.runFor(8 * 60_000);
	expect(forecasts, 'nothing is fetched 2 minutes before the reload').toBe(first);
	await page.clock.runFor(90_000);
	await expect.poll(() => forecasts, { timeout: 30_000 }).toBe(first + 1);
});

// work mode: the names of a gate are fitted again when the window changes (a name was cut to "Ri" after the screen was adjusted)
test('work mode: the names of a gate are fitted again after a window resize', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await openRotation(page, piResponses(readMeta().time), ['work-schedule'], { 'settings-workMode-checkbox': 'true' });
	const crew = page.locator('#work-schedule-html .assign-gate .crew > div').first();
	await expect(crew).toBeVisible();
	// longer than the column at the normal size, as the page left it when it measured before the font arrived
	await crew.evaluate((e) => { e.textContent = 'Francisca|Patricia G.|Rita Coutinho Almeida|Cristiano Ronaldo|Shayure Almeida'; e.style.fontSize = ''; });
	expect(await crew.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
	await page.evaluate(() => window.dispatchEvent(new Event('resize')));
	expect(await crew.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});

// the Flyover screen: from 2 days before the Air Force's pass over Porto until the pass, in both modes
[
	['announced on 23 December in work mode', '2026-12-23T20:00:00Z', WORK, true, 'de amanha'],
	['shown on the morning of 24 December in the other mode', '2026-12-24T11:14:00Z', { 'settings-wide-checkbox': 'true', kiosk: 'true' }, true, 'de hoje'],
	['gone after the pass', '2026-12-24T11:18:00Z', WORK, false],
	['not yet 3 days before', '2026-12-21T12:00:00Z', WORK, false],
].forEach(([name, date, extra, shown, day]) => {
	test(`Flyover: ${name}`, async ({ page, record }) => {
		test.skip(record, 'it does not ask the sites');
		test.setTimeout(120_000);
		await page.setViewportSize({ width: 1920, height: 1080 });
		await openRotation(page, piResponses(Date.parse(date)), ['flyover', 'news'], extra, null, Date.parse(date));
		if (shown) {
			expect(await shownScreen(page)).toBe('flyover');
			await expect(page.locator('#flyover-html .announce .day')).toHaveText(day);
			await page.clock.runFor(2000);
			if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${date.slice(0, 10)}.png` });
			const sides = await page.evaluate(() => {
				const box = document.querySelector('#flyover-html .main').getBoundingClientRect();
				return [...document.querySelectorAll('#flyover-html .intro, #flyover-html .announce, #flyover-html .route')].map((el) => {
					const r = el.getBoundingClientRect();
					return Math.min(r.left - box.left, box.right - r.right) / (box.width / 854);
				});
			});
			expect(sides).toHaveLength(3);
			sides.forEach((side) => expect(side).toBeGreaterThanOrEqual(30));
		} else {
			for (let i = 0; i < 4; i += 1) {
				// eslint-disable-next-line no-await-in-loop
				expect(await shownScreen(page)).not.toBe('flyover');
				// eslint-disable-next-line no-await-in-loop
				await page.clock.runFor(8000);
			}
		}
	});
});

test('Flyover: leaves the rotation when the time of the pass is over', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	const start = Date.parse('2026-12-24T11:17:30Z');
	await openRotation(page, piResponses(start), ['flyover', 'news'], WORK, null, start);
	expect(await shownScreen(page)).toBe('flyover');
	await page.clock.runFor(60_000);
	for (let i = 0; i < 4; i += 1) {
		// eslint-disable-next-line no-await-in-loop
		expect(await shownScreen(page)).not.toBe('flyover');
		// eslint-disable-next-line no-await-in-loop
		await page.clock.runFor(8000);
	}
});

// the Fuel Cost screen, with what the Pi service would answer
test('Fuel Cost: up next week and the pumps, inside the safe area', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1920, height: 1080 });
	const fuel = {
		forecast: {
			week: '2026-12-28', direction: 'up', cents: 3, source: 'precocombustiveis.pt', date: '2026-12-23',
		},
		stations: [{
			name: 'Galp Posto do Jardim', simple: 1.969, special: 2.019, date: '2026-12-21',
		}, {
			name: 'Petroprix Posto Dois', simple: 1.849, special: null, date: '2026-12-23',
		}, {
			name: 'Auchan Posto Tres', simple: 1.859, special: 1.889, date: '2026-12-14',
		}],
	};
	const start = Date.parse('2026-12-24T09:00:00Z');
	await openRotation(page, { ...piResponses(start), '/fuel.json': fuel }, ['fuel', 'f1-standings'], { 'settings-wide-checkbox': 'true', kiosk: 'true' }, null, start);
	expect(await shownScreen(page)).toBe('fuel');
	await expect(page.locator('#fuel-html .change span')).toHaveText('UP 3 cents');
	if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-fuel.png` });
	const sides = await page.evaluate(() => {
		const box = document.querySelector('#fuel-html .main').getBoundingClientRect();
		return [...document.querySelectorAll('#fuel-html .verdict, #fuel-html .prices, #fuel-html .source')].map((el) => {
			const r = el.getBoundingClientRect();
			return Math.min(r.left - box.left, box.right - r.right) / (box.width / 640);
		});
	});
	expect(sides).toHaveLength(3);
	sides.forEach((side) => expect(side).toBeGreaterThanOrEqual(10));
});

// the other news: down with four pumps, and no forecast yet
[
	['down, four pumps', {
		week: '2026-12-28', direction: 'down', cents: 1.5, source: 'precocombustiveis.pt', date: '2026-12-23',
	}, 'DOWN 1.5 cents'],
	['no forecast yet', null, 'No forecast'],
].forEach(([name, forecast, text], index) => {
	test(`Fuel Cost: ${name}`, async ({ page, record }) => {
		test.skip(record, 'it does not ask the sites');
		test.setTimeout(120_000);
		await page.setViewportSize({ width: 1920, height: 1080 });
		const start = Date.parse('2026-12-24T09:00:00Z');
		const stations = ['Um', 'Dois', 'Tres', 'Quatro'].map((n, i) => ({
			name: `Posto ${n}`, simple: 1.8 + i / 50, special: i % 2 ? 1.9 : null, date: '2026-12-23',
		}));
		await openRotation(page, { ...piResponses(start), '/fuel.json': { forecast, stations } }, ['fuel', 'f1-standings'], { 'settings-wide-checkbox': 'true', kiosk: 'true' }, null, start);
		expect(await shownScreen(page)).toBe('fuel');
		await expect(page.locator('#fuel-html .change span')).toHaveText(text);
		await expect(page.locator('#fuel-html .prices .row')).toHaveCount(4);
		if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-fuel${index + 2}.png` });
		// nothing on top of anything else: each pump above the next and above the source line, the news clear of the week
		const clear = await page.evaluate(() => {
			const box = (el) => el.getBoundingClientRect();
			const column = [...document.querySelectorAll('#fuel-html .row, #fuel-html .source')].map(box);
			const lines = [...document.querySelectorAll('#fuel-html .row')].every((row) => [...row.querySelectorAll('.name, .detail')]
				.every((el) => box(el).top >= box(row).top - 1 && box(el).bottom <= box(row).bottom + 1));
			const news = box(document.querySelector('#fuel-html .change')).right < box(document.querySelector('#fuel-html .when')).left;
			return [lines, news, column.every((r, i) => !i || r.top >= column[i - 1].bottom - 1)];
		});
		expect(clear).toEqual([true, true, true]);
	});
});

// the widest the next train gets: two digits of minutes and the longest destination, all on one line of its block
test('Next Metro: the next train stays on one line when it is 59 minutes away', async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	const now = readMeta().time;
	const pi = piResponses(now);
	pi['/metro.json'].departures = [59, 79].map((minutes) => ({ time: new Date(now + minutes * 60_000).toISOString(), to: 'Estádio do Dragão', via: '15:00' }));
	await openRotation(page, pi, ['metro'], WORK);
	const due = page.locator('#metro-html .metro-rows .due').first();
	await expect(due).toHaveText(/^5\d min$/);
	expect(await due.evaluate((e) => e.scrollWidth <= e.clientWidth && e.offsetHeight <= e.parentElement.offsetHeight)).toBe(true);
	// and the destination is not cut
	expect(await page.locator('#metro-html .metro-rows .to').first().evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});

// finished, on now and still to come are three different panels
test("Today's Team: a finished shift does not look like one still to come", async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	const pi = piResponses(readMeta().time);
	const shift = (name, start, end) => ({
		name, code: 'CM8', start, end, own: null, spv: false,
	});
	pi['/schedule.json'].days[0].team = [shift('Amadeu', '03:30', '11:30'), shift('Carla', '11:00', '17:00'), shift('Elsa', '18:00', '23:00')];
	await openRotation(page, pi, ['team-today'], WORK);
	const panels = await page.locator('#team-today-html .team-column').evaluateAll((all) => all.map((e) => `${e.className} ${getComputedStyle(e).backgroundColor}`));
	expect(panels.map((p) => p.split(' ')[1])).toEqual(['done', 'now', 'next']);
	expect(new Set(panels.map((p) => p.slice(p.indexOf('rgb')))).size).toBe(3);
});

['Metro strike reported. Check before you go.', 'Metro strike on 30 Dec, 31 Dec and 1 Jan. Check before you go. Minimum service only.'].forEach((warning) => test(`Next Metro: a strike warning of ${warning.length} letters is whole and all the departures stay`, async ({ page, record }) => {
	test.skip(record, 'it does not ask the sites');
	const pi = piResponses(readMeta().time);
	pi['/metro.json'].notice = warning;
	await openRotation(page, pi, ['metro'], WORK);
	const notice = page.locator('#metro-html .metro-notice');
	await expect(notice).toHaveText(warning);
	expect(await notice.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight)).toBe(true);
	const footer = await page.locator('#metro-html .source-footer').boundingBox();
	const bottoms = await page.locator('#metro-html .metro-rows .metro-row').evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect().bottom));
	expect(bottoms).toHaveLength(5);
	expect(Math.max(...bottoms)).toBeLessThanOrEqual(footer.y + 4);
}));
