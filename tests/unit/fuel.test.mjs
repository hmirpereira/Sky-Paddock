import test from 'node:test';
import assert from 'node:assert/strict';
import { headline, weekOf, rows } from '../../server/scripts/modules/utils/fuel.mjs';

test('the texts of the Gasoleo screen, without accents', () => {
	assert.equal(weekOf('2026-12-28'), 'Semana de 28 de Dezembro');
	assert.equal(weekOf('2027-03-01'), 'Semana de 1 de Marco');
	const up = headline({
		direction: 'up', cents: 1.5, source: 'Rádio X', date: '2026-12-23',
	});
	assert.deepEqual(up, { text: 'SOBE 1,5 cent.', direction: 'up', source: 'Previsao de 23/12 - Radio X' });
	assert.equal(headline(null).text, 'Sem previsao');
	assert.equal(headline({ direction: null }).direction, 'none');
	const table = rows([{
		name: 'B', simple: 1.969, special: 2.019, date: '2026-12-21',
	}, {
		name: 'A', simple: 1.849, special: null, date: '2026-12-23',
	}]);
	assert.deepEqual(table.slice(1), [['A', '1.849', '-', '-', '23/12'], ['B', '1.969', '+0.120', '2.019', '21/12']]);
});
