import test from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import {
	headline, weekOf, advice, rows,
} from '../../server/scripts/modules/utils/fuel.mjs';

test('the texts of the Fuel Cost screen', () => {
	assert.equal(weekOf('2026-12-28'), 'Week of Dec 28');
	assert.equal(weekOf('2027-03-01'), 'Week of Mar 1');
	const up = headline({
		direction: 'up', cents: 1.5, source: 'Rádio X', date: '2026-12-23',
	});
	assert.deepEqual(up, { text: 'UP 1.5 cents', direction: 'up', source: 'Forecast Dec 23 | Radio X' });
	assert.equal(headline({ direction: 'down', cents: 1 }).text, 'DOWN 1 cent');
	assert.equal(headline(null).text, 'No forecast');
	assert.equal(headline({ direction: null }).direction, 'none');
	const table = rows([{
		name: 'B', simple: 1.969, special: 2.019, date: '2026-12-14',
	}, {
		name: 'A', simple: 1.849, special: null, date: '2026-12-23',
	}], DateTime.fromISO('2026-12-24'));
	assert.deepEqual(table.map((r) => [r.name, r.simple, r.diff, r.special, r.date, r.old]), [
		['A', '1.849', 'Cheapest', '', 'Dec 23', false], ['B', '1.969', '+12 cents', 'Premium 2.019', 'old Dec 14', true],
	]);
	assert.equal(advice('up'), 'Fill up before Monday');
	assert.equal(advice('none'), '');
});
