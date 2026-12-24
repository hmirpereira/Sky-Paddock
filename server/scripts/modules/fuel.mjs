// Gasoleo: whether diesel goes up or down next week and the price at the pumps chosen on the Pi. The skypaddock-hub service serves
// /fuel.json (its stations are configured on the Pi only); anywhere else, or with no station, the screen is skipped.
import STATUS from './status.mjs';
import { json } from './utils/fetch.mjs';
import WeatherDisplay from './weatherdisplay.mjs';
import { registerDisplay } from './navigation.mjs';
import fillFooter from './utils/footer.mjs';
import { headline, weekOf, rows } from './utils/fuel.mjs';

const SERVICE_URL = 'http://127.0.0.1:8095/fuel.json';

class Fuel extends WeatherDisplay {
	constructor(elemId, defaultActive) {
		super(elemId, 'Gasoleo', defaultActive);
		this.timing.baseDelay = 15000;
	}

	async getData(weatherParameters) {
		if (!super.getData(weatherParameters)) return;

		this.fuel = await json(SERVICE_URL, { signal: AbortSignal.timeout(5000) }).catch((error) => {
			console.error('Gasoleo: no data from the Pi', error);
			return null;
		});
		if (!this.fuel?.stations?.length) {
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
		const { forecast, stations } = this.fuel;
		const { text, direction, source } = headline(forecast);
		this.elem.querySelector('.week').textContent = forecast ? weekOf(forecast.week) : 'Proxima semana';
		const change = this.elem.querySelector('.change');
		change.className = `change ${direction}`;
		change.querySelector('span').textContent = text;
		this.elem.querySelector('.source').textContent = source;
		this.elem.querySelector('.prices').replaceChildren(...rows(stations).map((cells, index) => {
			const row = document.createElement('div');
			row.className = index === 0 ? 'row head' : 'row';
			row.append(...cells.map((cell) => Object.assign(document.createElement('div'), { textContent: cell })));
			return row;
		}));
		fillFooter(this.elem, [], 0, 1);
		this.finishDraw();
	}
}

// register display: on by default, it only has something to show on a Pi with stations configured (not a work mode screen)
registerDisplay(new Fuel('fuel', true));
