// cancelled departures from the local airport (set on the Pi), all airlines
// Comes from the same skypaddock-hub service on the Raspberry Pi as the Departures screen. The list is
// only refreshed when the service calls AeroDataBox for the Lufthansa Group flights (no extra calls),
// so the footer shows when it was last updated. Anywhere else this screen is skipped.
import { DateTime } from 'luxon';
import STATUS from './status.mjs';
import { json } from './utils/fetch.mjs';
import WeatherDisplay from './weatherdisplay.mjs';
import { registerDisplay } from './navigation.mjs';
import { loadAirportCity, placeTitle } from './utils/local-place.mjs';
import { workMode } from './utils/work-mode.mjs';
import ConversionHelpers from './utils/conversionHelpers.mjs';
import fillFooter from './utils/footer.mjs';
import { plainText } from './utils/text.mjs';
import AIRLINE_TAILS from './utils/airline-tails.mjs';
import { isOurs, pages } from './utils/cancel-pages.mjs';

const SERVICE_URL = 'http://127.0.0.1:8095/cancelled.json';
const AIRPORT_TZ = 'Europe/Lisbon';

const el = (className, text = '') => {
	const node = document.createElement('div');
	node.className = className;
	node.textContent = text;
	return node;
};

const tailImage = (number) => {
	const airline = number.slice(0, 2);
	const img = document.createElement('img');
	img.className = 'tail';
	img.alt = '';
	if (AIRLINE_TAILS.includes(airline)) img.src = `images/airlines/${airline}.png`;
	else img.style.visibility = 'hidden';
	return img;
};

// a card (the group's flights) or a small row (the others)
const flightBox = (flight, today, card) => {
	const time = DateTime.fromISO(flight.scheduled).setZone(AIRPORT_TZ);
	const later = !time.hasSame(today, 'day');
	const day = later && time.hasSame(today.plus({ days: 1 }), 'day') && card ? 'tomorrow' : (later && time.toFormat('ccc')) || '';
	const box = el(`cancellations-row${card ? ' card' : ''}${isOurs(flight) ? ' ours' : ''}${time < today ? ' gone' : ''}`);
	// as on the Gates page: LH1175, without the space
	const number = el('flight', flight.number.replace(' ', ''));
	const clock = el('time', ConversionHelpers.formatTime(time));
	// the airport by its short code (FRA); the city only when there is none
	const city = el('city', plainText(flight.destination || flight.destinationName || ''));
	if (card) {
		const bottom = el('bottom');
		bottom.append(city);
		// AeroDataBox is not sure about the cancellation
		if (flight.uncertain) bottom.append(el('check', 'unconfirmed'));
		bottom.append(el('day', day));
		box.append(tailImage(flight.number), number, clock, bottom);
	} else {
		box.append(tailImage(flight.number), clock, city);
		// no room for the word in a row: a question mark
		if (flight.uncertain) box.append(el('check', '?'));
		box.append(el('day', day), number);
	}
	return box;
};

class Cancellations extends WeatherDisplay {
	constructor(elemId, defaultActive) {
		super(elemId, 'Cancellations', defaultActive);

		// set timings (seconds on screen)
		this.timing.baseDelay = 10000;
	}

	async getData(_weatherParameters) {
		if (!super.getData(_weatherParameters)) return;

		let response;
		try {
			response = await json(SERVICE_URL, { signal: AbortSignal.timeout(5000) });
		} catch (error) {
			// not on the Pi, or the service is down: skip the screen quietly
			console.warn('Cancellations: flight service not reachable', error.message);
			this.setStatus(STATUS.noData);
			return;
		}

		await loadAirportCity();

		// cancellations of today (Portuguese time) and later; the service already drops older days
		const today = DateTime.now().setZone(AIRPORT_TZ).startOf('day');
		this.flights = (response.flights ?? [])
			.filter((flight) => DateTime.fromISO(flight.scheduled) >= today)
			.sort((a, b) => Date.parse(a.scheduled) - Date.parse(b.scheduled));

		// no cancellations: the screen is skipped
		if (this.flights.length === 0) {
			this.setStatus(STATUS.noData);
			return;
		}

		this.lastUpdate = response.lastUpdate ? DateTime.fromISO(response.lastUpdate).setZone(AIRPORT_TZ) : null;

		this.pages = pages(this.flights, workMode() ? 2 : 1);
		this.timing.totalScreens = this.pages.length;

		this.calcNavTiming();
		this.setStatus(STATUS.loaded);
	}

	async drawCanvas() {
		super.drawCanvas();
		this.elem.querySelector('.header .title.dual .top').textContent = workMode() ? 'Cancelled' : placeTitle('Departures');

		const pageIndex = Math.min(Math.max(this.screenIndex, 0), this.pages.length - 1);
		const today = DateTime.now().setZone(AIRPORT_TZ);
		const { cards, rows } = this.pages[pageIndex];

		const cardList = this.elem.querySelector('.cancellations-cards');
		cardList.classList.toggle('single', cards.length === 1);
		cardList.classList.toggle('double', cards.length > 2);
		cardList.replaceChildren(...cards.map((flight) => flightBox(flight, today, true)));
		const rowList = this.elem.querySelector('.cancellations-rows');
		// read down the first column, then the second
		rowList.style.gridTemplateRows = `repeat(${Math.ceil(rows.length / (workMode() ? 2 : 1))}, 36px)`;
		rowList.replaceChildren(...rows.map((flight) => flightBox(flight, today, false)));
		this.elem.querySelector('.cancellations-total').textContent = `${this.flights.length} cancelled`;

		fillFooter(this.elem, [], pageIndex, this.pages.length, this.lastUpdate);

		this.finishDraw();
	}
}

// register display (off by default: it only works on the Pi running skypaddock-hub)
registerDisplay(new Cancellations('cancellations', true));
