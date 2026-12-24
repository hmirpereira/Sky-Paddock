// The texts of the Fuel Cost screen. The Star4000 fonts have no accented letters, so names from outside go without accents.
import { DateTime } from 'luxon';

const plain = (text) => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '');
const day = (iso) => (iso ? DateTime.fromISO(iso, { locale: 'en-US' }).toFormat('LLL d') : '');
const cents = (value) => {
	const n = Math.round(value * 10) / 10;
	return `${n} ${n === 1 ? 'cent' : 'cents'}`;
};
const euros = (value) => (typeof value === 'number' ? value.toFixed(3) : '-');

const weekOf = (iso) => `Week of ${day(iso)}`;

// forecast: {direction: 'up'|'down'|'same'|null, cents, source, date} or null
const headline = (forecast) => {
	const word = { up: 'UP', down: 'DOWN', same: 'UNCHANGED' }[forecast?.direction];
	if (!word) return { text: 'No forecast', direction: 'none', source: 'Usually out by the end of the week' };
	const amount = typeof forecast.cents === 'number' && forecast.direction !== 'same' ? ` ${cents(forecast.cents)}` : '';
	const source = plain(forecast.source).slice(0, 22);
	return { text: `${word}${amount}`, direction: forecast.direction, source: `Forecast ${day(forecast.date)}${source ? ` | ${source}` : ''}` };
};

// what to do about it, before the week changes
const advice = (direction) => ({ up: 'Fill up before Monday', down: 'Wait until Monday', same: 'No rush' })[direction] ?? '';

// a price older than this many days is marked as old
const OLD_DAYS = 5;

// the pumps, the cheapest simple diesel first, each with the difference to the one above
const rows = (stations, now = DateTime.now()) => {
	const isOld = (date) => !date || now.diff(DateTime.fromISO(date), 'days').days > OLD_DAYS;
	const sorted = [...stations].sort((a, b) => a.simple - b.simple).slice(0, 4);
	return sorted.map((s, i) => ({
		name: plain(s.name).slice(0, 20),
		simple: euros(s.simple),
		diff: i ? `+${cents((s.simple - sorted[i - 1].simple) * 100)}` : 'Cheapest',
		special: typeof s.special === 'number' ? `Premium ${euros(s.special)}` : '',
		date: day(s.date) && `${isOld(s.date) ? 'old ' : ''}${day(s.date)}`,
		old: isOld(s.date),
	}));
};

export {
	headline, weekOf, advice, rows,
};
