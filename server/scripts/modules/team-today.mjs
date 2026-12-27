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
import { LOCAL_TZ, teamDay } from './utils/shifts.mjs';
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
		const { day, later } = teamDay(this.days, today);
		const team = day?.team ?? [];
		// tomorrow's team: nobody is on yet and nothing has finished
		const now = later ? -1 : today.hour * 60 + today.minute;
		const main = this.elem.querySelector('.main.team-today');
		main.classList.toggle('empty', team.length === 0);
		main.classList.toggle('later', later);
		this.elem.querySelector('.header .title.dual .top').textContent = later ? "Tomorrow's Team" : "Today's Team";
		this.elem.querySelector('.day-word').textContent = later ? `people - ${DateTime.fromISO(day.date).toFormat('ccc d LLL')}` : 'in today';

		const list = columns(team, now);
		// one line height for the whole screen, from the tallest column; a column of more than 10 lines is split in two
		const lines = (column) => column.people.reduce((n, p) => n + (p.own ? 2 : 1), 0);
		// a split column has half the rows, so the names of the whole screen can be bigger
		// (own hours take two lines that stay together, so such a column may need one row more)
		const rows = (column) => (lines(column) > 10 ? Math.ceil(lines(column) / 2) + (column.people.some((p) => p.own) ? 1 : 0) : lines(column));
		const height = Math.min(36, Math.floor(220 / Math.max(1, ...list.map(rows))));
		const container = this.elem.querySelector('.team-columns');
		// from 7 columns the hours of the headings get smaller: on the normal page they would touch each other
		container.classList.toggle('many', list.reduce((n, column) => n + (lines(column) > 10 ? 2 : 1), 0) > 6);
		container.replaceChildren(...list.map((column) => {
			// a crowded shift gets the width of two columns, for its two columns of names
			const crowded = lines(column) > 10;
			const box = el('div', `team-column ${column.state}${crowded ? ' crowded' : ''}`);
			// a column with long names is wider, so that one long name does not make all the names small
			const longest = Math.max(7, ...column.people.map((p) => (this.shortNames[p.name] ?? p.name).length));
			box.style.flexGrow = longest * (crowded ? 2 : 1);
			const head = el('div', 'head');
			// the shift code big and the hours small; a Pi that sends no codes yet shows the hours as before
			const { codes, start, end } = column;
			const hours = start ? `${start}-${end}` : 'no hours';
			if (codes.length) {
				const small = el('div', 'end');
				// two spans: on the normal page with many columns they go one above the other (_team-today.scss)
				if (start) small.append(el('span', '', start), el('span', '', end));
				else small.textContent = hours;
				head.append(el('div', `start${codes.length > 1 ? ' two' : ''}`, codes.join('/')), small);
			} else head.append(el('div', 'start', start ?? '--:--'), el('div', 'end', end ? `to ${end}` : hours));
			const people = el('div', `people${crowded ? ' split' : ''}`);
			people.style.lineHeight = `${height}px`;
			people.style.fontSize = `${Math.min(26, height - 4)}px`;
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
			let size = Math.min(split ? 20 : 26, height - 4);
			const fits = () => names.every((name) => name.offsetWidth <= name.parentElement.clientWidth - 4);
			// the size goes on the list, not on the name: a smaller name inside a bigger line makes the row taller than planned
			const apply = () => names.forEach((name) => { name.closest('.people').style.fontSize = `${size}px`; });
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
