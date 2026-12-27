import test from 'node:test';
import assert from 'node:assert/strict';
import {
	columns, onNow, ownLabel, state,
} from '../../server/scripts/modules/utils/team.mjs';

const person = (name, start, end, own = null) => ({
	name, start, end, own, spv: false,
});
const at = (h, m = 0) => h * 60 + m;

test('state of a shift, over midnight too', () => {
	assert.equal(state('09:30', '17:30', at(9, 29)), 'next');
	assert.equal(state('09:30', '17:30', at(9, 30)), 'now');
	assert.equal(state('09:30', '17:30', at(17, 30)), 'done');
	assert.equal(state('22:00', '06:00', at(23)), 'now');
	assert.equal(state(null, null, at(12)), '');
});

test('columns in the order of the day, without hours last', () => {
	const team = [person('A', '11:00', '19:00'), person('B', null, null), person('C', '03:30', '11:30'), person('D', '11:00', '19:00')];
	assert.deepEqual(columns(team, at(10)).map((c) => [c.start, c.state, c.people.map((p) => p.name)]), [['03:30', 'now', ['C']], ['11:00', 'next', ['A', 'D']], [null, '', ['B']]]);
});

test('who is on now counts their own hours', () => {
	const team = [person('A', '09:30', '17:30', ['09:00', '17:00']), person('B', '09:30', '17:30')];
	assert.equal(onNow(team, at(9, 15)), 1);
	assert.equal(onNow(team, at(17, 15)), 1);
});

test('own hours label', () => {
	assert.equal(ownLabel(['09:00', '17:00']), '9-17h');
	assert.equal(ownLabel(['08:30', '16:30']), '8:30-16:30');
});

test('in a column the supervisor first, then A to Z', () => {
	const team = [person('Rui', '03:30', '11:30'), person('Eva', '03:30', '11:30'), { ...person('Tom', '03:30', '11:30'), spv: true }];
	assert.deepEqual(columns(team, 0)[0].people.map((p) => p.name), ['Tom', 'Eva', 'Rui']);
});
