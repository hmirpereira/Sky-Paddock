import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	severity, forecast, flightRisk, nextFlight, fresh,
} from '../../server/scripts/modules/utils/disruptions.mjs';
import decodeTaf from '../../server/scripts/modules/utils/taf-decoder.mjs';
import decodeMetar from '../../server/scripts/modules/utils/metar-decoder.mjs';
import { flightCategory } from '../../server/scripts/modules/utils/metar-view.mjs';

const of = (report) => {
	const metar = decodeMetar(report);
	return severity(metar, flightCategory(metar));
};

test('the worst of the report decides', () => {
	assert.deepEqual(of('EDDF 281300Z 24008KT 9999 FEW030 05/01 Q1018'), { level: 'normal', why: 'No problems' });
	assert.equal(of('EDDF 281300Z 24008KT 3000 -SN BKN015 M02/M03 Q1010').why, 'Snow, de-icing');
	assert.deepEqual(of('EDDM 281300Z 00000KT 0200 FG VV001 00/00 Q1025'), { level: 'severe', why: 'Dense fog' });
	assert.equal(of('EDDM 281300Z 24005KT 9999 OVC007 08/06 Q1025').why, 'Low cloud');
	assert.equal(of('LSGG 281300Z 23022G34KT 9999 SCT040 05/00 Q1012').why, 'Strong wind');
	assert.equal(of('LSZH 281300Z 25015KT 4000 +TSRA BKN030CB 18/16 Q1008').why, 'Thunderstorms');
});

test('the forecast of the hours of the flight: a probable change never goes beyond watch, snow goes on through a change of wind', () => {
	const taf = decodeTaf('TAF EDDF 281100Z 2812/2918 24008KT 3000 SN BKN015 BECMG 2813/2814 27012KT PROB30 TEMPO 2816/2818 0300 FG', new Date('2026-12-28T12:00:00Z'));
	const at = (h) => new Date(`2026-12-28T${h}:00Z`);
	assert.deepEqual(forecast(taf, at('14:30'), at('15:00')), { level: 'watch', why: 'Snow, de-icing' });
	const chance = forecast(taf, at('17:00'), at('17:30'));
	assert.equal(chance.level, 'watch');
	assert.equal(forecast(null, at('14:00'), at('15:00')), null);
});

test('the flight itself: cancelled or late', () => {
	assert.equal(flightRisk({ status: 'CANCELLED', late: 0 }).level, 'severe');
	assert.equal(flightRisk({ status: 'ON TIME', late: 70 }).level, 'severe');
	assert.equal(flightRisk({ status: 'DELAYED', late: 0 }).level, 'watch');
	assert.equal(flightRisk({ status: 'ON TIME', late: 5 }).level, 'normal');
});

test('the next flight to an airport, and how late', () => {
	const at = (h) => `2026-12-28T${h}:00Z`;
	const flights = [
		{
			number: 'LH 1', destination: 'FRA', scheduled: at('09:00'), actual: at('09:05'),
		},
		{ number: 'LH 3', destination: 'FRA', scheduled: at('18:00') },
		{
			number: 'LH 2', destination: 'FRA', scheduled: at('15:00'), estimated: at('15:25'),
		},
	];
	const { next } = nextFlight(flights, 'FRA');
	assert.deepEqual([next.number, next.late, nextFlight(flights, 'MUC').next], ['LH 2', 25, null]);
});

test('a cancelled flight stops being the next one after its hour', () => {
	const flights = [
		{
			destination: 'FRA', number: 'LH1', scheduled: '2026-12-28T06:00:00Z', status: 'CANCELLED',
		},
		{
			destination: 'FRA', number: 'LH2', scheduled: '2026-12-28T15:00:00Z', status: 'ON TIME',
		},
	];
	assert.equal(nextFlight(flights, 'FRA', Date.parse('2026-12-28T05:00:00Z')).next.number, 'LH1');
	assert.equal(nextFlight(flights, 'FRA', Date.parse('2026-12-28T07:00:00Z')).next.number, 'LH2');
});

test('fog that clears gradually may still be there until the change ends', () => {
	const taf = decodeTaf('TAF EDDF 280500Z 2806/2912 00000KT 0300 FG VV001 BECMG 2808/2810 24008KT CAVOK', new Date('2026-12-28T06:00:00Z'));
	const at = (h) => new Date(`2026-12-28T${h}:00Z`);
	assert.equal(forecast(taf, at('09:00'), at('09:30')).level, 'severe');
	assert.equal(forecast(taf, at('10:30'), at('11:00')).level, 'normal');
});

test('a cancelled last flight is never "departed", and a later flight in trouble is not forgotten', () => {
	const f = (h, status) => ({
		destination: 'FRA', number: `LH${h}`, scheduled: `2026-12-28T${h}:00:00Z`, status,
	});
	const last = nextFlight([f('06', 'DEPARTED'), f('15', 'CANCELLED')], 'FRA', Date.parse('2026-12-28T18:00:00Z'));
	assert.deepEqual([last.next.number, last.departed], ['LH15', false]);
	const later = nextFlight([f('15', 'ON TIME'), f('19', 'CANCELLED')], 'FRA', Date.parse('2026-12-28T12:00:00Z'));
	assert.deepEqual([later.next.number, later.trouble.number], ['LH15', 'LH19']);
});

test('an old flight list is still right when no flight is near', () => {
	const now = Date.parse('2026-12-28T22:00:00Z');
	const old = '2026-12-28T20:00:00Z';
	assert.equal(fresh([{ scheduled: '2026-12-28T19:00:00Z', status: 'DEPARTED' }], old, now), true);
	assert.equal(fresh([{ scheduled: '2026-12-29T06:00:00Z', status: 'ON TIME' }], old, now), true);
	assert.equal(fresh([{ scheduled: '2026-12-28T23:00:00Z', status: 'ON TIME' }], old, now), false);
});
