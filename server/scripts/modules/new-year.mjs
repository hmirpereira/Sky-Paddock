// Happy New Year (work mode only, Lisbon time): on 31 December a countdown to midnight, then and on 1 January fireworks and the
// new year's wishes.
// Any other day, or in the other mode, the screen is skipped.
import { DateTime } from 'luxon';
import STATUS from './status.mjs';
import WeatherDisplay from './weatherdisplay.mjs';
import { registerDisplay } from './navigation.mjs';
import fillFooter from './utils/footer.mjs';
import newYear, { countdown } from './utils/new-year.mjs';
import { LOCAL_TZ } from './utils/shifts.mjs';

class NewYear extends WeatherDisplay {
	constructor(elemId, defaultActive) {
		super(elemId, 'Happy New Year', defaultActive);

		// set timings (seconds on screen)
		this.timing.baseDelay = 15000;
	}

	async getData(_weatherParameters) {
		if (!super.getData(_weatherParameters)) return;

		if (!newYear(DateTime.now().setZone(LOCAL_TZ))) {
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
		this.tick();
		// the countdown runs while the page is open, and turns into the wishes at midnight by itself
		this.timer ??= setInterval(() => this.tick(), 1000);
		fillFooter(this.elem, [], 0, 1);
		this.finishDraw();
	}

	tick() {
		const now = newYear(DateTime.now().setZone(LOCAL_TZ));
		if (!now) return; // 2 January: the next data refresh takes the screen out
		const eve = now.left > 0;
		this.elem.querySelector('.main').classList.toggle('eve', eve);
		this.elem.querySelector('.header .title .top').textContent = eve ? 'New Year\'s Eve' : 'Happy New Year';
		this.elem.querySelector('.greeting').textContent = eve ? `Faltam para ${now.year}` : 'Feliz Ano Novo';
		this.flaps(eve ? countdown(now.left) : String(now.year));
		this.elem.querySelector('.from').textContent = now.year - 1;
		this.elem.querySelector('.to').textContent = now.year;
		// the plane flies from one year to the other along the last day
		this.elem.querySelector('.path').style.setProperty('--flown', Math.max(0, 1 - now.left / 86_400_000));
	}

	// one split flap for each digit; the ones that change turn over
	flaps(text) {
		const board = this.elem.querySelector('.year');
		if (board.children.length !== text.length) board.innerHTML = [...text].map((c) => `<span class="${c === ':' ? 'sep' : 'flap'}"></span>`).join('');
		[...text].forEach((c, i) => {
			const flap = board.children[i];
			if (flap.textContent === c) return;
			if (flap.textContent) flap.animate([{ transform: 'scaleY(0.1)' }, { transform: 'none' }], 220);
			flap.textContent = c;
		});
	}
}

// register display: on by default in work mode only (WORK_DEFAULT_ON)
registerDisplay(new NewYear('new-year', false));
