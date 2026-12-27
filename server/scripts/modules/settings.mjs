import Setting from './utils/setting.mjs';
import { IPMA_AREAS } from './utils/ipma-areas.mjs';
import { DEFAULT_DETAIL_CITY, detailCityChoices } from './utils/travel-cities.mjs';
import { setDarkMode } from './darkmode.mjs';
import setChristmas from './christmas.mjs';
import setHalloween from './halloween.mjs';
import setMusicName from './utils/music-name.mjs';
import { OFF, ON, AUTOMATIC } from './utils/dark-mode.mjs';

document.addEventListener('DOMContentLoaded', () => {
	init();
});

// default speed
const settings = {
	// shown first on the page
	airportIcao: { value: '' },
	ipmaArea: { value: 0 },
	travelCity: { value: DEFAULT_DETAIL_CITY },
	windUnits: { value: 2 },
	temperatureUnits: { value: 1 },
	distanceUnits: { value: 1 },
	pressureUnits: { value: 1 },
	hoursFormat: { value: 2 },
	speed: { value: 1.0 },
	kiosk: { value: false },
	debugMode: { value: false },
	scanLines: { value: true },
	vignette: { value: true },
	colorFringe: { value: true },
	newsTicker: { value: true },
	personalSchedule: { value: ON },
	personalGates: { value: ON },
	workMode: { value: false },
	musicStream: { value: false },
	darkMode: { value: AUTOMATIC },
	christmas: { value: AUTOMATIC },
	halloween: { value: AUTOMATIC },
};

const init = () => {
	// local airport (Airport METAR, Departures and Cancellations titles) and IPMA warning area (Hazards);
	// nothing is set by default, so the code has no place in it: the Pi's address sets them
	settings.airportIcao = new Setting('airportIcao', 'Airport ICAO code', 'text', '', null, true, { placeholder: 'e.g. EDDF', maxLength: 4 });
	settings.ipmaArea = new Setting('ipmaArea', 'IPMA warning area', 'select', 0, null, true, [
		[0, 'none'],
		...IPMA_AREAS.map(([n, , name]) => [n, name]),
	]);

	// city on the second page of the Travel Forecast (utils/travel-cities.mjs)
	settings.travelCity = new Setting('travelCity', 'Travel Forecast city', 'select', DEFAULT_DETAIL_CITY, null, true, detailCityChoices());

	// Customizable measurement units
	settings.windUnits = new Setting('windUnits', 'Wind Units', 'select', 2, windUnitsChange, true, [
		[1, 'm/s'],
		[2, 'km/h'],
		[3, 'knots'],
		[4, 'mph'],
		[5, 'bft'],
	]);
	settings.temperatureUnits = new Setting('temperatureUnits', 'Temperature Units', 'select', 1, temperatureChangeUnits, true, [
		[1, 'C'],
		[2, 'F'],
		[3, 'K'],
	]);
	settings.distanceUnits = new Setting('distanceUnits', 'Distance Units', 'select', 1, distanceChangeUnits, true, [
		[1, 'km'],
		[2, 'mi'],
		[3, 'ft'],
		[4, 'meters'],
		[5, 'bananas'],
	]);
	settings.pressureUnits = new Setting('pressureUnits', 'Pressure Units', 'select', 1, pressureChangeUnits, true, [
		[1, 'hPa'],
		[2, 'inHG'],
		[3, 'mmHG'],
	]);
	settings.hoursFormat = new Setting('hoursFormat', 'Hours Format', 'select', 2, hoursChangeFormat, true, [
		[1, '12-hour'],
		[2, '24-hour'],
	]);

	settings.speed = new Setting('speed', 'Speed', 'select', 1.0, null, true, [
		[0.5, 'Very Fast'],
		[0.75, 'Fast'],
		[1.0, 'Normal'],
		[1.25, 'Slow'],
		[1.5, 'Very Slow'],
	]);
	// Work Schedule: the partner's (R) schedule of each day in small under the owner's shift (On), or the big text only (Off)
	settings.personalSchedule = new Setting('personalSchedule', 'Personal Schedule', 'select', ON, null, true, [
		[ON, 'On'],
		[OFF, 'Off'],
	]);
	// Work Schedule, Gates page: only the owner's gates (On) or those of everybody (Off); set by the address, not kept in the browser
	settings.personalGates = new Setting('personalGates', 'Personal Gates', 'select', ON, null, false, [
		[ON, 'On'],
		[OFF, 'Off'],
	]);
	// only the aviation screens and the gates of everybody, for a break room (utils/work-mode.mjs); read when the data loads
	settings.workMode = new Setting('workMode', 'Work mode', 'checkbox', false, (value) => {
		document.body.classList.toggle('work-mode', !!value);
		// the work screen is always widescreen (16:9 only)
		wideScreenChange(settings.wide?.value);
	}, true);
	// the music of the Pi: the files (by default) or the Smooth FM radio. The site does not play it: the Pi reads this setting in the TV address
	// (skypaddock-musica-tocar); in work mode the radio never plays, whatever this says (only the files)
	settings.musicStream = new Setting('musicStream', 'Music from the Smooth FM radio (Pi)', 'checkbox', false, null, true);
	// dark weather screens: Off, On, or Automatic (10 minutes after the sunset until 10 minutes after the sunrise)
	settings.darkMode = new Setting('darkMode', 'Dark Mode', 'select', AUTOMATIC, setDarkMode, true, [
		[OFF, 'Off'],
		[ON, 'On'],
		[AUTOMATIC, 'Auto'],
	]);
	// string of lights along the top of every screen: Auto (1 to 25 December), On or Off
	settings.christmas = new Setting('christmas', 'Christmas Effects', 'select', AUTOMATIC, setChristmas, true, [
		[AUTOMATIC, 'Auto'],
		[ON, 'On'],
		[OFF, 'Off'],
	]);
	// the falling snow of the Christmas effects (normal mode only): off for a slow TV, the lights and the pile of snow stay
	settings.snow = new Setting('snow', 'Falling Snow (Christmas Effects)', 'checkbox', true, (value) => document.body.classList.toggle('no-snow', !value), true);
	// cobwebs in the top corners and jack-o'-lanterns over every screen: Auto (30 and 31 October), On or Off
	settings.halloween = new Setting('halloween', 'Halloween Effects', 'select', AUTOMATIC, setHalloween, true, [
		[AUTOMATIC, 'Auto'],
		[ON, 'On'],
		[OFF, 'Off'],
	]);
	settings.scanLines = new Setting('scanLines', 'Enable Scan Lines', 'checkbox', true, scanLinesChange, true);
	// analogue look (_scan-lines.scss): darker corners like a picture tube, red and blue fringe on the text like VHS
	settings.vignette = new Setting('vignette', 'Enable Vignette', 'checkbox', true, (value) => document.body.classList.toggle('vignette', !!value), true);
	settings.colorFringe = new Setting('colorFringe', 'Enable Colour Fringe on Text (VHS)', 'checkbox', true, (value) => document.body.classList.toggle('color-fringe', !!value), true);

	// Portuguese breaking news crawling in the bottom line, between the weather lines (Pi only, utils/news.mjs)
	settings.newsTicker = new Setting('newsTicker', 'Show Breaking News in the Bottom Line', 'checkbox', true, null, true);
	settings.wide = new Setting('wide', 'Widescreen', 'checkbox', true, wideScreenChange, true);
	settings.kiosk = new Setting('kiosk', 'Kiosk', 'checkbox', false, kioskChange, false);
	// last of the list, for the owner only: version, commit date and the track playing on the Pi in the bottom right corner
	// (utils/music-name.mjs), and the Status screen with the last answer of every source of the Pi service
	settings.debugMode = new Setting('debugMode', 'Debug mode', 'checkbox', false, setDebugMode, true);

	// generate html objects, in groups with a title. A setting not named here is not shown but still works: it is read from the
	// address and from the browser's storage. The owner's settings (personalSchedule, personalGates, workMode,
	// newsTicker, debugMode) are only for the Pi: they are set in the TV address (skypaddock-tv url), not on the site.
	// musicStream is on the page again: off by default, so the music is always the local files unless it is switched on
	const GROUPS = [
		['Location', ['airportIcao', 'ipmaArea', 'travelCity']],
		['Units', ['windUnits', 'temperatureUnits', 'distanceUnits', 'pressureUnits', 'hoursFormat']],
		['Rotation', ['speed']],
		['Look', ['darkMode', 'wide', 'scanLines', 'vignette', 'colorFringe']],
		['Seasons', ['christmas', 'snow', 'halloween']],
		['Music (Pi)', ['musicStream']],
		['Advanced', ['kiosk']],
	];
	const groupHtml = GROUPS.map(([title, keys]) => {
		const box = document.createElement('div');
		box.className = 'display-group';
		const heading = document.createElement('div');
		heading.className = 'display-group-title';
		heading.textContent = title;
		box.append(heading, ...keys.map((key) => settings[key].generate()).filter((el) => el));
		return box;
	});

	// write to page
	const settingsSection = document.querySelector('#settings');
	settingsSection.innerHTML = '';
	settingsSection.append(...groupHtml);
};

const setDebugMode = (value) => {
	document.body.classList.toggle('debug-mode', !!value);
	setMusicName(value);
	// later: on start-up this runs inside the constructor of the setting, and settings.debugMode is still the default one
	setTimeout(() => window.dispatchEvent(new Event('debug-mode')), 0);
};

const temperatureChangeUnits = (value) => {
	if (value) {
		document.documentElement.setAttribute('temperature-units', value);
	}
};

const distanceChangeUnits = (value) => {
	if (value) {
		document.documentElement.setAttribute('distance-units', value);
	}
};

const pressureChangeUnits = (value) => {
	if (value) {
		document.documentElement.setAttribute('pressure-units', value);
	}
};

const windUnitsChange = (value) => {
	if (value) {
		document.documentElement.setAttribute('wind-units', value);
	}
};

const hoursChangeFormat = (value) => {
	if (value) {
		document.documentElement.setAttribute('hours-format', value);
	}
};

const scanLinesChange = (value) => {
	const container = document.querySelector('#divTwc');
	// also on the page body: in kiosk mode the lines are drawn over the whole window (_scan-lines.scss)
	container.classList.toggle('scan-lines', !!value);
	document.body.classList.toggle('scan-lines', !!value);
};

const wideScreenChange = (value) => {
	const container = document.querySelector('#divTwc');
	container.classList.toggle('wide', !!value || document.body.classList.contains('work-mode'));
	// the page is scaled to its width (navigation.mjs)
	window.dispatchEvent(new Event('resize'));
};

const kioskChange = (value) => {
	const body = document.querySelector('body');
	if (value) {
		body.classList.add('kiosk');
		window.dispatchEvent(new Event('resize'));
	} else {
		body.classList.remove('kiosk');
	}
};

export default settings;
