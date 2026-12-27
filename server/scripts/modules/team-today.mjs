// Today's Team (work mode only): everybody on the team roster today, one column per shift with its hours; the column of who is working now is
// bright, a finished one grey. A name on orange is a supervisor; a light blue box holds somebody's own hours ("CV8-9H": 9 to 17).
// The names and hours come from the skypaddock-hub service on the Raspberry Pi (/schedule.json, day.team); the site has no names in it.
// Anywhere else, in the other mode, or on a day without a team, the screen is skipped.
import { DateTime } from 'luxon';
import STATUS from './status.mjs';
import { json } from './utils/fetch.mjs';
import WeatherDisplay from './weatherdisplay.mjs';
import { registerDisplay } from './navigation.mjs';
import fillFooter from './utils/footer.mjs';
import { plainText } from './utils/text.mjs';
import { LOCAL_TZ } from './utils/shifts.mjs';
import { columns, onNow, ownLabel } from './utils/team.mjs';

const SERVICE_URL = 'http://127.0.0.1:8095/schedule.json';

const el = (tag, className, text = '') => {
	const node = document.createElement(tag);
	if (className) node.className = className;
	node.textContent = text;
	return node;
};

class TeamToday extends WeatherDisplay {
	constructor(elemId, defaultActive) {
		super(elemId, "Today's Team", defaultActive);

		// set timings (seconds on screen)
		this.timing.baseDelay = 20000;
	}

	// no screens left, as well as no data (as the Birthday screen does)
	skip() {
		this.timing.totalScreens = 0;
		this.setStatus(STATUS.noData);
	}

	async getData(_weatherParameters) {
		if (!super.getData(_weatherParameters)) return;

		let response;
		try {
			response = await json(SERVICE_URL, { signal: AbortSignal.timeout(5000) });
		} catch (error) {
			// not on the Pi, or the service is down: skip the screen quietly
			console.warn('Today\'s Team: schedule service not reachable', error.message);
			this.skip();
			return;
		}

		this.days = response.days ?? [];
		this.shortNames = response.nomes ?? {};

		// a Pi that does not send the team yet: the screen is skipped
		if (!this.days.some((day) => day.team?.length)) {
			this.skip();
			return;
		}

		this.timing.totalScreens = 1;
		this.calcNavTiming();
		this.setStatus(STATUS.loaded);
	}

	async drawCanvas() {
		super.drawCanvas();

		const today = DateTime.now().setZone(LOCAL_TZ);
		const team = this.days.find((day) => day.date === today.toISODate())?.team ?? [];
		const now = today.hour * 60 + today.minute;
		const main = this.elem.querySelector('.main.team-today');
		main.classList.toggle('empty', team.length === 0);

		const list = columns(team, now);
		// one line height for the whole screen, from the fullest column; more than 10 lines: that column is split in two
		const lines = (column) => column.people.reduce((n, p) => n + (p.own ? 2 : 1), 0);
		const height = Math.min(33, Math.floor(220 / Math.min(10, Math.max(1, ...list.map(lines)))));
		const container = this.elem.querySelector('.team-columns');
		// from 7 columns the hours of the headings get smaller: on the normal page they would touch each other
		container.classList.toggle('many', list.reduce((n, column) => n + (lines(column) > 10 ? 2 : 1), 0) > 6);
		container.replaceChildren(...list.map((column) => {
			// a crowded shift gets the width of two columns, for its two columns of names
			const crowded = lines(column) > 10;
			const box = el('div', `team-column ${column.state}${crowded ? ' crowded' : ''}`);
			const head = el('div', 'head');
			head.append(el('div', 'start', column.start ?? '--:--'), el('div', 'end', column.end ? `to ${column.end}` : 'no hours'));
			const people = el('div', `people${crowded ? ' split' : ''}`);
			people.style.lineHeight = `${height}px`;
			people.style.fontSize = `${Math.min(23, height - 4)}px`;
			people.append(...column.people.map((p) => {
				const person = el('div', `person${p.own ? ' own' : ''}${p.spv ? ' spv' : ''}`);
				person.append(el('span', '', plainText(this.shortNames[p.name] ?? p.name)));
				if (p.own) person.append(el('i', '', ownLabel(p.own)));
				return person;
			}));
			box.append(head, people);
			return box;
		}));
		// one size for every name: the largest at which the widest of them fits its column (a crowded column has its own)
		[false, true].forEach((split) => {
			const names = [...container.querySelectorAll(`.people${split ? '.split' : ':not(.split)'} .person span`)];
			let size = split ? 15 : Math.min(23, height - 4);
			const fits = () => names.every((name) => name.offsetWidth <= name.parentElement.clientWidth - 4);
			const apply = () => names.forEach((name) => { name.style.fontSize = `${size}px`; });
			for (apply(); size > 12 && !fits(); apply()) size -= 1;
		});

		this.elem.querySelector('.in').textContent = team.length;
		this.elem.querySelector('.on').textContent = onNow(team, now);

		fillFooter(this.elem, [], 0, 1);

		this.finishDraw();
	}
}

// register display: on by default in work mode only (WORK_DEFAULT_ON)
registerDisplay(new TeamToday('team-today', false));
