// Cancellations: which flights go on which page (no DOM here: tests/unit/cancel-pages.test.mjs)
const GROUP = ['LH', 'LX', 'OS'];
const isOurs = (flight) => GROUP.includes(flight.number.slice(0, 2));

// heights in page px, as in _cancellations.scss: the title of an airline, a flight, and the room of a column
const TITLE = 30;
const ROW = 32;
const HEIGHT = 260;

// codes of the same airline (easyJet Europe and Switzerland, Ryanair UK, Wizz Air Malta, Transavia France)
const FAMILY = {
	EC: 'U2', DS: 'U2', RK: 'FR', W4: 'W6', TO: 'HV',
};

// the flights of one airline together, the airlines in the order of their first flight, each in the order given
const groups = (flights) => {
	const byCode = new Map();
	flights.forEach((f) => {
		const prefix = f.number.slice(0, 2);
		const code = FAMILY[prefix] ?? prefix;
		if (!byCode.has(code)) byCode.set(code, []);
		byCode.get(code).push(f);
	});
	return [...byCode].map(([code, list]) => ({ code, flights: list }));
};
const height = (list) => list.reduce((sum, g) => sum + TITLE + g.flights.length * ROW, 0);

// the groups down one column after the other; room(i) is the height of column i. A group that does not fit goes on in the next
// column, with its title again
const flow = (list, room) => {
	const columns = [[]];
	let left = room(0);
	list.forEach(({ code, flights }) => {
		let rest = flights;
		while (rest.length) {
			const fits = Math.floor((left - TITLE) / ROW);
			if (fits < 1) {
				columns.push([]);
				left = room(columns.length - 1);
			} else {
				columns.at(-1).push({ code, flights: rest.slice(0, fits) });
				left -= TITLE + Math.min(fits, rest.length) * ROW;
				rest = rest.slice(fits);
			}
		}
	});
	return columns;
};

// pages of columns of { code, flights }: one column when everything fits in it, two per page otherwise. The group's airlines come
// first and stay on every page (top of the first column), unless they leave no room for the others (a strike)
const pages = (flights) => {
	const ours = groups(flights.filter(isOurs));
	const others = groups(flights.filter((f) => !isOurs(f)));
	const all = [...ours, ...others];
	if (!all.length) return [];
	if (height(all) <= HEIGHT) return [[all]];
	const pinned = others.length && height(ours) <= HEIGHT - TITLE - ROW ? ours : [];
	const columns = flow(pinned.length ? others : all, (i) => (i % 2 ? HEIGHT : HEIGHT - height(pinned)));
	return Array.from({ length: Math.ceil(columns.length / 2) }, (_, i) => {
		const page = columns.slice(i * 2, i * 2 + 2);
		page[0] = [...pinned, ...page[0]];
		return page;
	});
};

export { isOurs, pages };
