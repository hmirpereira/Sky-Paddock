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

// an Ops shift (OM8, ON8, OV8) goes into the check-in column it is most like: same letter, the same length first, then the
// nearest start; with its hours under the name when it starts at another time. Without such a column it keeps its own
const withOps = (team) => {
	const checkIn = team.filter((p) => /^C[MNV]\d/.test(p.code ?? '') && p.start && p.end);
	return team.map((person) => {
		const [, letter, length] = /^O([MNV])(\d)/.exec(person.code ?? '') ?? [];
		if (!letter) return person;
		const distance = (p) => (p.code[2] === length ? 0 : 1440) + Math.abs(minutes(p.start) - minutes(person.start ?? p.start));
		const [like] = checkIn.filter((p) => p.code[1] === letter).sort((a, b) => distance(a) - distance(b));
		if (!like) return { ...person, ops: true };
		const differs = person.start && person.start !== like.start;
		return {
			...person, ops: true, code: null, start: like.start, end: like.end, own: person.own ?? (differs ? [person.start, person.end] : null),
		};
	});
};

// one column per start time (only the start is shown), in the order of the day (those without hours last); in a column the
// supervisors first, then A to Z (to find a name), the Ops people always last. The column is done when the last of its shifts has ended
const columns = (team, now) => {
	const found = new Map();
	withOps(team).forEach((person) => {
		const known = person.start && person.end;
		const key = known ? person.start : 'none';
		if (!found.has(key)) found.set(key, { start: known ? person.start : null, people: [] });
		// own hours that start with the column have nothing to add
		found.get(key).people.push(known && person.own?.[0] === person.start ? { ...person, own: null } : person);
	});
	return [...found.entries()]
		.sort(([a], [b]) => (a === 'none') - (b === 'none') || a.localeCompare(b))
		.map(([, column]) => {
			const length = (end) => (minutes(end) - minutes(column.start) + 1440) % 1440 || 1440;
			const [end = null] = column.start ? column.people.map((p) => p.end).filter(Boolean).sort((a, b) => length(b) - length(a)) : [];
			return {
				...column,
				end,
				codes: [...new Set(column.people.map((p) => p.code).filter(Boolean))].sort(),
				people: [...column.people].sort((a, b) => !!a.ops - !!b.ops || b.spv - a.spv || a.name.localeCompare(b.name)),
				state: state(column.start, end, now),
			};
		});
};

// how many are working now: each by their own hours when they have them
const onNow = (team, now) => team.filter((p) => state(...(p.own ?? [p.start, p.end]), now) === 'now').length;

// only the time somebody starts: "09:00" -> "9h", "09:30" -> "9:30"
const ownLabel = ([start]) => (start.endsWith(':00') ? `${Number(start.slice(0, 2))}h` : `${Number(start.slice(0, 2))}:${start.slice(3)}`);

export {
	columns, minutes, onNow, ownLabel, state,
};
