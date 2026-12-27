// Today's Team: the people of the day in columns by shift, and who is on now (no DOM here: tests/unit/team.test.mjs)
const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

// 'now' | 'done' | 'next' for a shift (now in minutes of the day); a shift that ends before it starts goes over midnight
const state = (start, end, now) => {
	if (!start || !end) return '';
	const from = minutes(start);
	const to = minutes(end) > from ? minutes(end) : minutes(end) + 1440;
	if (now >= to) return 'done';
	return now >= from ? 'now' : 'next';
};

// one column per shift, in the order of the day (those without hours last); in a column the supervisors first, then A to Z (to find a name)
const columns = (team, now) => {
	const found = new Map();
	team.forEach((person) => {
		const known = person.start && person.end;
		const key = known ? `${person.start}-${person.end}` : 'none';
		if (!found.has(key)) found.set(key, { start: known ? person.start : null, end: known ? person.end : null, people: [] });
		found.get(key).people.push(person);
	});
	return [...found.entries()]
		.sort(([a], [b]) => (a === 'none') - (b === 'none') || a.localeCompare(b))
		.map(([, column]) => ({
			...column,
			codes: [...new Set(column.people.map((p) => p.code).filter(Boolean))].sort(),
			people: [...column.people].sort((a, b) => b.spv - a.spv || a.name.localeCompare(b.name)),
			state: state(column.start, column.end, now),
		}));
};

// how many are working now: each by their own hours when they have them
const onNow = (team, now) => team.filter((p) => state(...(p.own ?? [p.start, p.end]), now) === 'now').length;

// "09:00", "17:00" -> "9-17h"; with minutes, "9:30-17:30"
const ownLabel = ([start, end]) => {
	const short = (t) => (t.endsWith(':00') ? String(Number(t.slice(0, 2))) : `${Number(t.slice(0, 2))}:${t.slice(3)}`);
	const whole = start.endsWith(':00') && end.endsWith(':00');
	return `${short(start)}-${short(end)}${whole ? 'h' : ''}`;
};

export {
	columns, minutes, onNow, ownLabel, state,
};
