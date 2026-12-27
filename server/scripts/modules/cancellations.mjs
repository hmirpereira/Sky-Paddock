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

const SERVICE_URL = 'http://127.0.0.1:8095/cancelled.json';
const AIRPORT_TZ = 'Europe/Lisbon';
const ROWS_PER_PAGE = 6;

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

		this.pages = [];
		const pageCount = Math.ceil(this.flights.length / ROWS_PER_PAGE);
		const perPage = Math.ceil(this.flights.length / pageCount);
		for (let i = 0; i < this.flights.length; i += perPage) this.pages.push(this.flights.slice(i, i + perPage));
		this.timing.totalScreens = this.pages.length;

		this.calcNavTiming();
		this.setStatus(STATUS.loaded);
	}

	async drawCanvas() {
		super.drawCanvas();
		this.elem.querySelector('.header .title.dual .top').textContent = workMode() ? 'Cancelled' : placeTitle('Departures');

		const pageIndex = Math.min(Math.max(this.screenIndex, 0), this.pages.length - 1);
		const today = DateTime.now().setZone(AIRPORT_TZ);

		const lines = this.pages[pageIndex].map((flight) => {
			const time = DateTime.fromISO(flight.scheduled).setZone(AIRPORT_TZ);
			const city = plainText(flight.destinationName || flight.destination || '');
			const row = this.fillTemplate('cancellations-row', {
				// as on the Gates page: LH1175, without the space
				flight: flight.number.replace(' ', ''),
				city,
				code: flight.destinationName ? plainText(flight.destination ?? '') : '',
				// flights after midnight show the day
				day: time.hasSame(today, 'day') ? '' : time.toFormat('ccc'),
				clock: ConversionHelpers.formatTime(time),
			});
			// its hour has passed: still cancelled, but no longer the news
			row.classList.toggle('gone', time < today);
			// tomorrow's: the day takes room from the city
			row.classList.toggle('later', !time.hasSame(today, 'day'));
			// AeroDataBox is not sure about the cancellation: the doubt takes the place of the airport code (the city says where)
			row.querySelector(flight.uncertain ? '.code' : '.check').remove();
			const airline = flight.number.slice(0, 2);
			const tail = row.querySelector('.tail');
			if (AIRLINE_TAILS.includes(airline)) tail.src = `images/airlines/${airline}.png`;
			else tail.style.visibility = 'hidden';
			return row;
		});

		const list = this.elem.querySelector('.cancellations-lines');
		list.innerHTML = '';
		list.append(...lines);
		// a city wider than the room left to it gets a smaller font, down to 16 pt, before it is cut with an ellipsis
		// (measured when the page has a size, and again when the font arrives: the fallback font is wider)
		const fit = () => list.querySelectorAll('.city').forEach((city) => {
			if (!city.clientWidth) return;
			city.style.fontSize = '';
			for (let size = 24; city.scrollWidth > city.clientWidth && size > 16; size -= 1) city.style.fontSize = `${size - 1}pt`;
		});
		fit();
		document.fonts?.ready.then(fit);

		fillFooter(this.elem, [], pageIndex, this.pages.length, this.lastUpdate);

		this.finishDraw();
	}
}

// register display (off by default: it only works on the Pi running skypaddock-hub)
registerDisplay(new Cancellations('cancellations', true));
