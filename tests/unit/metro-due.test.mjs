import { test } from 'node:test';
import assert from 'node:assert/strict';
import { due, upcoming } from '../../server/scripts/modules/utils/metro-due.mjs';

test('how long until a train', () => {
	assert.deepEqual([-1, 0, 6, 59, 60, 324].map(due), ['Now', 'Now', '6 min', '59 min', '1h00', '5h24']);
});

test('the trains that have left are dropped, five are shown', () => {
	const now = Date.parse('2027-01-02T13:00:00Z');
	const at = (minutes) => ({ time: new Date(now + minutes * 60_000).toISOString() });
	const got = upcoming([-5, 0.5, 6, 26, 46, 66, 86, 106].map(at), now);
	assert.deepEqual(got.map((d) => d.due), ['Now', '6 min', '26 min', '46 min', '1h06']);
});
