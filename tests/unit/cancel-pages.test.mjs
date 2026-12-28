import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from '../../server/scripts/modules/utils/cancel-pages.mjs';

const flights = (...numbers) => numbers.map((number) => ({ number }));
const shown = (list) => pages(list).map((page) => page.map((f) => f.number));

test('a group flight stays at the top of every page', () => {
	const list = flights('FR 1', 'FR 2', 'FR 3', 'FR 4', 'LH 1175', 'FR 5', 'FR 6', 'FR 7');
	assert.deepEqual(shown(list), [['LH 1175', 'FR 1', 'FR 2', 'FR 3', 'FR 4'], ['LH 1175', 'FR 5', 'FR 6', 'FR 7']]);
});

test('too many group flights to stay: none is lost', () => {
	const list = flights('FR 1', 'LH 1', 'LH 2', 'LX 3', 'OS 4', 'LH 5', 'FR 2');
	assert.deepEqual(shown(list).flat().sort(), list.map((f) => f.number).sort());
	assert.ok(shown(list).every((page) => page.length <= 6));
	assert.equal(shown(list)[0][0], 'LH 1');
});

test('only group flights, or none at all', () => {
	assert.deepEqual(shown(flights('LH 1', 'OS 2')), [['LH 1', 'OS 2']]);
	assert.deepEqual(shown([]), []);
});
