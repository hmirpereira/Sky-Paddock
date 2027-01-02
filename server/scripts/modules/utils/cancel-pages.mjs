// Cancellations: which flights go on which page (no DOM here: tests/unit/cancel-pages.test.mjs)
const GROUP = ['LH', 'LX', 'OS'];
const isOurs = (flight) => GROUP.includes(flight.number.slice(0, 2));

// lines of small rows that fit under no card, one row of cards and two rows of cards
const LINES = [7, 4, 2];
// cards are two across, so more than this many of the group cannot all stay (a strike)
const MAX_CARDS = 4;

// pages of even size, none longer than `size`
const chunk = (list, size) => {
	const per = Math.ceil(list.length / Math.ceil(list.length / size));
	return Array.from({ length: Math.ceil(list.length / per) }, (_, i) => list.slice(i * per, (i + 1) * per));
};

// the flights of one airline together, the airlines in the order of their first flight, each in the order given
const byAirline = (list) => {
	const codes = list.map((f) => f.number.slice(0, 2));
	return [...list].sort((a, b) => codes.indexOf(a.number.slice(0, 2)) - codes.indexOf(b.number.slice(0, 2)));
};

// [{ cards, rows }]: the group's flights are cards that stay on every page and the others take turns in the rows under them,
// `columns` across. With too many of the group for cards, they come first in the rows and are paged like the rest
const pages = (flights, columns = 2) => {
	const ours = byAirline(flights.filter(isOurs));
	const others = byAirline(flights.filter((f) => !isOurs(f)));
	if (ours.length > MAX_CARDS) return chunk([...ours, ...others], LINES[0] * columns).map((rows) => ({ cards: [], rows }));
	if (!others.length) return ours.length ? [{ cards: ours, rows: [] }] : [];
	return chunk(others, LINES[Math.ceil(ours.length / 2)] * columns).map((rows) => ({ cards: ours, rows }));
};

export { isOurs, pages };
