// Flyover: the Portuguese Air Force passes over Porto on a festive day. Shown from 2 days before until the time of the
// pass (utils/flyover.mjs); any other time the screen is skipped.
import { DateTime } from 'luxon';
import STATUS from './status.mjs';
import WeatherDisplay from './weatherdisplay.mjs';
import { registerDisplay } from './navigation.mjs';
import fillFooter from './utils/footer.mjs';
import {
	flyoverFor, flyoverDay, countdown, routePosition, portoTime, addFlyovers,
} from './utils/flyover.mjs';
import { LOCAL_TZ } from './utils/shifts.mjs';

const now = () => DateTime.now().setZone(LOCAL_TZ);

class Flyover extends WeatherDisplay {
	constructor(elemId, defaultActive) {
		super(elemId, 'Flyover', defaultActive);

		// set timings (seconds on screen)
		this.timing.baseDelay = 15000;
		setInterval(() => (this.active ? this.tick() : this.expire()), 1000);
	}

	async getData(_weatherParameters) {
		if (!super.getData(_weatherParameters)) return;

		// without the file the screen still has the passes written in the code
		addFlyovers(await fetch('flyovers.json', { cache: 'no-cache' }).then((r) => r.json()).catch(() => []));
		this.flyover = flyoverFor(now());
		if (!this.flyover) {
			// no screens left, as well as no data, so that the start of the rotation does not wait for this one
			this.timing.totalScreens = 0;
			this.setStatus(STATUS.noData);
			return;
		}

		this.timing.totalScreens = 1;
		this.calcNavTiming();
		this.setStatus(STATUS.loaded);
	}

	async drawCanvas() {
		super.drawCanvas();
		const { stops } = this.flyover;
		this.elem.querySelector('.announce .when').textContent = portoTime(this.flyover).replace(':', 'H');
		this.elem.querySelector('.route .stops').replaceChildren(...stops.map(([place, time]) => {
			const stop = document.createElement('div');
			stop.className = place === 'Porto' ? 'stop porto' : 'stop';
			stop.append(...[place, time].map((text) => Object.assign(document.createElement('div'), { textContent: text })));
			return stop;
		}));
		this.tick();
		fillFooter(this.elem, [], 0, 1);
		this.finishDraw();
	}

	// off the rotation as soon as the pass is over, without waiting for the next reload of the data
	expire() {
		if (!this.flyover || flyoverFor(now())) return;
		this.flyover = undefined;
		this.timing.totalScreens = 0;
		this.setStatus(STATUS.noData);
	}

	// the parts that change with the clock
	tick() {
		if (!this.flyover) return;
		const time = now();
		this.elem.querySelector('.announce .day').textContent = flyoverDay(this.flyover.date, time);
		this.elem.querySelector('.announce .left').textContent = countdown(this.flyover, time);
		const position = routePosition(this.flyover, time);
		const marker = this.elem.querySelector('.route .here');
		marker.style.display = position === null ? 'none' : 'block';
		// the middle of stop n is at (n + 0.5) / count of the width
		marker.style.left = `${((position + 0.5) / this.flyover.stops.length) * 100}%`;
	}
}

registerDisplay(new Flyover('flyover', true));
