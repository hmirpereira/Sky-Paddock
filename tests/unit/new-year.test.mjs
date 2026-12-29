import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import newYear, { countdown } from '../../server/scripts/modules/utils/new-year.mjs';

const at = (iso) => newYear(DateTime.fromISO(iso, { zone: 'Europe/Lisbon' }));

test('31 December counts down to midnight, 1 January wishes the year that began', () => {
	assert.deepEqual(at('2026-12-31T00:00:00'), { year: 2027, left: 86_400_000 });
	assert.deepEqual(at('2026-12-31T23:59:59'), { year: 2027, left: 1000 });
	assert.deepEqual(at('2027-01-01T00:00:00'), { year: 2027, left: 0 });
	assert.equal(at('2026-12-30T23:59:59'), null);
	assert.equal(at('2027-01-02T00:00:00'), null);
});

test('the countdown is hours, minutes and seconds', () => {
	assert.equal(countdown(86_400_000), '24:00:00');
	assert.equal(countdown(32_707_000), '09:05:07');
	assert.equal(countdown(400), '00:00:01');
});
