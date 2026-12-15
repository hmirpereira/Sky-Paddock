// What the METAR screen derives from a decoded report (utils/metar-decoder.mjs): the flight category and the ceiling.
// Categories follow the FAA / ICAO ones: VFR (visibility over 5 statute miles and ceiling over 3,000 ft), MVFR (3 to 5 mi or 1,000 to
// 3,000 ft), IFR (1 to 3 mi or 500 to 1,000 ft) and LIFR (under 1 mi or under 500 ft); the worse of the two decides.
const METRES_PER_MILE = 1609.344;

// ceiling: the lowest broken (BKN) or overcast (OVC) layer, or the vertical visibility of an obscured sky (an obscured sky of unknown height counts as 0 ft); few and scattered layers are no ceiling
const ceilingFeet = (layers = []) => {
	const lows = layers.filter((layer) => (['BKN', 'OVC'].includes(layer.cover) && layer.feet !== null) || layer.cover === 'VV').map((layer) => layer.feet ?? 0);
	return lows.length ? Math.min(...lows) : null;
};

// visibility category and ceiling category, each 0 (LIFR) to 3 (VFR), or null when that value is not known
const NAMES = ['LIFR', 'IFR', 'MVFR', 'VFR'];
const byVisibility = (metres) => {
	if (metres === null || metres === undefined) return null;
	// the decoder rounds statute miles to whole metres (3 SM = 4,828 m): round back so that 1, 3 and 5 SM sit exactly on their limits
	const miles = Math.round((metres / METRES_PER_MILE) * 100) / 100;
	if (miles < 1) return 0;
	if (miles < 3) return 1;
	if (miles <= 5) return 2;
	return 3;
};
const byCeiling = (feet) => {
	if (feet === null || feet === undefined) return 3; // no ceiling: it does not limit
	if (feet < 500) return 0;
	if (feet < 1000) return 1;
	if (feet <= 3000) return 2;
	return 3;
};

// 'VFR' | 'MVFR' | 'IFR' | 'LIFR', or null when the visibility is not known and the ceiling does not already make it IFR or LIFR
const flightCategory = ({ visibilityMetres = null, cloudLayers = [], cavok = false } = {}) => {
	if (cavok) return 'VFR';
	const visibility = byVisibility(visibilityMetres);
	const ceiling = byCeiling(ceilingFeet(cloudLayers));
	// no visibility in the report (a failed sensor sends ////): the ceiling can still prove IFR or LIFR, but nothing can prove a good category
	if (visibility === null) return ceiling <= 1 ? NAMES[ceiling] : null;
	return NAMES[Math.min(visibility, ceiling)];
};

// runway number from a heading: 100 degrees is 10, 280 is 28
const runwayNumber = (heading) => String(Math.round(heading / 10) % 36 || 36).padStart(2, '0');

// the runway end to land on: of every end of every runway (heading and its opposite), the one with the most headwind, and the wind along it
// and across it in knots (gusts too); `from` is the side the crosswind comes from, as the pilot sees it. null without a wind direction, a wind speed or a runway
const runwayWind = (runways, direction, speed, gust = null) => {
	if (direction === null || !speed || !runways.length) return null;
	const ends = runways.flatMap((way) => [way.heading, (way.heading + 180) % 360]);
	// the angle between the end's heading and where the wind comes from, -180 to 180: 0 is a pure headwind, +90 a wind from the right
	const angle = (end) => ((direction - end + 540) % 360) - 180;
	const end = ends.reduce((best, one) => (Math.cos((angle(one) * Math.PI) / 180) > Math.cos((angle(best) * Math.PI) / 180) ? one : best));
	const parts = (kt) => ({
		head: Math.round(kt * Math.cos((angle(end) * Math.PI) / 180)),
		cross: Math.abs(Math.round(kt * Math.sin((angle(end) * Math.PI) / 180))),
	});
	const wind = parts(speed);
	return {
		number: runwayNumber(end), heading: end, angle: angle(end), ...wind, from: angle(end) >= 0 ? 'right' : 'left', gust: gust ? parts(gust) : null,
	};
};

// a risk of fog: the temperature within 2 degrees of the dew point, and a light wind
const fogRisk = (d) => d.temperature !== null && d.dewPoint !== null && d.temperature - d.dewPoint <= 2 && d.windSpeedKt !== null && d.windSpeedKt < 8;

export {
	flightCategory, ceilingFeet, runwayNumber, runwayWind, fogRisk,
};
