// shift times and which days of the Work Schedule are still worth showing (no page needed, so they can be tested in Node)
import { DateTime } from 'luxon';

const LOCAL_TZ = 'Europe/Lisbon';

// a shift as start and end times (a shift that ends after midnight ends on the next day)
const shiftTimes = (day) => {
	if (day.off || !day.start || !day.end) return null;
	const start = DateTime.fromISO(`${day.date}T${day.start}`, { zone: LOCAL_TZ });
	let end = DateTime.fromISO(`${day.date}T${day.end}`, { zone: LOCAL_TZ });
	if (end <= start) end = end.plus({ days: 1 });
	return { start, end };
};

// the days to keep from the Pi: from yesterday on, because a night shift that began yesterday may still be going on
const keepDays = (days, now) => {
	const yesterday = now.minus({ days: 1 }).toISODate();
	return days.filter((day) => day.date >= yesterday);
};

// is the day still worth showing: a day before today only while its shift lasts, today until its shift has ended
const stillShown = (day, now) => {
	const times = shiftTimes(day);
	const today = now.toISODate();
	if (day.date < today) return !!times && times.end > now;
	if (day.date === today) return !(times && times.end <= now);
	return true;
};

// has the last flight of the day ("19:05") left; false when no flight times are known
const departed = (day, now) => {
	const last = (day?.gates ?? []).flatMap((gate) => gate.flights ?? []).map((f) => f.etd ?? f.time ?? '').sort().at(-1);
	return !!last && DateTime.fromISO(`${day.date}T${last}`, { zone: LOCAL_TZ }) < now;
};

// Today's Team: today's, and once the last flight of the day (anybody's) has left, tomorrow's (later), when the roster has it
const teamDay = (days, now) => {
	const on = (date) => days.find((day) => day.date === date);
	const today = on(now.toISODate());
	const tomorrow = on(now.plus({ days: 1 }).toISODate());
	const later = !!tomorrow?.team?.length && departed(today && { ...today, gates: today.allGates ?? today.gates }, now);
	return { day: later ? tomorrow : today, later };
};

// the day of the Gates page: today while one of its flights has yet to leave; otherwise the next day with gates, however far
// ahead (within the days given). With no gates to show, a message instead: "Day off" (the next day, when it is off) or "No gates assigned".
// later: the day is not today. all: every gate of the day (day.allGates, mine or not) instead of mine only
const gatesDay = (allDays, now, all = false) => {
	const days = all ? allDays.map((day) => ({ ...day, gates: day.allGates ?? day.gates })) : allDays;
	const today = days.find((day) => day.date === now.toISODate());
	// gates with no flight times known stay the whole day
	if (today?.gates?.length && !departed(today, now)) return { day: today, later: false, message: '' };
	const ahead = days.filter((d) => d.date > now.toISODate() && d.gates?.length);
	if (ahead.length) return { day: ahead[0], later: true, message: '' };
	const next = days.find((d) => d.date === now.plus({ days: 1 }).toISODate());
	return { day: next, later: true, message: next?.off && !all ? 'Day off' : 'No gates assigned' };
};

// the flights of a day that have not left yet: a flight drops out of the Gates page once its departure (etd, or the time of the
// team file) has passed; one with no time known stays
const flightsToCome = (flights, date, now) => flights.filter((f) => {
	const time = f.etd ?? f.time;
	return !time || DateTime.fromISO(`${date}T${time}`, { zone: LOCAL_TZ }) >= now;
});

// the day of the Gates page for its title: "Today", "Tomorrow", or the date from two days on ("Fri 20/11")
const gatesLabel = (date, now) => {
	const ahead = Math.round(DateTime.fromISO(date, { zone: LOCAL_TZ }).startOf('day').diff(now.startOf('day'), 'days').days);
	if (ahead === 0) return 'Today';
	if (ahead === 1) return 'Tomorrow';
	return DateTime.fromISO(date, { zone: LOCAL_TZ }).toFormat('ccc dd/LL');
};

// does a shift that has not begun yet start in `hours` hours or less (one already under way does not count)
const shiftSoon = (days, now, hours = 3) => days.some((day) => {
	const times = shiftTimes(day);
	return !!times && times.start > now && times.start.diff(now, 'hours').hours <= hours;
});

// the names of a gate: the owner first and in capitals ("NUNO P"), then the partner, also in capitals, then the others as `nice` writes them.
// `me` and `partner` are the names as the roster writes them, which the Pi sends (the site has no names in it); without them, or when they are
// not on the gate, the names are as they were
const gateStaff = (names, me, nice, partner) => {
	const same = (name, who) => !!who?.trim() && name.trim().toUpperCase() === who.trim().toUpperCase();
	const pick = (who) => names.filter((name) => same(name, who)).map((name) => name.trim().toUpperCase());
	const mine = pick(me);
	const hers = pick(partner);
	const others = names.filter((name) => !same(name, me) && !same(name, partner)).map(nice);
	return [...mine, ...hers, ...others];
};

export {
	LOCAL_TZ, shiftTimes, keepDays, stillShown, gatesDay, teamDay, flightsToCome, gatesLabel, shiftSoon, gateStaff,
};
