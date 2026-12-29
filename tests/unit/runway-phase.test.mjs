import { test } from 'node:test';
import assert from 'node:assert/strict';
import phase from '../../server/scripts/modules/utils/runway-phase.mjs';

// Porto: south end to north end, true heading about 348
const RUNWAY = [[41.2326, -8.6772], [41.2607, -8.6846]];
const at = (lat, lon, track, vrate, alt = 2000) => phase(RUNWAY, {
	lat, lon, track, vrate, alt,
});

test('arriving from the north or the south, and leaving', () => {
	assert.equal(at(41.35, -8.708, 168, -700), 'Final 17');
	assert.equal(at(41.16, -8.658, 348, -700), 'Final 35');
	assert.equal(at(41.35, -8.708, 348, 1500), 'Departing 35');
	assert.equal(at(41.16, -8.658, 168, 1500), 'Departing 17');
});

test('not on the axis, too high or another heading: nothing', () => {
	assert.equal(at(41.35, -8.60, 168, -700), '');
	assert.equal(at(41.35, -8.708, 168, -700, 30000), '');
	assert.equal(at(41.35, -8.708, 260, -700), '');
	assert.equal(phase(undefined, { lat: 41.35, lon: -8.7 }), '');
});
