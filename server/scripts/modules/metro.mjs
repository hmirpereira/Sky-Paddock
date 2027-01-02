// the next departures of the Porto metro from the airport station (line E)
// The timetable of Metro do Porto (planned times, not live) comes from the skypaddock-hub service on the Raspberry Pi, which
// downloads it once a day. Anywhere else the service is not reachable and this screen is skipped.
import { DateTime } from 'luxon';
import STATUS from './status.mjs';
import { json } from './utils/fetch.mjs';
import WeatherDisplay from './weatherdisplay.mjs';
import { registerDisplay } from './navigation.mjs';
import ConversionHelpers from './utils/conversionHelpers.mjs';
import fillFooter from './utils/footer.mjs';
import { plainText } from './utils/text.mjs';
import { upcoming } from './utils/metro-due.mjs';

const SERVICE_URL = 'http://127.0.0.1:8095/metro.json';
const ZONE = 'Europe/Lisbon';

class Metro extends WeatherDisplay {
	constructor(elemId, defaultActive) {
		super(elemId, 'Next Metro', defaultActive);
		this.timing.baseDelay = 10000;
	}

	async getData(_weatherParameters) {
		if (!super.getData(_weatherParameters)) return;

		try {
			this.data = await json(SERVICE_URL, { signal: AbortSignal.timeout(5000) });
		} catch (error) {
			// not on the Pi, or the service is down: skip the screen quietly
			console.warn('Next Metro: service not reachable', error.message);
			this.setStatus(STATUS.noData);
			return;
		}

		if (!upcoming(this.data?.departures ?? [], Date.now()).length) {
			this.setStatus(STATUS.noData);
			return;
		}
		this.timing.totalScreens = 1;
		this.calcNavTiming();
		this.setStatus(STATUS.loaded);
	}

	async drawCanvas() {
		super.drawCanvas();

		const clock = (value) => ConversionHelpers.formatTime(DateTime.fromISO(value).setZone(ZONE));
		const rows = upcoming(this.data.departures, Date.now()).map((d) => this.fillTemplate('metro-row', {
			time: clock(d.time),
			to: plainText(d.to),
			via: d.via ?? '',
			due: d.due,
		}));
		this.elem.querySelector('.metro-rows').replaceChildren(...rows);
		// a strike warning over the table, when the service sends one (nothing is reserved on a normal day)
		const notice = plainText(this.data.notice ?? '');
		this.elem.querySelector('.metro-notice').textContent = notice;
		this.elem.querySelector('.main.metro').classList.toggle('strike', !!notice);
		// "Updated 12:57", as on the Departures screen
		fillFooter(this.elem, [], 0, 1, this.data.updated ? DateTime.fromISO(this.data.updated).setZone(ZONE) : null);

		this.finishDraw();
	}
}

// off by default outside work mode: it only works on the Pi running skypaddock-hub, and is for the break room
registerDisplay(new Metro('metro', false));
