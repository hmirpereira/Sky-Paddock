// Merry Christmas (work mode only): on 24 and 25 December (Lisbon time) a screen with a tree and the season's wishes.
// Any other day, or in the other mode, the screen is skipped.
import { DateTime } from 'luxon';
import STATUS from './status.mjs';
import WeatherDisplay from './weatherdisplay.mjs';
import { registerDisplay } from './navigation.mjs';
import fillFooter from './utils/footer.mjs';
import { isGreetingDay } from './utils/christmas.mjs';
import { LOCAL_TZ } from './utils/shifts.mjs';

class MerryChristmas extends WeatherDisplay {
	constructor(elemId, defaultActive) {
		super(elemId, 'Merry Christmas', defaultActive);

		// set timings (seconds on screen)
		this.timing.baseDelay = 15000;
	}

	async getData(_weatherParameters) {
		if (!super.getData(_weatherParameters)) return;

		if (!isGreetingDay(DateTime.now().setZone(LOCAL_TZ))) {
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
		fillFooter(this.elem, [], 0, 1);
		this.finishDraw();
	}
}

// register display: on by default in work mode only (WORK_DEFAULT_ON)
registerDisplay(new MerryChristmas('merry-christmas', false));
