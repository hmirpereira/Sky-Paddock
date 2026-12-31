// Portuguese Air Force flyovers: estimated Lisbon times as published by the press, typed in by hand.
// Shown from 2 days before until the minute of the pass over Porto is gone.
// No accents in any text: the Star4000 fonts have none.
export const FLYOVERS = [{
	date: '2026-12-24',
	stops: [
		['Figueira', '11:03'], ['Coimbra', '11:07'], ['Aveiro', '11:12'], ['Porto', '11:17'],
		['Viana', '11:23'], ['Braga', '11:28'], ['Guimaraes', '11:29'],
	],
}];

// the passes found by the script on hp-server arrive in flyovers.json: anything odd in it is ignored
const good = ({ date, stops } = {}) => /^\d{4}-\d{2}-\d{2}$/.test(date) && Array.isArray(stops) && stops.length <= 7
	&& stops.every(([place, time]) => /^[A-Za-z .'-]{2,14}$/.test(place) && /^([01]\d|2[0-3]):[0-5]\d$/.test(time))
	&& stops.some(([place]) => place === 'Porto');

export const addFlyovers = (list) => (Array.isArray(list) ? list : []).filter((f) => f && good(f)).forEach((flyover) => {
	const same = FLYOVERS.findIndex(({ date }) => date === flyover.date);
	FLYOVERS.splice(same < 0 ? FLYOVERS.length : same, same < 0 ? 0 : 1, flyover);
});

export const portoTime = ({ stops }) => stops.find(([place]) => place === 'Porto')[1];

// now: a luxon DateTime in Lisbon time; undefined when there is nothing to announce
const at = (date, time, now) => now.constructor.fromISO(`${date}T${time}`, { zone: now.zone });

export const flyoverFor = (now) => FLYOVERS.find((flyover) => {
	const passed = at(flyover.date, portoTime(flyover), now).plus({ minutes: 1 });
	return now >= passed.minus({ days: 2 }).startOf('day') && now < passed;
});

export const flyoverDay = (date, now) => {
	if (now.toISODate() === date) return 'de hoje';
	if (now.plus({ days: 1 }).toISODate() === date) return 'de amanha';
	return `do dia ${now.constructor.fromISO(date, { locale: 'pt-PT' }).toFormat("d 'de' MMMM 'de' yyyy").normalize('NFD').replace(/\p{M}/gu, '')}`;
};

// the time left to the pass over Porto; "look up" from 2 minutes before
export const countdown = (flyover, now) => {
	const seconds = Math.ceil(at(flyover.date, portoTime(flyover), now).diff(now).as('seconds'));
	if (seconds <= 120) return 'OLHEM PARA O CEU!';
	const pad = (n) => String(n).padStart(2, '0');
	const days = Math.floor(seconds / 86400);
	if (days) return `faltam ${days}d ${Math.floor(seconds / 3600) % 24}h`;
	if (seconds >= 3600) return `faltam ${Math.floor(seconds / 3600)}h ${pad(Math.floor(seconds / 60) % 60)}m`;
	return `faltam ${Math.floor(seconds / 60)}m ${pad(seconds % 60)}s`;
};

// where the aircraft are along the stops: 0 at the first, 1.5 half way from the second to the third; null before and after
export const routePosition = ({ date, stops }, now) => {
	const times = stops.map(([, time]) => at(date, time, now).toMillis());
	const t = now.toMillis();
	const next = times.findIndex((time) => time > t);
	if (next === 0) return null;
	if (next < 0) return t === times.at(-1) ? times.length - 1 : null;
	return next - 1 + (t - times[next - 1]) / (times[next] - times[next - 1]);
};
