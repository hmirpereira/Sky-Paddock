// METAR decoder: what the Airport screen shows comes from here
import test from 'node:test';
import assert from 'node:assert/strict';
import decodeMetar from '../../server/scripts/modules/utils/metar-decoder.mjs';
import decodeTaf from '../../server/scripts/modules/utils/taf-decoder.mjs';

test('METAR: wind, visibility, clouds, temperature, humidity and pressure', () => {
	const m = decodeMetar('LPPR 221930Z 03014KT 9999 FEW020 BKN080 20/09 Q1013 NOSIG', new Date('2026-10-22T19:40:00Z'));
	assert.equal(m.station, 'LPPR');
	assert.equal(m.observed.toISOString(), '2026-10-22T19:30:00.000Z');
	assert.equal(m.ageMinutes, 10);
	assert.equal(m.wind, 'NNE (030°) at 14 kt');
	assert.equal(m.visibility, '10 km or more');
	assert.deepEqual(m.clouds, ['Few clouds at 2,000 ft', 'Broken clouds at 8,000 ft']);
	assert.equal(m.temperature, 20);
	assert.equal(m.dewPoint, 9);
	assert.equal(m.humidity, 49);
	assert.equal(m.pressure, '1013 hPa');
	assert.equal(m.trend, 'No significant change expected');
});

test('METAR: variable wind, CAVOK and temperatures below zero', () => {
	const m = decodeMetar('LPPT 221900Z VRB02KT CAVOK M02/M05 Q0998', new Date('2026-10-22T19:10:00Z'));
	assert.equal(m.wind, 'Variable at 2 kt');
	assert.deepEqual(m.clouds, ['No significant cloud']);
	assert.equal(m.temperature, -2);
	assert.equal(m.dewPoint, -5);
	assert.equal(m.pressure, '998 hPa');
});

test('METAR: malformed text does not throw', () => {
	['', 'garbage', 'LPPR'].forEach((raw) => {
		assert.doesNotThrow(() => decodeMetar(raw, new Date()));
	});
});

// TAF
const TAF_NOW = new Date('2026-12-15T16:30:00Z');
const RAW = 'TAF AMD LPPT 151610Z 1516/1618 13007KT CAVOK PROB30 1519/1523 32010KT BECMG 1600/1602 9999 SCT008 BKN015 TEMPO 1602/1612 4000 RADZ BR SCT004 BKN008 BECMG 1611/1614 20010KT FEW015 SCT020 FM161600 15010KT 9999';

test('TAF: the periods, their times and their categories, worked out by hand', () => {
	const taf = decodeTaf(RAW, TAF_NOW);
	assert.equal(taf.station, 'LPPT');
	assert.equal(taf.validFrom.toISOString(), '2026-12-15T16:00:00.000Z');
	assert.equal(taf.validTo.toISOString(), '2026-12-16T18:00:00.000Z');
	assert.deepEqual(taf.periods.map((p) => p.kind), ['BASE', 'PROB', 'BECMG', 'TEMPO', 'BECMG', 'FM']);
	const [base, prob, becmg, tempo] = taf.periods;
	assert.equal(base.category, 'VFR'); // CAVOK
	assert.equal(base.report.windDirection, 130);
	assert.equal(base.to.toISOString(), '2026-12-16T00:00:00.000Z'); // ends where the next one that stays begins
	assert.equal(prob.prob, 30);
	assert.equal(prob.to.toISOString(), '2026-12-15T23:00:00.000Z');
	assert.equal(becmg.category, 'MVFR'); // BKN015: 1,500 ft is not under 1,000 and visibility 9999
	assert.equal(tempo.category, 'IFR'); // 4000 m is 2.5 mi (IFR) and BKN008 is IFR: the worse of the two
	assert.equal(taf.periods[5].from.toISOString(), '2026-12-16T16:00:00.000Z');
});

test('TAF: a text that is not a TAF gives null; a TAF over the end of the month', () => {
	assert.equal(decodeTaf('hello', TAF_NOW), null);
	assert.equal(decodeTaf(null, TAF_NOW), null);
	assert.equal(decodeTaf('TAF LPPT 311610Z 3116/0118 13007KT CAVOK', new Date('2026-12-31T16:30:00Z')).validTo.toISOString(), '2027-01-01T18:00:00.000Z');
});

test('a TAF change that says nothing of the visibility keeps the one in force; a TAF of the 31st read after midnight of the 1st keeps its month', () => {
	const taf = decodeTaf('TAF LPPT 312300Z 0100/0124 36005KT 4000 BR BKN005 BECMG 0106/0108 20010KT', new Date(Date.UTC(2027, 0, 1, 0, 30)));
	assert.equal(taf.issued.toISOString(), '2026-12-31T23:00:00.000Z');
	assert.equal(taf.periods[1].report.visibilityMetres, 4000);
	assert.equal(taf.periods[1].report.cloudLayers.length, 1);
	assert.equal(taf.periods[1].report.windSpeedKt, 10);
	assert.equal(taf.periods[1].category, 'IFR');
});

test('a TAF that ends with a BECMG holds its last change to the end of the TAF', () => {
	const taf = decodeTaf('TAF LPPT 150500Z 1506/1612 36005KT 9999 BKN030 BECMG 1520/1522 20010KT 0800 FG VV002', new Date(Date.UTC(2026, 11, 15, 5, 30)));
	assert.equal(taf.periods.at(-1).to.toISOString(), '2026-12-16T12:00:00.000Z');
	assert.equal(taf.periods.at(-1).category, 'LIFR');
});
