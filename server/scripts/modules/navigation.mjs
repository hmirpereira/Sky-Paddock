// navigation handles progress, next/previous and initial load messages from the parent frame
import { DateTime } from 'luxon';
import noSleep from './utils/nosleep.mjs';
import { isFullscreen } from './utils/fullscreen.mjs';
import STATUS from './status.mjs';
import { wrap } from './utils/calc.mjs';
import {
	getPoint, getGeocoding, aggregateWeatherForecastData,
} from './utils/weather.mjs';
// eslint-disable-next-line import/no-cycle
import settings from './settings.mjs';

import { parseQueryString } from './share.mjs';
import ConversionHelpers from './utils/conversionHelpers.mjs';
import piHeartbeat, { piTiming } from './utils/pi-heartbeat.mjs';
import { LOCAL_TZ, shiftSoon } from './utils/shifts.mjs';
import { workMode } from './utils/work-mode.mjs';

document.addEventListener('DOMContentLoaded', () => {
	init();
});

// The rotation order of the screens, by elemId: a screen's position here is its navId. registerDisplay
// gives it, so there are no numbers to keep contiguous (a hole in the numbering used to crash the
// navigation). A new screen only needs its elemId here; the order of the imports in main.mjs does not matter.
const DEFAULT_ORDER = [
	'birthday', 'merry-christmas', 'new-year', 'hazards', 'current-weather', 'hourly', 'hourly-graph',
	'travel', 'regional-forecast', 'extended-forecast', 'almanac',
	'radar', 'pollen', 'work-schedule', 'team-today',
	'departures', 'disruptions', 'cancellations', 'overhead', 'metar', 'flyover',
	'metro', 'news', 'fuel', 'f1-last-race', 'f1-grid', 'f1-telemetry',
	'f1-standings', 'f1-next-race', 'f1-jet', 'f1-photo',
	'plex', 'plex-now', 'status',
];

// The owner can change the order with the setting screenOrder (settings-screenOrder-text in the address: ids with commas, for example
// "radar,hourly"; kept in the browser like the other settings). Those come first in that order; the others follow in the default order,
// so a screen left out or added later is never lost (Today's Team instead goes right after the Work Schedule, its Gates). Read here, at load, because the screens register before the settings are built.
const savedOrder = () => {
	let raw = parseQueryString()['settings-screenOrder-text'];
	try {
		if (raw === undefined) raw = JSON.parse(localStorage.getItem('Settings') ?? '{}').screenOrder;
		else localStorage.setItem('Settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('Settings') ?? '{}'), screenOrder: raw }));
	} catch { /* storage unavailable: the address is enough */ }
	const given = String(raw ?? '').split(',').map((id) => id.trim()).filter((id) => DEFAULT_ORDER.includes(id));
	const order = [...new Set([...given, ...DEFAULT_ORDER])];
	if (!given.includes('team-today')) {
		order.splice(order.indexOf('team-today'), 1);
		order.splice(order.indexOf('work-schedule') + 1, 0, 'team-today');
	}
	return order;
};
const DISPLAY_ORDER = savedOrder();
const displays = [];
let playing = false;
let progress;
const weatherParameters = {};

// auto refresh
const AUTO_REFRESH_INTERVAL_MS = 500;
const AUTO_REFRESH_TIME_MS = 600_000; // 10 min.
const PREFETCH_LEAD_MS = 60_000; // the forecast is fetched this long before the refresh
const CHK_AUTO_REFRESH_SELECTOR = '#chkAutoRefresh';
let AutoRefreshIntervalId = null;
let AutoRefreshCountMs = 0;
// when the first load fails (no network yet), try again after this, not only at the next 10 minute refresh
const RETRY_AFTER_FAILURE_MS = 120_000;
let retryTimer = null;

const init = async () => {
	// every screen of the list must have registered, or the navigation would find a hole
	DISPLAY_ORDER.forEach((id, i) => { if (!displays[i]) console.error(`DISPLAY_ORDER lists "${id}" but no screen registered with that elemId`); });
	// set up resize handler
	window.addEventListener('resize', resize);
	resize();

	// auto refresh
	const autoRefresh = localStorage.getItem('autoRefresh');
	if (!autoRefresh || autoRefresh === 'true') {
		document.querySelector(CHK_AUTO_REFRESH_SELECTOR).checked = true;
	} else {
		document.querySelector(CHK_AUTO_REFRESH_SELECTOR).checked = false;
	}
	document.querySelector(CHK_AUTO_REFRESH_SELECTOR).addEventListener('change', autoRefreshChange);
	generateCheckboxes();
};

const message = (data) => {
	// dispatch event
	if (!data.type) return false;
	if (data.type === 'navButton') return handleNavButton(data.message);
	return console.error(`Unknown event ${data.type}`);
};

// the two slow calls of a reload: the forecast and the place name. On a weak connection they held the screen for
// seconds, so the refresh timer fetches them a minute early (prefetchWeather) while the rotation goes on
const fetchPointAndLocality = async (latLon) => {
	const point = await getPoint(latLon.lat, latLon.lon);

	// Get locality data from open-meteo and local storage
	const localityName = localStorage.getItem('latLonQuery');
	let locality;

	// We need to check if localityName is set in localStorage
	// if it is not set, it's likely that the page was loaded from a permalink
	// and we need to derive the locality name from the latLon.

	// We can assume this is safe because the latLon would've been set by the user
	// during a previous search
	if (!localityName) {
		console.warn('getWeather:'
			+ '\nlocalityName is not set in localStorage. Origin could be a permalink.'
			+ '\nAttempting to derive localityName from latLonQuery.');

		const parsedParameters = parseQueryString();
		if (parsedParameters && parsedParameters.latLonQuery != null) {
			console.warn(`getWeather: parsed localityName as: ${parsedParameters.latLonQuery}`);
			// This is only useful if the page is refreshed
			localStorage.setItem('latLonQuery', parsedParameters.latLonQuery);
			// Pass the value from our query params
			locality = await getGeocoding(parsedParameters.latLonQuery.split(',')[0]);
		}
	} else {
		// 'latLonQuery' is set in server>scripts>index.mjs in the format of "Amsterdam, NLD"
		// therefore we need to split on the "," to get the locality name for open-meteo
		locality = await getGeocoding(localityName.split(',')[0]);
	}
	return { point, locality };
};

let prefetched = null;
const prefetchWeather = (latLon) => {
	if (prefetched || !latLon) return;
	const promise = fetchPointAndLocality(latLon);
	promise.catch(() => {}); // a failed early fetch is simply fetched again at the reload
	prefetched = { lat: latLon.lat, lon: latLon.lon, promise };
};

const getWeather = async (latLon, haveDataCallback) => {
	// use the early fetch when it is for this place and worked, else fetch now (the early one is used once)
	const early = prefetched;
	prefetched = null;
	let fetched;
	if (early && early.lat === latLon.lat && early.lon === latLon.lon) fetched = await early.promise.catch(() => null);
	fetched ??= await fetchPointAndLocality(latLon);
	const { point, locality } = fetched;

	const aggregatedForecastData = aggregateWeatherForecastData(point);

	if (typeof haveDataCallback === 'function') haveDataCallback(point);

	// pick the geocoding result closest to the coordinates we have weather for. Several places
	// share names (Naples, Lincoln, Springfield...), and a lookup can also return nothing at all
	// (e.g. a GPS query such as "38.7223, -9.1393"), so fall back to Open-Meteo's own timezone.
	const results = locality?.results ?? [];
	const distanceTo = (result) => Math.abs(result.latitude - latLon.lat) + Math.abs(result.longitude - latLon.lon);
	const closest = results.reduce((best, result) => (!best || distanceTo(result) < distanceTo(best) ? result : best), null);
	const fallbackName = (localStorage.getItem('latLonQuery') ?? '').split(',')[0].trim() || 'Unknown';
	const place = closest ?? {
		name: fallbackName, admin1: '', country: '', timezone: point.timezone,
	};

	// set the city and state
	const city = place.name;
	const { country } = place;
	const state = place.admin1 ?? '';	// admin1 is usually the state / province
	const timezone = place.timezone ?? point.timezone;

	// populate the weather parameters
	weatherParameters.latitude = latLon.lat;
	weatherParameters.longitude = latLon.lon;
	weatherParameters.city = city;
	weatherParameters.state = state;
	weatherParameters.country = country;
	weatherParameters.timeZone = timezone;

	// WeatherParameters to modify...
	weatherParameters.forecast = aggregatedForecastData;
	// weatherParameters.forecastGridData = point.properties.forecastGridData;
	// weatherParameters.stations = stations.features;

	// update the main process for display purposes
	populateWeatherParameters(weatherParameters);

	// draw the progress canvas and hide others
	hideAllCanvases();
	document.querySelector('#loading').style.display = 'none';
	if (progress) {
		await progress.drawCanvas();
		progress.showCanvas();
	}

	// call for new data on each display
	displays.forEach((display) => display.getData(weatherParameters));
	return point;
};

// receive a status update from a module {id, value}
const updateStatus = (value) => {
	if (value.id < 0) return;
	if (!progress) return;
	progress.drawCanvas(displays, countLoadedDisplays());

	// start the rotation once the screen it starts on has loaded
	if (isPlaying() && !currentDisplay()) navTo(msg.command.firstFrame);

	// send loaded messaged to parent
	if (countLoadedDisplays() < displays.length) return;

	// everything loaded, set timestamps
	AssignLastUpdate(new Date());
};

// a display counts as loaded once it is no longer "loading": loaded, failed, no data and disabled are all done
const countLoadedDisplays = () => displays.reduce((acc, display) => {
	if (display.status !== STATUS.loading) return acc + 1;
	return acc;
}, 0);

const hideAllCanvases = () => {
	displays.forEach((display) => display.hideCanvas());
};

// is playing interface
const isPlaying = () => playing;

// navigation message constants
const msg = {
	response: {	// display to navigation
		previous: Symbol('previous'),		// already at first frame, calling function should switch to previous canvas
		inProgress: Symbol('inProgress'),	// have data to display, calling function should do nothing
		next: Symbol('next'),				// end of frames reached, calling function should switch to next canvas
	},
	command: {	// navigation to display
		firstFrame: Symbol('firstFrame'),
		previousFrame: Symbol('previousFrame'),
		nextFrame: Symbol('nextFrame'),
		lastFrame: Symbol('lastFrame'),	// used when navigating backwards from the begining of the next canvas
	},
};

// receive navigation messages from displays
const displayNavMessage = (myMessage) => {
	if (myMessage.type === msg.response.previous) loadDisplay(-1);
	if (myMessage.type === msg.response.next) loadDisplay(1);
};

// the screen the rotation starts on: the first, in the order of the rotation, that is still loading (it may turn out to be the one) or is on
// and has something to show. Hazards, which has nothing to show most of the time, is first by default; with another order (screenOrder) it
// is whichever comes first. The rotation waits for the ones before it, and starts on it once loaded
const startDisplayIndex = () => displays.findIndex((display) => display.status === STATUS.loading || (display.enabled && display.timing.totalScreens > 0));

// the rotation is alive (tell the kiosk watchdog on the Pi) and how long the screen before this one stayed (the Pi log of
// timings). Also for the screen the rotation starts on after a reload: it used to be left out, and its 9 s were added to the log of the screen before
const noteShown = (display) => {
	piHeartbeat(display.elemId);
	if (shownScreen.id) piTiming(`screen:${shownScreen.id}`, Date.now() - shownScreen.at);
	shownScreen = { id: display.elemId, at: Date.now() };
};

// navigate to next or previous
const navTo = (direction) => {
	// test for a current display
	const current = currentDisplay();
	progress.hideCanvas();
	if (!current) {
		// special case for no active displays (typically on progress screen): start on the first screen of the rotation, once it is loaded
		const firstDisplay = displays[startDisplayIndex()];
		if (firstDisplay?.status !== STATUS.loaded) return;

		firstDisplay.navNext(msg.command.firstFrame);
		firstDisplay.showCanvas();
		noteShown(firstDisplay);
		return;
	}
	if (direction === msg.command.nextFrame) currentDisplay().navNext();
	if (direction === msg.command.previousFrame) currentDisplay().navPrev();
};

// the aviation screens (together in DISPLAY_ORDER): within 3 hours of the start of a shift (always in work mode) they go round 2 times before the rotation moves on
const AVIATION = ['work-schedule', 'team-today', 'departures', 'disruptions', 'cancellations', 'overhead', 'metar', 'flyover'];
const AVIATION_PASSES = 2;
let aviationPass = 1;
let shownScreen = { id: null, at: 0 };

const isAviation = (index) => AVIATION.includes(displays[index]?.elemId);

// work mode: the Gates (the Work Schedule, which shows only its Gates pages there) come back between every two other screens, for the
// staff; the rotation of the others goes on from the one shown before them
const GATES = 'work-schedule';
let beforeGates = null;

const ready = (index) => displays[index]?.status === STATUS.loaded && displays[index].timing.totalScreens > 0;

const show = (index, direction) => {
	const newDisplay = displays[index];
	// hide all displays
	hideAllCanvases();
	// show the new display and navigate to an appropriate display
	if (direction < 0) newDisplay.showCanvas(msg.command.lastFrame);
	if (direction > 0) newDisplay.showCanvas(msg.command.firstFrame);
	noteShown(newDisplay);
};

// find the next or previous available display
const loadDisplay = (direction) => {
	const totalDisplays = displays.length;
	let curIdx = currentDisplayIndex();
	// -1 when the Gates do not come between the screens: not work mode, or nothing to show on them
	let gates = workMode() ? displays.findIndex((d) => d.elemId === GATES) : -1;
	if (!ready(gates)) gates = -1;
	if (gates >= 0) {
		if (curIdx !== gates) {
			beforeGates = curIdx;
			show(gates, direction);
			return;
		}
		curIdx = beforeGates ?? gates;
	}
	let idx = currentDisplayIndex();
	for (let i = 0; i < totalDisplays; i += 1) {
		// convert form simple 0-10 to start at current display index +/-1 and wrap
		const next = wrap(curIdx + (i + 1) * direction, totalDisplays);
		if (next !== gates && ready(next)) {
			idx = next;
			break;
		}
	}
	// if new display index is less than current display a wrap occurred, test for reload timeout
	if (idx <= curIdx && refreshCheck()) return;
	if (direction > 0 && isAviation(curIdx) && !isAviation(idx)) {
		// the aviation screens are over: go round again while a shift is near, up to 2 passes
		const first = displays.findIndex((d, i) => i !== gates && isAviation(i) && ready(i));
		// work mode: always, whatever the time (the shifts are not shown there); otherwise only near a shift
		const soon = workMode() || shiftSoon(displays.find((d) => d.elemId === 'work-schedule')?.days ?? [], DateTime.now().setZone(LOCAL_TZ));
		if (soon && aviationPass < AVIATION_PASSES && first >= 0) {
			aviationPass += 1;
			idx = first;
		} else {
			aviationPass = 1;
		}
	} else if (!isAviation(curIdx)) {
		aviationPass = 1;
	}
	show(idx, direction);
};

// get the current display index or value
const currentDisplayIndex = () => displays.findIndex((display) => display.active);
const currentDisplay = () => displays[currentDisplayIndex()];

const setPlaying = (newValue) => {
	playing = newValue;
	// freeze or restart the countdown bar of the screen on show
	currentDisplay()?.syncCountdown(playing);
	const playButton = document.querySelector('#NavigatePlay');
	localStorage.setItem('play', playing);

	if (playing) {
		noSleep(true);
		playButton.title = 'Pause';
		playButton.src = 'images/nav/ic_pause_white_24dp_2x.png';
	} else {
		noSleep(false);
		playButton.title = 'Play';
		playButton.src = 'images/nav/ic_play_arrow_white_24dp_2x.png';
	}
	// if we're playing and on the progress screen jump to the next screen
	if (!progress) return;
	if (playing && !currentDisplay()) navTo(msg.command.firstFrame);
};

// handle all navigation buttons
const handleNavButton = (button) => {
	// before a location is loaded there is nothing to navigate: showing the menu (progress
	// screen) here used to draw it below the start screen. Point the user to the search box.
	if (weatherParameters.latitude === undefined) {
		document.querySelector('#txtAddress')?.focus();
		return;
	}
	switch (button) {
		case 'play':
			setPlaying(true);
			break;
		case 'playToggle':
			setPlaying(!playing);
			break;
		case 'stop':
			setPlaying(false);
			break;
		case 'next':
			setPlaying(false);
			navTo(msg.command.nextFrame);
			break;
		case 'previous':
			setPlaying(false);
			navTo(msg.command.previousFrame);
			break;
		case 'menu':
			setPlaying(false);
			progress.showCanvas();
			hideAllCanvases();
			break;
		default:
			console.error(`Unknown navButton ${button}`);
	}
};

// return the specificed display
const getDisplay = (index) => displays[index];

// resize the container on a page resize
const resize = () => {
	const container = document.querySelector('#container');
	const twc = document.querySelector('#divTwc');
	// the class, not the setting: work mode forces the widescreen page (settings.mjs)
	const targetWidth = twc.classList.contains('wide') ? 640 + 107 + 107 : 640;
	// one device pixel in CSS pixels, for the scan lines (_scan-lines.scss)
	document.body.style.setProperty('--scan-px', `${1 / (window.devicePixelRatio || 1)}px`);

	// full screen and kiosk: the screen fills the window
	if (isFullscreen() || settings.kiosk?.value) {
		// the width set for the page layout goes first: the control bar is measured at the full width
		twc.style.width = '';
		twc.style.removeProperty('--screen-height');
		const widthZoomPercent = (document.querySelector('#divTwcBottom').getBoundingClientRect().width) / targetWidth;
		container.style.transform = `scale(${Math.min(widthZoomPercent, window.innerHeight / 480)})`;
		container.style.marginBottom = '';
		return;
	}

	// on the page: as wide as its place (the layout is in _site.scss), larger than its 640 or 854 px when there is room, and, when
	// the window is tall enough to show it, not taller than the window leaves under the header and over the control bar
	twc.style.width = '';
	const place = twc.clientWidth;
	const chrome = (document.querySelector('.site-header')?.offsetHeight ?? 0) + document.querySelector('#divTwcBottom').offsetHeight + 60;
	const heightZoomPercent = window.innerHeight >= 600 ? (window.innerHeight - chrome) / 480 : Infinity;
	const scale = Math.max(0.2, Math.min(place / targetWidth, heightZoomPercent));
	container.style.transform = `scale(${scale})`;
	// the scaled screen keeps its 480 px in the layout: take or give the difference
	container.style.marginBottom = `${480 * (scale - 1)}px`;
	twc.style.width = `${Math.round(targetWidth * scale)}px`;
	twc.style.setProperty('--screen-height', `${480 * scale}px`);
};

// reset all statuses to loading on all displays, used to keep the progress bar accurate during refresh
const resetStatuses = () => {
	displays.forEach((display) => { display.status = STATUS.loading; });
};

// allow displays to register themselves
const registerDisplay = (display) => {
	const navId = DISPLAY_ORDER.indexOf(display.elemId);
	if (navId < 0) throw new Error(`registerDisplay: "${display.elemId}" is not in DISPLAY_ORDER (navigation.mjs)`);
	if (displays[navId]) throw new Error(`registerDisplay: "${display.elemId}" registered twice`);
	display.navId = navId;
	displays[navId] = display;

	// generate checkboxes
	generateCheckboxes();
};

// screens grouped on the page (in rotation order inside each group); anything not listed is weather
const DISPLAY_GROUPS = [
	{ title: 'Weather', ids: null },
	{ title: 'Aviation', ids: ['work-schedule', 'departures', 'disruptions', 'cancellations', 'overhead', 'metar', 'flyover'] },
	{ title: 'Work', ids: ['birthday', 'merry-christmas', 'new-year', 'team-today', 'metro'] },
	{ title: 'News', ids: ['news', 'fuel'] },
	{ title: 'Media', ids: ['plex', 'plex-now'] },
	{ title: 'Formula 1', ids: ['f1-last-race', 'f1-photo', 'f1-grid', 'f1-telemetry', 'f1-standings', 'f1-next-race', 'f1-jet'] },
	{ title: 'Debug', ids: ['status'] },
];
// the only screens listed on the site are the weather ones (the airport's METAR is weather too). The others (aviation traffic,
// personal, news, media, Formula 1, debug) are turned on and off in the TV address
const listedOnSite = (id) => id === 'metar' || !DISPLAY_GROUPS.some((g) => g.ids?.includes(id));

const generateCheckboxes = () => {
	const availableDisplays = document.querySelector('#enabledDisplays');

	if (!availableDisplays) return;
	const grouped = new Set(DISPLAY_GROUPS.flatMap((g) => g.ids ?? []));
	// the other screens' checkboxes stay in a hidden box: the permalink and the tests build the address from the checkboxes of the page
	const hiddenLabels = [];
	const groups = DISPLAY_GROUPS.map((group) => {
		const members = displays.filter((d) => d && (group.ids ? group.ids.includes(d.elemId) : !grouped.has(d.elemId)));
		const checkboxes = members.map((d) => {
			const label = d.generateCheckbox(d.defaultEnabled);
			if (label && !listedOnSite(d.elemId)) {
				hiddenLabels.push(label);
				return null;
			}
			return label;
		}).filter((d) => d);
		if (!checkboxes.length) return null;
		const box = document.createElement('div');
		box.className = 'display-group';
		const title = document.createElement('div');
		title.className = 'display-group-title';
		title.textContent = group.title;
		box.append(title, ...checkboxes);
		return box;
	}).filter((g) => g);

	// write to page
	availableDisplays.innerHTML = '';
	const hiddenBox = document.createElement('div');
	hiddenBox.hidden = true;
	hiddenBox.append(...hiddenLabels);
	availableDisplays.append(...groups, hiddenBox);
};

// special registration method for progress display
const registerProgress = (_progress) => {
	progress = _progress;
};

const populateWeatherParameters = (params) => {
	document.querySelector('#spanCity').textContent = `${params.city}, `;
	document.querySelector('#spanState').textContent = params.state;
};

const autoRefreshChange = (e) => {
	const { checked } = e.target;

	if (checked) {
		startAutoRefreshTimer();
	} else {
		stopAutoRefreshTimer();
	}

	localStorage.setItem('autoRefresh', checked);
};

const AssignLastUpdate = (date) => {
	if (date) {
		document.querySelector('#spanLastRefresh').innerHTML = date.toLocaleString('en-US', {
			weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', timeZoneName: 'short', hourCycle: ConversionHelpers.getHourCycle(),
		});
		if (document.querySelector(CHK_AUTO_REFRESH_SELECTOR).checked) startAutoRefreshTimer();
	} else {
		document.querySelector('#spanLastRefresh').innerHTML = '(none)';
	}
};

const latLonReceived = async (data, haveDataCallback) => {
	// a retry after a failure is no longer needed once this load starts (it plans its own if it fails)
	clearTimeout(retryTimer);
	// clear the timestamp before loading (it used to be cleared afterwards, wiping the new value)
	AssignLastUpdate(null);
	const reloadStart = Date.now();
	try {
		await getWeather(data, haveDataCallback);
		piTiming('reload', Date.now() - reloadStart);

		// We can immediately start playing (auto play),
		// as all data has been retrieved
		setPlaying(true);
	} catch (error) {
		// a network or API failure must not stop the auto refresh for good; and after a power cut the router can
		// come back later than the Pi, so try again soon instead of waiting for the 10 minute refresh
		piTiming('reload-failed', Date.now() - reloadStart);
		console.error('latLonReceived: failed to get data, trying again in 2 minutes', error);
		retryTimer = setTimeout(loadTwcData, RETRY_AFTER_FAILURE_MS);
	} finally {
		// make sure the auto refresh starts even if a display is stuck in "loading"
		// or the data load failed
		if (document.querySelector(CHK_AUTO_REFRESH_SELECTOR)?.checked) startAutoRefreshTimer();
	}
};

const startAutoRefreshTimer = () => {
	// Ensure that any previous timer has already stopped.
	// check if timer is running
	if (AutoRefreshIntervalId) return;

	// Reset the time elapsed.
	AutoRefreshCountMs = 0;

	const AutoRefreshTimer = () => {
		// Increment the total time elapsed.
		AutoRefreshCountMs += AUTO_REFRESH_INTERVAL_MS;

		// Display the count down.
		let RemainingMs = (AUTO_REFRESH_TIME_MS - AutoRefreshCountMs);
		if (RemainingMs < 0) {
			RemainingMs = 0;
		}
		const dt = new Date(RemainingMs);
		// the countdown under the screen: only when its text changes (the timer runs twice a second)
		const countdown = `${dt.getMinutes().toString().padStart(2, '0')}:${dt.getSeconds().toString().padStart(2, '0')}`;
		const countdownElem = document.querySelector('#spanRefreshCountDown');
		if (countdownElem.textContent !== countdown) countdownElem.textContent = countdown;

		if (RemainingMs <= PREFETCH_LEAD_MS) prefetchWeather(weatherParameters.latitude === undefined ? null : { lat: weatherParameters.latitude, lon: weatherParameters.longitude });

		// Time has elapsed.
		if (AutoRefreshCountMs >= AUTO_REFRESH_TIME_MS && !isPlaying()) loadTwcData();
	};
	AutoRefreshIntervalId = window.setInterval(AutoRefreshTimer, AUTO_REFRESH_INTERVAL_MS);
	AutoRefreshTimer();
};
const stopAutoRefreshTimer = () => {
	if (AutoRefreshIntervalId) {
		window.clearInterval(AutoRefreshIntervalId);
		document.querySelector('#spanRefreshCountDown').innerHTML = '--:--';
		AutoRefreshIntervalId = null;
	}
};

const refreshCheck = () => {
	// Time has elapsed.
	if (AutoRefreshCountMs >= AUTO_REFRESH_TIME_MS && isPlaying()) {
		loadTwcData();
		return true;
	}
	return false;
};

const loadTwcData = () => {
	if (loadTwcData.callback) loadTwcData.callback();
};

const registerRefreshData = (callback) => {
	loadTwcData.callback = callback;
};

const timeZone = () => weatherParameters.timeZone;

export {
	DISPLAY_GROUPS,
	hideAllCanvases,
	updateStatus,
	displayNavMessage,
	resetStatuses,
	isPlaying,
	resize,
	registerDisplay,
	registerProgress,
	currentDisplay,
	getDisplay,
	msg,
	message,
	latLonReceived,
	stopAutoRefreshTimer,
	registerRefreshData,
	timeZone,
};
