import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from '../../server/scripts/modules/utils/cancel-pages.mjs';

const flights = (...numbers) => numbers.map((number) => ({ number }));
const others = (n) => Array.from({ length: n }, (_, i) => `FR ${i}`);
const shown = (list, columns) => pages(flights(...list), columns).map(({ cards, rows }) => [cards.map((f) => f.number), rows.map((f) => f.number)]);

test('a group flight is a card on every page', () => {
	const list = [...others(5), 'LH 1175', 'FR 5', 'FR 6', 'FR 7', 'FR 8'];
	assert.deepEqual(shown(list).map(([cards, rows]) => [cards, rows.length]), [[['LH 1175'], 5], [['LH 1175'], 4]]);
});

test('the room for the others: more without cards, less with two rows of cards or one column', () => {
	const size = (list, columns) => shown(list, columns)[0][1].length;
	assert.equal(size(others(14)), 14);
	assert.equal(size(['LH 1', 'OS 2', 'LX 3', ...others(4)]), 4);
	assert.equal(size(['LH 1', ...others(4)], 1), 4);
});

test('too many of the group for cards: none is lost', () => {
	const list = [...others(2), 'LH 1', 'LH 2', 'LX 3', 'OS 4', 'LH 5'];
	const [[cards, rows]] = shown(list);
	assert.deepEqual([cards, rows[0], rows.length], [[], 'LH 1', 7]);
});

test('only group flights, or none at all', () => {
	assert.deepEqual(shown(['LH 1', 'OS 2']), [[['LH 1', 'OS 2'], []]]);
	assert.deepEqual(shown([]), []);
});

test('the flights of one airline stay together, the airlines in the order of their first flight', () => {
	assert.deepEqual(shown(['FR 1', 'TP 1', 'LX 1', 'FR 2', 'LH 1', 'TP 2', 'LX 2']), [[['LX 1', 'LX 2', 'LH 1'], ['FR 1', 'FR 2', 'TP 1', 'TP 2']]]);
});
