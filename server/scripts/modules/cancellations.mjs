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

const SERVICE_URL = 'http://127.0.0.1:8095/cancelled.json';
const AIRPORT_TZ = 'Europe/Lisbon';
const ROWS_PER_PAGE = 6;
// tail icons drawn so far (images/airlines/<IATA>.png); other airlines show none
const TAIL_ICONS = ['LH', 'LX', 'OS', '4Y', 'SN', 'EW', 'AZ', 'TP', 'KL', 'UA', 'EC', 'U2', 'DS', 'FR', 'IB', 'TO', 'HV', 'V7'];
// the Star4000 fonts draw accented letters blank (São Paulo -> S o Paulo), so accents are removed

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
		this.lastUpdate = response.lastUpdate ? DateTime.fromISO(response.lastUpdate).setZone(AIRPORT_TZ) : null;

		// no cancellations: the screen is skipped
		if (this.flights.length === 0) {
			this.setStatus(STATUS.noData);
			return;
		}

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
			// flights after midnight show the day
			const timeText = time.hasSame(today, 'day') ? ConversionHelpers.formatTime(time) : `${time.toFormat('ccc')} ${ConversionHelpers.formatTime(time)}`;
			const row = this.fillTemplate('cancellations-row', {
				flight: flight.number,
				destination: plainText(flight.destination ?? flight.destinationName ?? ''),
				// "?" when AeroDataBox is not sure about the cancellation
				time: `${timeText}${flight.uncertain ? '?' : ''}`,
			});
			const airline = flight.number.slice(0, 2);
			const tail = row.querySelector('.tail');
			if (TAIL_ICONS.includes(airline)) tail.src = `images/airlines/${airline}.png`;
			else tail.style.visibility = 'hidden';
			return row;
		});

		const list = this.elem.querySelector('.cancellations-lines');
		list.innerHTML = '';
		list.append(...lines);
		// a destination wider than its column gets a smaller font until it fits whole (work mode: the column is wide, but a name may still be longer)
		// (work mode only; down to 18 pt, with the name lowered to stay on the line of its neighbours: 4 px at 24 pt)
		if (workMode()) {
			list.querySelectorAll('.destination').forEach((dest) => {
				for (let size = 24; dest.scrollWidth > dest.clientWidth && size > 18; size -= 1) {
					dest.style.fontSize = `${size - 1}pt`;
					dest.style.top = `${4 + (25 - size) * 0.67}px`;
				}
			});
		}

		fillFooter(this.elem, [...(this.lastUpdate ? [`Updated ${ConversionHelpers.formatTime(this.lastUpdate)}`] : [])], pageIndex, this.pages.length);

		this.finishDraw();
	}
}

// register display (off by default: it only works on the Pi running skypaddock-hub)
registerDisplay(new Cancellations('cancellations', false));
