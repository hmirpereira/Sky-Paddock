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

// the names of the airlines that fly from Porto: the FLIC page of the airport gives only the code
const AIRLINE_NAMES = {
	'4Y': 'Discover',
	AC: 'Air Canada',
	AD: 'Azul',
	AF: 'Air France',
	AT: 'Royal Air Maroc',
	AY: 'Finnair',
	AZ: 'ITA Airways',
	BA: 'British Airways',
	BT: 'airBaltic',
	DY: 'Norwegian',
	EI: 'Aer Lingus',
	EK: 'Emirates',
	EN: 'Air Dolomiti',
	EW: 'Eurowings',
	FR: 'Ryanair',
	HV: 'Transavia',
	IB: 'Iberia',
	KL: 'KLM',
	LG: 'Luxair',
	LH: 'Lufthansa',
	LO: 'LOT',
	LS: 'Jet2',
	LX: 'Swiss',
	NI: 'Portugalia',
	OS: 'Austrian',
	S4: 'Azores Airlines',
	SK: 'SAS',
	SN: 'Brussels Airlines',
	TK: 'Turkish Airlines',
	TP: 'TAP',
	TS: 'Air Transat',
	U2: 'easyJet',
	UA: 'United',
	UX: 'Air Europa',
	V7: 'Volotea',
	VY: 'Vueling',
	W6: 'Wizz Air',
	WK: 'Edelweiss',
};

// the title of an airline: its tail, its name and a line to the end of the column
const airlineTitle = ({ code, flights }) => {
	const title = el('cancellations-airline');
	const img = document.createElement('img');
	img.className = 'tail';
	img.alt = '';
	if (AIRLINE_TAILS.includes(code)) img.src = `images/airlines/${code}.png`;
	else img.style.visibility = 'hidden';
	title.append(img, el('name', plainText(AIRLINE_NAMES[code] || flights[0].airline || code)), el('rule'));
	return title;
};

const flightRow = (flight, today) => {
	const time = DateTime.fromISO(flight.scheduled).setZone(AIRPORT_TZ);
	const day = time.hasSame(today, 'day') ? '' : time.toFormat('ccc');
	const row = el(`cancellations-row${isOurs(flight) ? ' ours' : ''}${time < today ? ' gone' : ''}`);
	// the airport by its short code (FRA); the city only when there is none
	row.append(el('time', ConversionHelpers.formatTime(time)), el('city', plainText(flight.destination || flight.destinationName || '')));
	// AeroDataBox is not sure about the cancellation
	if (flight.uncertain) row.append(el('check', '?'));
	// as on the Gates page: LH1175, without the space
	row.append(el('day', day), el('flight', flight.number.replace(' ', '')));
	return row;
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

		this.pages = pages(this.flights);
		this.timing.totalScreens = this.pages.length;

		this.calcNavTiming();
		this.setStatus(STATUS.loaded);
	}

	async drawCanvas() {
		super.drawCanvas();
		this.elem.querySelector('.header .title.dual .top').textContent = workMode() ? 'Cancelled' : placeTitle('Departures');

		const pageIndex = Math.min(Math.max(this.screenIndex, 0), this.pages.length - 1);
		const today = DateTime.now().setZone(AIRPORT_TZ);
		const board = this.elem.querySelector('.cancellations-board');
		// two columns keep their width, also on a last page that only fills one
		board.classList.toggle('single', this.pages.length === 1 && this.pages[0].length === 1);
		board.replaceChildren(...this.pages[pageIndex].map((groups) => {
			const column = el('cancellations-column');
			column.append(...groups.flatMap((group) => [airlineTitle(group), ...group.flights.map((flight) => flightRow(flight, today))]));
			return column;
		}));
		this.elem.querySelector('.cancellations-total').textContent = `${this.flights.length} cancelled`;

		fillFooter(this.elem, [], pageIndex, this.pages.length, this.lastUpdate);

		this.finishDraw();
	}
}

// register display (off by default: it only works on the Pi running skypaddock-hub)
registerDisplay(new Cancellations('cancellations', true));
