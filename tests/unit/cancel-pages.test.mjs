import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from '../../server/scripts/modules/utils/cancel-pages.mjs';

const flights = (...numbers) => numbers.map((number) => ({ number }));
const many = (code, n) => Array.from({ length: n }, (_, i) => `${code} ${i}`);
// pages > columns > "code:flights"
const shown = (list) => pages(flights(...list)).map((page) => page.map((column) => column.map((g) => `${g.code}:${g.flights.length}`)));

test('a few flights: one column, grouped by airline, the group first, then by first flight', () => {
	assert.deepEqual(shown(['FR 1', 'TP 1', 'FR 2', 'LH 1']), [[['LH:1', 'FR:2', 'TP:1']]]);
	assert.deepEqual(shown([]), []);
});

test('more than a column holds: two, and a group that goes on has its title again', () => {
	assert.deepEqual(shown(many('FR', 12)), [[['FR:7'], ['FR:5']]]);
});

test('the group stays on every page and no flight is lost', () => {
	const result = shown(['LH 1', ...many('FR', 30)]);
	assert.ok(result.length > 1);
	result.forEach((page) => assert.equal(page[0][0], 'LH:1'));
	const others = result.flat(2).filter((g) => g.startsWith('FR')).reduce((sum, g) => sum + Number(g.split(':')[1]), 0);
	assert.equal(others, 30);
});

test('too many of the group to stay (a strike): paged like the rest, none lost', () => {
	const total = shown([...many('LH', 20), 'FR 1']).flat(2).reduce((sum, g) => sum + Number(g.split(':')[1]), 0);
	assert.equal(total, 21);
});

test('the codes of one airline make one group', () => {
	assert.deepEqual(shown(['U2 1', 'EC 2', 'DS 3']), [[['U2:3']]]);
});
