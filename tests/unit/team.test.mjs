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

test('in a column the supervisor first, then A to Z', () => {
	const team = [person('Rui', '03:30', '11:30'), person('Eva', '03:30', '11:30'), { ...person('Tom', '03:30', '11:30'), spv: true }];
	assert.deepEqual(columns(team, 0)[0].people.map((p) => p.name), ['Tom', 'Eva', 'Rui']);
});

test('somebody from Ops joins the check-in column most like their shift', () => {
	const p = (name, code, start, end) => ({ ...person(name, start, end), code });
	const team = [p('A', 'CM8', '03:30', '11:30'), p('B', 'CM8', '04:00', '12:00'), p('C', 'CV6', '08:00', '14:00'),
		p('D', 'OM8', '04:30', '12:30'), p('E', 'OM8', '04:00', '12:00'), p('F', 'ON8', '12:15', '20:15')];
	const list = columns(team, 0);
	const find = (name) => list.flatMap((c) => c.people.map((x) => ({ ...x, column: c.start, codes: c.codes }))).find((x) => x.name === name);
	assert.deepEqual([find('D').column, find('D').own, find('D').ops, find('D').codes], ['04:00', ['04:30', '12:30'], true, ['CM8']]);
	assert.equal(find('E').own, null);
	// no check-in shift of that kind today: a column of their own, still marked
	assert.deepEqual([find('F').column, find('F').ops, find('F').codes], ['12:15', true, ['ON8']]);
});

test('one column per start time, done when the last of them ends; only the start is told', () => {
	const team = [person('A', '11:00', '17:00'), person('B', '11:00', '19:00'), person('C', '11:00', '19:00', ['11:00', '15:00'])];
	const [column, ...others] = columns(team, at(18));
	assert.deepEqual([others.length, column.end, column.state, column.people.map((p) => p.own ?? null)], [0, '19:00', 'now', [null, null, null]]);
	assert.deepEqual([ownLabel(['09:00', '17:00']), ownLabel(['09:30', '17:30'])], ['9h', '9:30']);
});

test('the Ops people go to the end of their column', () => {
	const team = [person('A', '04:00', '12:00'), { ...person('B', '04:00', '12:00'), code: 'OM8' }, person('C', '04:00', '12:00')];
	team[0].code = 'CM8';
	team[2].code = 'CM8';
	assert.deepEqual(columns(team, 0)[0].people.map((p) => p.name), ['A', 'C', 'B']);
});
