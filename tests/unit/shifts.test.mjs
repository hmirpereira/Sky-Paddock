import test from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import {
	keepDays, stillShown, shiftTimes, gatesDay, teamDay, flightsToCome, gatesLabel, shiftSoon, gateStaff,
} from '../../server/scripts/modules/utils/shifts.mjs';

const at = (iso) => DateTime.fromISO(iso, { zone: 'Europe/Lisbon' });
const night = {
	date: '2026-11-07', code: 'N', start: '22:00', end: '06:00',
};
const day = {
	date: '2026-11-08', code: 'D', start: '14:00', end: '22:00',
};

test('a shift that ends after midnight ends on the next day', () => {
	const { start, end } = shiftTimes(night);
	assert.equal(end.toISODate(), '2026-11-08');
	assert.ok(end > start);
});

test('a day off or a day without times has no shift', () => {
	assert.equal(shiftTimes({ date: '2026-11-08', off: true }), null);
	assert.equal(shiftTimes({ date: '2026-11-08', start: null, end: null }), null);
});

test('yesterday is kept, the day before is not', () => {
	const kept = keepDays([{ date: '2026-11-06' }, night, day], at('2026-11-08T03:00'));
	assert.deepEqual(kept.map((d) => d.date), ['2026-11-07', '2026-11-08']);
});

test("yesterday's night shift is shown at 03:00 while it lasts, and gone after 06:00", () => {
	assert.equal(stillShown(night, at('2026-11-08T03:00')), true);
	assert.equal(stillShown(night, at('2026-11-08T06:30')), false);
});

test("yesterday's day off or finished day is never shown", () => {
	assert.equal(stillShown({ date: '2026-11-07', off: true }, at('2026-11-08T03:00')), false);
	assert.equal(stillShown({
		date: '2026-11-07', code: 'M', start: '07:00', end: '15:00',
	}, at('2026-11-08T03:00')), false);
});

test("today's shift leaves the list once it has ended, a day off stays", () => {
	assert.equal(stillShown(day, at('2026-11-08T21:59')), true);
	assert.equal(stillShown(day, at('2026-11-08T22:00')), false);
	assert.equal(stillShown({ date: '2026-11-08', off: true }, at('2026-11-08T23:00')), true);
});

test('later days are always shown', () => {
	assert.equal(stillShown({
		date: '2026-11-09', code: 'M', start: '07:00', end: '15:00',
	}, at('2026-11-08T03:00')), true);
});

test('the Gates page shows today until its last flight has left, then tomorrow or a message', () => {
	const gates = [{ dests: ['MUC'], with: ['ANA M'], flights: [{ number: 'LH1785', time: '06:40' }, { number: 'LH1783', etd: '12:10', time: '11:50' }] }];
	const today = { date: '2026-11-08', gates };
	const pick = (tomorrow, time) => gatesDay([today, { date: '2026-11-09', ...tomorrow }], at(`2026-11-08T${time}`));
	assert.equal(pick({ gates }, '12:05').day, today);
	assert.deepEqual([pick({ gates }, '12:15').day.date, pick({ gates }, '12:15').later, pick({ gates }, '12:15').message], ['2026-11-09', true, '']);
	assert.equal(pick({}, '12:15').message, 'No gates assigned');
	assert.equal(pick({ off: true }, '12:15').message, 'Day off');
	// a day with no gates looks at tomorrow from the start
	assert.equal(gatesDay([{ date: '2026-11-08' }, { date: '2026-11-09', gates }], at('2026-11-08T08:00')).day.date, '2026-11-09');
	// the next day with gates, however far ahead: tomorrow and the day after have none, so the Gates page goes to the one after
	const later = gatesDay([{ date: '2026-11-08', gates }, { date: '2026-11-09', off: true }, { date: '2026-11-10' }, { date: '2026-11-11', gates }], at('2026-11-08T12:15'));
	assert.deepEqual([later.day.date, later.later, later.message], ['2026-11-11', true, '']);
	// every gate of the day (Personal Gates off): a day of mine with no gates, or off, still has the gates of the others
	const others = [{ dests: ['FRA'], with: ['RUI T'], flights: [{ number: 'LH1175', time: '12:35' }] }];
	const all = gatesDay([{ date: '2026-11-08', off: true, allGates: others }], at('2026-11-08T08:00'), true);
	assert.deepEqual([all.day.gates, all.later, all.message], [others, false, '']);
	assert.equal(gatesDay([{ date: '2026-11-08', off: true }, { date: '2026-11-09', off: true }], at('2026-11-08T08:00'), true).message, 'No gates assigned');
});

test('a flight leaves the Gates list once its departure has passed', () => {
	const flights = [{ number: 'A', time: '06:40' }, { number: 'B', time: '11:50', etd: '12:10' }, { number: 'C' }, { number: 'D', time: '16:00' }];
	const numbers = (time) => flightsToCome(flights, '2026-11-08', at(`2026-11-08T${time}`)).map((f) => f.number).join('');
	assert.equal(numbers('06:00'), 'ABCD');
	// the etd counts, not the time of the roster; a flight with no time stays
	assert.equal(numbers('12:05'), 'BCD');
	assert.equal(numbers('12:15'), 'CD');
	assert.equal(numbers('17:00'), 'C');
});

test('the title of the Gates page: Today, Tomorrow, then the date from two days on', () => {
	const now = at('2026-11-12T09:00');
	assert.deepEqual(['2026-11-12', '2026-11-13', '2026-11-14', '2026-11-20'].map((date) => gatesLabel(date, now)), ['Today', 'Tomorrow', 'Sat 14/11', 'Fri 20/11']);
});

const nice = (name) => name.toLowerCase().replace(/(^|[ .])([a-z])/g, (m, sep, letter) => sep + letter.toUpperCase());

test('gateStaff: the owner first and in capitals, the others as they are written by nice', () => {
	assert.deepEqual(gateStaff(['ANA M', 'NUNO P', 'TOM X'], 'NUNO P', nice), ['NUNO P', 'Ana M', 'Tom X']);
	assert.deepEqual(gateStaff(['ANA M', 'nuno p'], ' Nuno P ', nice), ['NUNO P', 'Ana M']);
});

test('gateStaff: without the owner on the gate, or without a name from the Pi, the names are as they were', () => {
	assert.deepEqual(gateStaff(['ANA M', 'TOM X'], 'NUNO P', nice), ['Ana M', 'Tom X']);
	assert.deepEqual(gateStaff(['ANA M', 'NUNO P'], '', nice), ['Ana M', 'Nuno P']);
	assert.deepEqual(gateStaff(['ANA M', 'NUNO P'], undefined, nice), ['Ana M', 'Nuno P']);
	assert.deepEqual(gateStaff([], 'NUNO P', nice), []);
});

test('shiftSoon: a shift that has not begun and starts in 3 hours or less', () => {
	const days = [day]; // starts 14:00
	assert.equal(shiftSoon(days, at('2026-11-08T11:00')), true);
	assert.equal(shiftSoon(days, at('2026-11-08T10:59')), false);
	assert.equal(shiftSoon(days, at('2026-11-08T14:00')), false);
	assert.equal(shiftSoon(days, at('2026-11-08T16:00')), false);
	assert.equal(shiftSoon([{ date: '2026-11-08', off: true }], at('2026-11-08T12:00')), false);
	assert.equal(shiftSoon([], at('2026-11-08T12:00')), false);
});

test('shiftSoon: a night shift over midnight counts from the evening before', () => {
	assert.equal(shiftSoon([night], at('2026-11-07T19:30')), true);
	assert.equal(shiftSoon([night], at('2026-11-07T23:00')), false);
});

test('gateStaff: the partner comes after the owner, also in capitals', () => {
	assert.deepEqual(gateStaff(['ANA M', 'SARA S', 'NUNO P'], 'NUNO P', nice, 'Sara S'), ['NUNO P', 'SARA S', 'Ana M']);
	assert.deepEqual(gateStaff(['ANA M', 'SARA S'], 'NUNO P', nice, 'SARA S'), ['SARA S', 'Ana M']);
	assert.deepEqual(gateStaff(['ANA M', 'SARA S'], 'NUNO P', nice, ''), ['Ana M', 'Sara S']);
});

test("Today's Team turns to tomorrow once the last flight of anybody has left", () => {
	const flight = (time) => ({ flights: [{ time }] });
	const today = { date: '2026-11-08', gates: [flight('09:00')], allGates: [flight('09:00'), flight('19:05')] };
	const tomorrow = { date: '2026-11-09', team: [{ name: 'A' }] };
	const pick = (time, days = [today, tomorrow]) => teamDay(days, at(`2026-11-08T${time}`));
	assert.equal(pick('19:00').later, false);
	assert.deepEqual(pick('19:06'), { day: tomorrow, later: true });
	// no team for tomorrow yet, or no flights known today: today's team stays
	assert.equal(pick('23:00', [today, { ...tomorrow, team: [] }]).later, false);
	assert.equal(pick('23:00', [{ date: today.date }, tomorrow]).later, false);
});
