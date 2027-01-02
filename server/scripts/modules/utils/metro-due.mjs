// Next Metro: the departures still to leave and how long until each (no DOM: tests/unit/metro-due.test.mjs)
const SHOWN = 5;

// minutes to a departure as the screen writes them: "Now", "6 min", "5h24" (the first train of the morning, late at night)
const due = (minutes) => {
	if (minutes < 1) return 'Now';
	if (minutes < 60) return `${minutes} min`;
	return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`;
};

// the next departures, with "due"; one that left less than a minute ago is still there as "Now"
const upcoming = (departures, now) => departures
	.map((d) => ({ ...d, minutes: Math.floor((Date.parse(d.time) - now) / 60_000) }))
	.filter((d) => d.minutes >= -1)
	.slice(0, SHOWN)
	.map((d) => ({ ...d, due: due(d.minutes) }));

export { due, upcoming };
