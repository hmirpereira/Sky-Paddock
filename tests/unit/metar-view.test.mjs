// METAR screen: the flight category and the ceiling (what the badge shows) and the numbers the decoder gives to the view
import test from 'node:test';
import assert from 'node:assert/strict';
import decodeMetar from '../../server/scripts/modules/utils/metar-decoder.mjs';
import { flightCategory, ceilingFeet } from '../../server/scripts/modules/utils/metar-view.mjs';

const NOW = new Date('2026-12-14T18:40:00Z');
const category = (report) => flightCategory(decodeMetar(`LPPR 141830Z ${report}`, NOW));

test('flight category: the standard cases, worked out by hand', () => {
	assert.equal(category('00000KT CAVOK 22/08 Q1022'), 'VFR');
	assert.equal(category('24005KT 9999 FEW020 SCT030 20/10 Q1013'), 'VFR'); // few and scattered are no ceiling
	assert.equal(category('24005KT 9999 BKN040 20/10 Q1013'), 'VFR'); // 4,000 ft
	assert.equal(category('24005KT 9999 BKN030 20/10 Q1013'), 'MVFR'); // 3,000 ft is not above 3,000
	assert.equal(category('24005KT 9999 BKN020 20/10 Q1013'), 'MVFR');
	assert.equal(category('24005KT 9999 BKN010 20/10 Q1013'), 'MVFR'); // 1,000 ft
	assert.equal(category('24005KT 9999 OVC009 20/10 Q1013'), 'IFR');
	assert.equal(category('24005KT 9999 OVC004 20/10 Q1013'), 'LIFR'); // planted: 400 ft overcast
	assert.equal(category('24005KT 9999 BKN004 BKN030 20/10 Q1013'), 'LIFR'); // the lowest layer rules
	assert.equal(category('24005KT 8000 20/10 Q1013'), 'MVFR'); // 4.97 mi
	assert.equal(category('24005KT 3000 BR 20/10 Q1013'), 'IFR'); // 1.86 mi
	assert.equal(category('24005KT 0800 FG 20/10 Q1013'), 'LIFR'); // 0.5 mi
	assert.equal(category('VRB02KT 0400 FG VV002 03/03 Q1030'), 'LIFR'); // sky obscured, vertical visibility 200 ft
	assert.equal(category('24010KT 1 1/2SM BKN030 10/08 A2992'), 'IFR'); // statute miles, 1.5 mi
	assert.equal(category('24010KT 10SM FEW050 10/08 A2992'), 'VFR');
});

test('flight category: the worse of visibility and ceiling wins, and unknown values never invent a category', () => {
	assert.equal(category('24005KT 4000 OVC030 20/10 Q1013'), 'IFR'); // visibility 2.5 mi: IFR; ceiling 3,000: MVFR
	assert.equal(category('24005KT 9999 OVC004 20/10 Q1013'), 'LIFR'); // visibility fine, ceiling LIFR
	assert.equal(category('24005KT 20/10 Q1013'), null); // nothing to judge by
	assert.equal(flightCategory(), null);
	assert.equal(category('24005KT NSC 20/10 Q1013'), null); // no cloud and no visibility given
	assert.equal(category('24005KT 9999 NSC 20/10 Q1013'), 'VFR');
});

test('flight category is monotonic: a lower ceiling or a lower visibility never gives a better category', () => {
	const order = ['LIFR', 'IFR', 'MVFR', 'VFR'];
	let worst = 3;
	for (let feet = 6000; feet >= 100; feet -= 100) {
		const index = order.indexOf(flightCategory({ visibilityMetres: 10000, cloudLayers: [{ cover: 'BKN', feet }] }));
		assert.ok(index <= worst, `ceiling ${feet} ft`);
		worst = index;
	}
	worst = 3;
	for (let metres = 10000; metres >= 100; metres -= 100) {
		const index = order.indexOf(flightCategory({ visibilityMetres: metres, cloudLayers: [] }));
		assert.ok(index <= worst, `visibility ${metres} m`);
		worst = index;
	}
});

test('ceiling: only broken, overcast and vertical visibility count', () => {
	assert.equal(ceilingFeet([{ cover: 'FEW', feet: 500 }, { cover: 'SCT', feet: 800 }]), null);
	assert.equal(ceilingFeet([{ cover: 'SCT', feet: 800 }, { cover: 'BKN', feet: 1500 }, { cover: 'OVC', feet: 4000 }]), 1500);
	assert.equal(ceilingFeet([{ cover: 'VV', feet: 200 }]), 200);
	assert.equal(ceilingFeet(), null);
});

test('decoder numbers for the view: wind, visibility, layers, pressure; the text fields stay as they were', () => {
	const m = decodeMetar('LPPR 141830Z 06015G28KT 020V100 3000 -RA BR SCT008 BKN015CB OVC040 12/11 Q1002 BECMG 5000', NOW);
	assert.equal(m.wind, 'ENE (060°) at 15 kt, gusting 28 kt');
	assert.equal(m.windDirection, 60);
	assert.equal(m.windSpeedKt, 15);
	assert.equal(m.windGustKt, 28);
	assert.deepEqual(m.windVariation, { from: 20, to: 100 });
	assert.equal(m.visibility, '3,000 m'); // the text of the decoder, unchanged
	assert.equal(m.visibilityMetres, 3000);
	assert.deepEqual(m.cloudLayers.map((layer) => [layer.cover, layer.feet]), [['SCT', 800], ['BKN', 1500], ['OVC', 4000]]);
	assert.equal(m.cloudLayers[1].type, 'CB');
	assert.equal(m.pressureHpa, 1002);
	const calm = decodeMetar('LPPR 141830Z 00000KT CAVOK 22/08 Q1022', NOW);
	assert.equal(calm.windDirection, null);
	assert.equal(calm.windSpeedKt, 0);
	assert.equal(calm.cavok, true);
	const variable = decodeMetar('LPPR 141830Z VRB02KT 9999 20/10 Q1013', NOW);
	assert.equal(variable.windDirection, null);
	assert.equal(variable.windSpeedKt, 2);
	const inches = decodeMetar('KJFK 141830Z 24010KT 1 1/2SM BKN008 10/08 A2992', NOW);
	assert.equal(inches.visibilityMetres, 2414);
	assert.equal(inches.pressureHpa, 1013);
});

test('flight category: the edges of every limit, in metres (1 mi = 1,609 m, 3 mi = 4,828 m, 5 mi = 8,047 m) and feet', () => {
	const visibility = (metres) => flightCategory({ visibilityMetres: metres, cloudLayers: [] });
	// whole miles reach the view rounded to metres, so a limit counts with 0.01 mi (16 m) of give
	assert.deepEqual([1560, 1609].map(visibility), ['LIFR', 'IFR']); // 0.97 mi, 1 mi
	assert.deepEqual([4780, 4828].map(visibility), ['IFR', 'MVFR']); // 2.97 mi, 3 mi
	assert.deepEqual([8047, 8080].map(visibility), ['MVFR', 'VFR']); // 5 mi, 5.02 mi
	const ceiling = (feet) => flightCategory({ visibilityMetres: 10000, cloudLayers: [{ cover: 'OVC', feet }] });
	assert.deepEqual([499, 500].map(ceiling), ['LIFR', 'IFR']);
	assert.deepEqual([999, 1000].map(ceiling), ['IFR', 'MVFR']);
	assert.deepEqual([3000, 3001].map(ceiling), ['MVFR', 'VFR']);
});

test('flight category: whole statute miles sit exactly on the limits (1 SM is IFR, 3 SM is MVFR, 5 SM is MVFR, 6 SM is VFR)', () => {
	const miles = (value) => category(`24010KT ${value}SM BKN050 10/08 A2992`);
	assert.deepEqual(['1', '3', '5', '6'].map(miles), ['IFR', 'MVFR', 'MVFR', 'VFR']);
	assert.equal(miles('2'), 'IFR');
	assert.equal(miles('4'), 'MVFR');
	assert.equal(category('24010KT 1/2SM FG BKN050 10/08 A2992'), 'LIFR');
});

test('flight category: a missing visibility never proves a good category', () => {
	// the ceiling can still prove IFR or LIFR, but a good or marginal ceiling alone says nothing about the visibility
	assert.equal(flightCategory({ visibilityMetres: null, cloudLayers: [{ cover: 'BKN', feet: 400 }] }), 'LIFR');
	assert.equal(flightCategory({ cloudLayers: [{ cover: 'BKN', feet: 900 }] }), 'IFR');
	assert.equal(flightCategory({ cloudLayers: [{ cover: 'BKN', feet: 2000 }] }), null);
	assert.equal(flightCategory({ cloudLayers: [{ cover: 'FEW', feet: 200 }] }), null);
	assert.equal(category('24010KT //// BKN050 15/10 Q1015'), null); // a failed visibility sensor
	// a visibility but no cloud group: the visibility alone decides
	assert.equal(flightCategory({ visibilityMetres: 3000 }), 'IFR');
	// CAVOK is VFR even with nothing else in the report
	assert.equal(flightCategory({ cavok: true }), 'VFR');
	assert.equal(flightCategory({ cavok: false }), null);
});

test('decoder: statute miles with P (more than) and M (less than)', () => {
	const more = decodeMetar('KLAX 141830Z 24010KT P6SM FEW020 15/10 A2992', NOW);
	assert.equal(more.visibility, 'More than 6 mi');
	assert.equal(more.visibilityMetres, 9656);
	const less = decodeMetar('KSFO 141830Z 24010KT M1/4SM FG BKN020 10/10 A2992', NOW);
	assert.equal(less.visibility, 'Less than 1/4 mi');
	assert.equal(flightCategory(less), 'LIFR'); // under a quarter mile
});

test('decoder: a layer without a height (BKN///) and a visibility with a direction (4000NE)', () => {
	const m = decodeMetar('LPPR 141830Z AUTO 24008KT 4000NE BKN/// FEW015CB 15/ Q1013', NOW);
	assert.equal(m.visibilityMetres, 4000);
	assert.deepEqual(m.cloudLayers.map((layer) => [layer.cover, layer.feet]), [['BKN', null], ['FEW', 1500]]);
	assert.equal(ceilingFeet(m.cloudLayers), null); // no height, so no ceiling
	assert.equal(flightCategory(m), 'IFR'); // 4000 m is 2.5 mi
});

test('an obscured sky of unknown height (VV///) counts as a ceiling of 0 ft', () => {
	const m = decodeMetar('LPPR 141830Z 24005KT 9999 VV/// 10/10 Q1013', NOW);
	assert.deepEqual(m.cloudLayers, [{ cover: 'VV', feet: null, type: null }]);
	assert.equal(ceilingFeet(m.cloudLayers), 0);
	assert.equal(flightCategory(m), 'LIFR');
});

test('a wind of 000 degrees (calm with gusts) has no direction', () => {
	assert.equal(decodeMetar('ENGM 141830Z 00000G15KT 9999 NSC M30/M35 Q0940', NOW).windDirection, null);
});
