// Disruptions (work mode): for each of the group's destinations (FRA, MUC, ZRH, GVA) the weather now, the forecast around the next flight and
// that flight, and a red band while the news speak of a French air traffic control strike (the routes cross France).
// The METARs come from metar.vatsim.net; the forecasts (TAF), the flights and the strike from the skypaddock-hub service (without it, the weather alone).
import { DateTime } from 'luxon';
import STATUS from './status.mjs';
import { json, text } from './utils/fetch.mjs';
import WeatherDisplay from './weatherdisplay.mjs';
import { registerDisplay } from './navigation.mjs';
import fillFooter from './utils/footer.mjs';
import decodeMetar from './utils/metar-decoder.mjs';
import decodeTaf from './utils/taf-decoder.mjs';
import { flightCategory, ceilingFeet } from './utils/metar-view.mjs';
import {
	AIRPORTS, severity, forecast, flightRisk, nextFlight, worst, fresh,
} from './utils/disruptions.mjs';

const PI = 'http://127.0.0.1:8095/';
const LABELS = {
	normal: 'Normal', watch: 'Watch', severe: 'Severe', done: 'Done', partial: 'Unsure',
};
// a report older than this is not "now"
const STALE_MINUTES = 90;
// the weather of now says something about a flight that leaves within these hours
const NOW_HOURS = 3;
const TAF_STALE_HOURS = 8;

const recent = (taf) => (taf && Date.now() - taf.issued < TAF_STALE_HOURS * 3600000 ? taf : null);

const el = (className, content = '') => {
	const node = document.createElement('div');
	node.className = className;
	node.textContent = content;
	return node;
};

const quietly = (promise) => promise.catch(() => null);

const getMetar = async (icao) => {
	const raw = (await quietly(text(`https://metar.vatsim.net/${icao}`)))?.trim().split('\n')[0];
	return raw ? decodeMetar(raw) : null;
};

const zoned = (date) => DateTime.fromJSDate(new Date(date)).setZone('Europe/Lisbon');
const clock = (date) => zoned(date).toFormat('HH:mm');

// from the departure to about the arrival; with no flight left, the next 6 hours
const window = (flight) => {
	const from = flight ? new Date(flight.estimated ?? flight.scheduled) : new Date();
	return [from, new Date(from.getTime() + (flight ? 3 : 6) * 3600000)];
};

// what the sky is doing, in few words, when it is no problem
const sky = (metar) => {
	const weather = (metar.weather?.[0] ?? '').toLowerCase();
	const word = [['shower', 'Showers'], ['drizzle', 'Drizzle'], ['rain', 'Rain'], ['mist', 'Mist'], ['fog', 'Fog patches'], ['haze', 'Haze']].find(([key]) => weather.includes(key));
	if (word) return word[1];
	return ceilingFeet(metar.cloudLayers) !== null ? 'Cloudy' : (metar.cloudLayers?.length && 'Some cloud') || 'Clear sky';
};

// the METAR as the screen needs it: usable only when it is recent and says how far one sees
const reading = (metar) => {
	if (!metar) return { text: 'No report', small: '' };
	const small = [metar.observed ? clock(metar.observed) : null, metar.temperature === null ? null : `${Math.round(metar.temperature)}°`].filter(Boolean);
	if (metar.ageMinutes > STALE_MINUTES) return { text: 'Old report', small: small.join('  ') };
	const found = severity(metar, flightCategory(metar));
	const bad = found.level !== 'normal';
	// wind and visibility only when they are the problem
	if (bad && /wind/i.test(found.why)) small.push(`${metar.windSpeedKt}${metar.windGustKt ? `-${metar.windGustKt}` : ''} kt`);
	if (bad && metar.visibilityMetres !== null && metar.visibilityMetres < 5000) small.push(metar.visibilityMetres < 1000 ? `${metar.visibilityMetres} m` : `${(metar.visibilityMetres / 1000).toFixed(1)} km`);
	const complete = metar.cavok || metar.visibilityMetres !== null;
	return {
		found: bad || complete ? found : null,
		text: bad ? found.why : sky(metar),
		small: small.join('  '),
	};
};

// a column of a row: a line in big letters and a small one under it
const cell = (name, big, small, level = 'normal') => {
	const box = el(`cell ${name}`);
	box.append(el(`big ${level}`, big), el('small', small));
	return box;
};

// the next flight column; `departed`: a flight to this airport has left today
const flightCell = ({ next: flight, trouble, departed }, known) => {
	if (!flight) {
		if (!known) return cell('next', 'No data', 'flights unknown');
		return cell('next', departed ? 'Departed' : 'No flight', departed ? 'no more today' : 'none listed');
	}
	const number = flight.number.replaceAll(' ', '');
	const risk = flightRisk(flight);
	const cancelled = risk.why === 'Cancelled';
	let small = String(flight.status ?? '').toLowerCase();
	if (cancelled) small = `was ${clock(flight.scheduled)}`;
	else if (flight.late >= 15) small = `+${flight.late} min, was ${clock(flight.scheduled)}`;
	const tomorrow = zoned(flight.scheduled).toISODate() > zoned(new Date()).toISODate();
	if (tomorrow) small = cancelled ? `tomorrow, was ${clock(flight.scheduled)}` : 'tomorrow';
	// a later flight in trouble matters more than this one being on time
	let { level } = risk;
	if (trouble && level === 'normal') {
		const worse = flightRisk(trouble);
		level = worse.level;
		small = `${clock(trouble.scheduled)} ${worse.why === 'Cancelled' ? 'cancelled' : 'late'}`;
	}
	const big = cancelled ? `${number} Cancelled` : `${number} ${clock(risk.why === 'Late' && flight.estimated ? flight.estimated : flight.scheduled)}`;
	const box = cell('next', big, small, risk.level);
	box.querySelector('.small').classList.add(level);
	return box;
};

// `flights`: null when the Pi did not answer with fresh ones
const row = (airport, metar, taf, flights) => {
	const known = flights !== null;
	const found = known ? nextFlight(flights, airport.iata) : { next: null, trouble: null, departed: false };
	const { next: flight, departed } = found;
	const [from, to] = window(flight);
	const now = reading(metar);
	const expected = forecast(taf, from, to);
	const soon = !flight || from - Date.now() < NOW_HOURS * 3600000;
	const risks = [flight && flightRisk(flight), found.trouble && flightRisk(found.trouble)];
	let level = worst(soon ? now.found : null, expected, ...risks)?.level ?? 'partial';
	// "normal" only when everything that could say otherwise was read
	if (level === 'normal' && !(known && now.found && expected)) level = 'partial';
	// with nothing left to leave, nothing to be alarmed about
	if (departed) level = 'done';
	const box = el(`airport ${level}`);

	const place = el('cell place');
	place.append(el('iata', airport.iata), el('level', LABELS[level]));

	let hours = '';
	if (expected) hours = [expected.note, flight ? `${clock(from)}-${clock(to)}` : 'next 6 h'].filter(Boolean).join(', ');
	const laterText = (expected && expected.why) ?? 'No forecast';

	box.append(
		place,
		// weather of hours before the flight is only for information
		cell('now', now.text, now.small, soon ? now.found?.level : 'normal'),
		cell('later', laterText, hours, expected?.level),
		flightCell(found, known),
	);
	return box;
};

class Disruptions extends WeatherDisplay {
	constructor(elemId, defaultActive) {
		super(elemId, 'Disruptions', defaultActive);
		this.timing.baseDelay = 15000;
	}

	async getData(_weatherParameters) {
		if (!super.getData(_weatherParameters)) return;
		const [metars, flights, news, tafs] = await Promise.all([
			Promise.all(AIRPORTS.map(({ icao }) => getMetar(icao))),
			quietly(json(`${PI}flights.json`, { signal: AbortSignal.timeout(5000) })),
			quietly(json(`${PI}news.json`, { signal: AbortSignal.timeout(5000) })),
			quietly(json(`${PI}taf.json`, { signal: AbortSignal.timeout(5000) })),
		]);
		this.data = {
			metars,
			// a forecast issued long ago is one the Pi could not renew
			tafs: AIRPORTS.map(({ icao }) => recent(decodeTaf(tafs?.destinations?.[icao]))),
			flights: flights && fresh(flights.flights ?? [], flights.lastUpdate ?? new Date().toISOString()) ? flights.flights ?? [] : null,
			strike: news?.atcStrike ?? null,
		};
		if (!metars.some(Boolean) && !this.data.strike) {
			this.setStatus(STATUS.failed);
			return;
		}
		this.timing.totalScreens = 1;
		this.calcNavTiming();
		this.setStatus(STATUS.loaded);
	}

	async drawCanvas() {
		super.drawCanvas();
		const {
			metars, tafs, flights, strike,
		} = this.data;
		this.elem.querySelector('.header .title.dual .top').textContent = 'Disruptions';
		this.elem.querySelector('.main.disruptions').classList.toggle('striking', !!strike);
		if (strike) this.elem.querySelector('.strike .when').textContent = `Date not confirmed - ${strike.source}, ${zoned(strike.time).toFormat('d LLL')}`;
		this.elem.querySelector('.airports').replaceChildren(...AIRPORTS.map((airport, n) => row(airport, metars[n], tafs[n], flights)));
		fillFooter(this.elem, []);
		this.finishDraw();
	}
}

// register display: on by default in work mode only (WORK_DEFAULT_ON)
registerDisplay(new Disruptions('disruptions', false));
