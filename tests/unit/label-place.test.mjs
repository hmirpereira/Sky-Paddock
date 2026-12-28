import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overlaps, placer } from '../../server/scripts/modules/utils/label-place.mjs';

const PLAN = {
	left: 0, right: 640, top: 0, bottom: 310,
};

test('a box alone sits beside its aircraft, without a line', () => {
	const { box, line } = placer(PLAN, [])({ x: 300, y: 150, r: 10 }, 80, 30);
	assert.equal(line, null);
	assert.equal(box[0], 310);
});

test('aircraft close together: every box placed, none overlapping, the far ones joined by a line', () => {
	const anchors = Array.from({ length: 10 }, (_, i) => ({ x: 250 + (i % 5) * 18, y: 60 + Math.floor(i / 5) * 18, r: 9 }));
	const planes = anchors.map(({ x, y }) => [x - 8, y - 8, 16, 16]);
	const place = placer(PLAN, [...planes]);
	const placed = anchors.map((a) => place(a, 85, 30));
	assert.ok(placed.every(Boolean));
	const boxes = placed.map((p) => p.box);
	boxes.forEach((box, i) => {
		assert.ok([...boxes.slice(i + 1), ...planes].every((other) => !overlaps(box, other)), `box ${i} overlaps`);
	});
	assert.ok(placed.some((p) => p.line));
});
