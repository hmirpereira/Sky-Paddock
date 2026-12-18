// The falling snow: the layout is fixed, within the element budget, and the near flakes stay see-through
import test from 'node:test';
import assert from 'node:assert/strict';
import { snowLayout, MAX_ELEMENTS, NEAR_MAX_OPACITY } from '../../server/scripts/modules/utils/snow.mjs';

test('the layout is the same every time', () => {
	assert.deepEqual(snowLayout(), snowLayout());
});

test('there are three layers and the elements stay within the budget', () => {
	const layers = snowLayout();
	assert.deepEqual(layers.map((l) => l.name), ['far', 'middle', 'near']);
	const elements = layers.reduce((sum, l) => sum + l.flakes.length, 0) + layers.length + 1;
	assert.ok(elements <= MAX_ELEMENTS, `${elements} elements`);
});

test('near flakes are bigger, faster and never more opaque than the limit; far ones are the slowest', () => {
	const [far, , near] = snowLayout();
	const mean = (list, key) => list.reduce((sum, f) => sum + f[key], 0) / list.length;
	assert.ok(mean(near.flakes, 'size') > mean(far.flakes, 'size') * 2);
	assert.ok(mean(near.flakes, 'fall') < mean(far.flakes, 'fall'));
	assert.ok(near.flakes.every((f) => f.opacity <= NEAR_MAX_OPACITY));
});

test('every flake starts inside or just beside the page and at some point of its fall', () => {
	snowLayout().forEach((layer) => layer.flakes.forEach((f) => {
		assert.ok(f.left >= -8 && f.left <= 104);
		assert.ok(f.delay <= 0 && f.delay >= -f.fall);
	}));
});
