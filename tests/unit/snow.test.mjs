// The falling snow: the layout is fixed, within the element budget, and the near flakes stay see-through
import test from 'node:test';
import assert from 'node:assert/strict';
import {
	snowLayout, MAX_ELEMENTS, MAX_ANIMATIONS, NEAR_MAX_OPACITY,
} from '../../server/scripts/modules/utils/snow.mjs';

test('the layout is the same every time', () => {
	assert.deepEqual(snowLayout(), snowLayout());
});

test('there are three layers and the elements stay within the budget', () => {
	const layers = snowLayout();
	assert.deepEqual(layers.map((l) => l.name), ['far', 'middle', 'near']);
	const elements = layers.reduce((sum, l) => sum + l.flakes.length, 0) + layers.length + 1;
	assert.ok(elements <= MAX_ELEMENTS, `${elements} elements`);
	// every flake falls and sways (two animations), the near ones also turn, every layer has the gust
	const animations = layers.reduce((sum, l) => sum + l.flakes.length * (l.name === 'near' ? 3 : 2) + 1, 0);
	assert.ok(animations <= MAX_ANIMATIONS, `${animations} animations`);
});

test('near flakes are bigger and faster than far ones, and the far ones are the faintest', () => {
	const [far, , near] = snowLayout();
	const mean = (list, key) => list.reduce((sum, f) => sum + f[key], 0) / list.length;
	assert.ok(mean(near.flakes, 'size') > mean(far.flakes, 'size') * 2);
	assert.ok(mean(near.flakes, 'fall') < mean(far.flakes, 'fall'));
	// the far flakes are the faintest
	const [, middle] = snowLayout();
	assert.ok(mean(far.flakes, 'opacity') < mean(middle.flakes, 'opacity'));
	snowLayout().forEach((l) => assert.ok(l.flakes.every((f) => f.opacity > 0 && f.opacity <= 1), l.name));
	// the near flakes are the big ones: they must not cover the numbers of the boxes
	assert.ok(near.flakes.every((f) => f.opacity <= NEAR_MAX_OPACITY && f.size <= 36));
});

test('every flake starts inside or just beside the page and at some point of its fall', () => {
	snowLayout().forEach((layer) => layer.flakes.forEach((f) => {
		assert.ok(f.left >= -8 && f.left <= 104);
		assert.ok(f.delay <= 0 && f.delay >= -f.fall);
	}));
});

test('near flakes start at any angle and turn either way', () => {
	const near = snowLayout()[2];
	assert.ok(near.flakes.every((f) => f.angle >= 0 && f.angle < 60 && (f.spin === 1 || f.spin === -1)));
	assert.ok(new Set(near.flakes.map((f) => f.angle)).size > 4);
});
