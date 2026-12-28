// Cancellations: which flights go on which page (no DOM here: tests/unit/cancel-pages.test.mjs)
const GROUP = ['LH', 'LX', 'OS'];
const isOurs = (flight) => GROUP.includes(flight.number.slice(0, 2));

// pages of even size, none longer than `size`
const chunk = (list, size) => {
	const per = Math.ceil(list.length / Math.ceil(list.length / size));
	return Array.from({ length: Math.ceil(list.length / per) }, (_, i) => list.slice(i * per, (i + 1) * per));
};

// The group's flights stay at the top of every page and the others take turns under them. With more than `rows - 2` of them
// (a strike) they cannot all stay and still leave room: they come first and are paged like the rest
const pages = (flights, rows = 6) => {
	const ours = flights.filter(isOurs);
	const others = flights.filter((f) => !isOurs(f));
	if (ours.length > rows - 2) return chunk([...ours, ...others], rows);
	if (!others.length) return ours.length ? [ours] : [];
	return chunk(others, rows - ours.length).map((page) => [...ours, ...page]);
};

export { isOurs, pages };
