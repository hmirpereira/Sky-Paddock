// Birthday (work mode only): on the day somebody of the shift roster has a birthday (the roster marks it with "S3/ANIV" or "ANIV"), a screen
// with a cake, the name or names on its plaque and "Wish him/her/them a happy birthday today!" on confetti. The names come from the
// skypaddock-hub service on the Raspberry Pi (/schedule.json, day.birthdays, from the private roster file and the private names file);
// the site has no names in it. Anywhere else, in the other mode, or on a day with no birthday, the screen is skipped.
import { DateTime } from 'luxon';
import STATUS from './status.mjs';
import { json } from './utils/fetch.mjs';
import WeatherDisplay from './weatherdisplay.mjs';
import { registerDisplay } from './navigation.mjs';
import fillFooter from './utils/footer.mjs';
import { plainText } from './utils/text.mjs';
import { LOCAL_TZ } from './utils/shifts.mjs';

const SERVICE_URL = 'http://127.0.0.1:8095/schedule.json';
const SVG = 'http://www.w3.org/2000/svg';
const COLOURS = ['#ffad00', '#ffffff', '#a9c4ef', '#2f6be0', '#ff4f6d', '#3ddc84', '#ffd84a', '#c77dff'];

const svgEl = (name, attrs = {}, text = '') => {
	const el = document.createElementNS(SVG, name);
	Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
	el.textContent = text;
	return el;
};

// confetti over the whole page (854 x 310), new at random each time the screen is drawn: pieces, dots and little streamers
const confetti = (svg) => {
	const pick = () => COLOURS[Math.floor(Math.random() * COLOURS.length)];
	const pieces = [];
	for (let i = 0; i < 130; i += 1) {
		const x = Math.random() * 854;
		const y = Math.random() * 310;
		if (Math.random() < 0.2) {
			pieces.push(svgEl('circle', {
				cx: x, cy: y, r: 1.5 + Math.random() * 1.8, fill: pick(),
			}));
		} else {
			pieces.push(svgEl('rect', {
				x, y, width: 3 + Math.random() * 5, height: 2 + Math.random() * 3, fill: pick(), transform: `rotate(${Math.floor(Math.random() * 180)} ${x} ${y})`,
			}));
		}
	}
	for (let i = 0; i < 12; i += 1) {
		const x = Math.random() * 830;
		const y = 10 + Math.random() * 290;
		pieces.push(svgEl('path', {
			d: `M${x} ${y} q 6 -7 12 0 t 12 0`, fill: 'none', stroke: pick(), 'stroke-width': 1.6, 'stroke-linecap': 'round', transform: `rotate(${Math.floor(Math.random() * 90 - 45)} ${x} ${y})`,
		}));
	}
	svg.replaceChildren(...pieces);
};

// the title and the names on the plaque of the cake (units of the 220 x 240 drawing; the plaque is 148 x 54): the names smaller the more they are
const drawPlaque = (group, list) => {
	// more than three do not fit the plaque in letters that can be read: it says how many
	const names = list.length > 3 ? [`${list.length} birthdays`] : list;
	const lineHeight = Math.min(26, Math.floor(30 / names.length));
	const texts = [
		svgEl('text', { x: 110, y: 161, 'font-size': 13 }, 'Happy Birthday'),
		svgEl('rect', {
			x: 60, y: 165, width: 100, height: 1.5, fill: '#0b2470', opacity: 0.35,
		}),
		...names.map((name, i) => svgEl('text', { x: 110, y: 168 + lineHeight * (i + 0.85), 'font-size': Math.round(lineHeight * 0.95) }, name)),
	];
	group.replaceChildren(...texts);
	// a name wider than the plaque (136 units) gets smaller until it fits
	group.querySelectorAll('text').forEach((text) => {
		for (let size = Number(text.getAttribute('font-size')); text.getComputedTextLength() > 136 && size > 6; size -= 1) text.setAttribute('font-size', size - 1);
	});
};

class Birthday extends WeatherDisplay {
	constructor(elemId, defaultActive) {
		super(elemId, 'Birthday', defaultActive);

		// set timings (seconds on screen)
		this.timing.baseDelay = 15000;
	}

	// no screens left, as well as no data: this is the first screen of the rotation, and the start waits for a first screen that has some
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
			console.warn('Birthday: schedule service not reachable', error.message);
			this.skip();
			return;
		}

		const today = DateTime.now().setZone(LOCAL_TZ).toISODate();
		this.people = (response.days ?? []).find((day) => day.date === today)?.birthdays ?? [];

		// nobody has a birthday today: the screen is skipped
		if (this.people.length === 0) {
			this.skip();
			return;
		}

		this.timing.totalScreens = 1;
		this.calcNavTiming();
		this.setStatus(STATUS.loaded);
	}

	async drawCanvas() {
		super.drawCanvas();

		const names = this.people.map((person) => plainText(person.name));
		// "them" for more than one person; for one, what the private names file says (them when it says nothing)
		const pronoun = this.people.length === 1 ? this.people[0].pronoun : 'them';

		confetti(this.elem.querySelector('.confetti'));
		drawPlaque(this.elem.querySelector('.plaque'), names);

		// the names: one per line, the biggest size that fits the height (66 px lines for one, down as they grow, in 160 px) and the width
		const list = this.elem.querySelector('.names');
		const lineHeight = Math.min(66, Math.floor(160 / names.length));
		list.replaceChildren(...names.map((name) => {
			const line = document.createElement('div');
			line.textContent = name;
			line.style.lineHeight = `${lineHeight}px`;
			line.style.fontSize = `${Math.round(lineHeight * (names.length > 1 ? 0.85 : 0.92))}px`;
			return line;
		}));
		const room = this.elem.querySelector('.wish').clientWidth;
		list.querySelectorAll('div').forEach((line) => {
			const text = document.createElement('span');
			text.textContent = line.textContent;
			line.replaceChildren(text);
			for (let size = parseInt(line.style.fontSize, 10); text.offsetWidth > room && size > 10; size -= 1) line.style.fontSize = `${size - 1}px`;
		});
		this.elem.querySelector('.line').textContent = `Wish ${pronoun} a happy birthday today!`;

		fillFooter(this.elem, [], 0, 1);

		this.finishDraw();
	}
}

// register display. PENDING, NOT FINISHED: off by default, so it is not in the rotation; turn it on in the address (settings-birthday-checkbox=true)
// to try it. Work mode only, and only on a day with a birthday. What is left: docs-src/screens/aviation.md
registerDisplay(new Birthday('birthday', false));
