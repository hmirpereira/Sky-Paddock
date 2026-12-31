import test from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import {
	FLYOVERS, addFlyovers, flyoverFor, flyoverDay, countdown, routePosition,
} from '../../server/scripts/modules/utils/flyover.mjs';

const lisbon = (iso) => DateTime.fromISO(iso, { zone: 'Europe/Lisbon' });
const [flyover] = FLYOVERS;

test('announced from 2 days before until the pass', () => {
	const at = (iso) => !!flyoverFor(lisbon(iso));
	assert.equal(at('2026-12-21T23:59'), false);
	assert.equal(at('2026-12-22T00:00'), true);
	assert.equal(at('2026-12-24T11:17:59'), true);
	assert.equal(at('2026-12-24T11:18'), false);
});

test('the day is named: the date, tomorrow, today', () => {
	const day = (iso) => flyoverDay('2026-12-24', lisbon(iso));
	assert.equal(day('2026-12-22T23:59'), 'do dia 24 de dezembro de 2026');
	assert.equal(day('2026-12-23T00:00'), 'de amanha');
	assert.equal(day('2026-12-24T00:00'), 'de hoje');
});

test('a month with an accent is written without it', () => {
	assert.equal(flyoverDay('2027-03-10', lisbon('2027-03-01T09:00')), 'do dia 10 de marco de 2027');
});

test('the countdown to Porto', () => {
	const left = (iso) => countdown(flyover, lisbon(iso));
	assert.equal(left('2026-12-22T09:00'), 'faltam 2d 2h');
	assert.equal(left('2026-12-23T21:12'), 'faltam 14h 05m');
	assert.equal(left('2026-12-24T11:05:30'), 'faltam 11m 30s');
	assert.equal(left('2026-12-24T11:15'), 'OLHEM PARA O CEU!');
});

test('the place of the aircraft along the route', () => {
	const at = (iso) => routePosition(flyover, lisbon(iso));
	assert.equal(at('2026-12-24T11:02'), null);
	assert.equal(at('2026-12-24T11:03'), 0);
	assert.equal(at('2026-12-24T11:05'), 0.5);
	assert.equal(at('2026-12-24T11:17'), 3);
	assert.equal(at('2026-12-24T11:29'), 6);
	assert.equal(at('2026-12-24T11:30'), null);
});

test('flyovers.json adds good passes, replaces the same date and ignores the rest', () => {
	const before = FLYOVERS.length;
	const pass = (date, time) => ({ date, stops: [['Aveiro', '10:00'], ['Porto', time]] });
	addFlyovers([pass('2027-03-28', '10:05'), null, { date: '2027-03-29', stops: [['Braga', '10:00']] }, pass('2027-03-30', '25:00')]);
	addFlyovers([pass('2027-03-28', '10:09')]);
	addFlyovers('nonsense');
	assert.equal(FLYOVERS.length, before + 1);
	assert.equal(flyoverFor(lisbon('2027-03-27T09:00')).stops[1][1], '10:09');
	FLYOVERS.pop();
});
