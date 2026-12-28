// Disruptions: what the weather and the flight of an airport mean for the staff (no DOM: tests/unit/disruptions.test.mjs)
const AIRPORTS = [
	{ iata: 'FRA', icao: 'EDDF' },
	{ iata: 'MUC', icao: 'EDDM' },
	{ iata: 'ZRH', icao: 'LSZH' },
	{ iata: 'GVA', icao: 'LSGG' },
];
const LEVELS = ['normal', 'watch', 'severe'];
const rank = (one) => (one ? LEVELS.indexOf(one.level) : -1);
// the worst of them, the first when they are alike; null when there is none
const worst = (...list) => list.reduce((found, one) => (rank(one) > rank(found) ? one : found), null);

// the worst of what the report has: { level, why }; the words say what triggered it
const severity = (metar, category) => {
	const weather = (metar.weather ?? []).join(' ').toLowerCase();
	const wind = metar.windSpeedKt ?? 0;
	const gust = metar.windGustKt ?? 0;
	const visibility = metar.visibilityMetres ?? 10000;
	const fog = /fog/.test(weather) && !/shallow|patches|vicinity/.test(weather);
	// 3 statute miles: under it the low category comes from the visibility, above it from the cloud
	const poor = visibility < 4828;
	const found = [
		[/thunderstorm/.test(weather) && !/vicinity/.test(weather), 2, 'Thunderstorms'],
		[/thunderstorm/.test(weather), 1, 'Storms nearby'],
		[/freezing/.test(weather), 2, (/freezing[^,]*fog/.test(weather) && 'Freezing fog') || (/freezing[^,]*drizzle/.test(weather) ? 'Icy drizzle' : 'Freezing rain')],
		[/hail|ice pellets/.test(weather), 2, 'Hail or ice'],
		[/squall|funnel|tornado|waterspout/.test(weather), 2, 'Squalls'],
		[/heavy[^,]*snow/.test(weather), 2, 'Heavy snow'],
		[/snow/.test(weather), 1, 'Snow, de-icing'],
		[visibility < 800, 2, fog ? 'Dense fog' : 'Low visibility'],
		[category === 'LIFR', 2, (fog && 'Fog') || (poor ? 'Low visibility' : 'Very low cloud')],
		[category === 'IFR', 1, (fog && 'Fog') || (poor ? 'Low visibility' : 'Low cloud')],
		[gust >= 40 || wind >= 30, 2, 'Severe wind'],
		[gust >= 30 || wind >= 20, 1, 'Strong wind'],
	].filter(([is]) => is).sort((a, b) => b[1] - a[1]);
	const [, level = 0, why = 'No problems'] = found[0] ?? [];
	return { level: LEVELS[level], why };
};

// the worst the forecast (utils/taf-decoder.mjs) has between two times; a temporary change says "at times", a probable one its chance
// and never goes beyond "watch"; null when the forecast says nothing of those hours
const forecast = (taf, from, to) => worst(...(taf?.periods ?? []).filter((p) => p.from <= to && (p.until ?? p.to) > from).map((p) => {
	const found = severity(p.report, p.category);
	if (p.prob) return { level: found.level === 'severe' ? 'watch' : found.level, why: found.why, note: `${p.prob}% chance` };
	return p.kind === 'TEMPO' ? { ...found, note: 'at times' } : found;
}));

// what the flight itself says: cancelled, or how late
const flightRisk = (flight) => {
	if (/CANCEL/i.test(flight.status ?? '')) return { level: 'severe', why: 'Cancelled' };
	if (flight.late >= 60) return { level: 'severe', why: 'Late' };
	if (flight.late >= 15 || /DELAY/i.test(flight.status ?? '')) return { level: 'watch', why: 'Late' };
	return { level: 'normal', why: '' };
};

// The flights to the airport: `next`, the first still to leave, and how late it is in minutes (a cancelled one stays until its hour, and for the
// rest of the day when nothing else is left); `trouble`, the worst of the later ones; `departed`, the last one has left
const nextFlight = (flights, iata, now = Date.now()) => {
	const late = (f) => ({ ...f, late: f.estimated ? Math.round((Date.parse(f.estimated) - Date.parse(f.scheduled)) / 60000) : 0 });
	const all = flights.filter((f) => f.destination === iata).sort((a, b) => Date.parse(a.scheduled) - Date.parse(b.scheduled)).map(late);
	const left = (f) => f.actual || f.status === 'DEPARTED';
	const cancelled = (f) => /CANCEL/i.test(f.status ?? '');
	const open = all.filter((f) => !left(f) && !(cancelled(f) && Date.parse(f.scheduled) < now));
	const next = open[0] ?? (all.length && cancelled(all.at(-1)) ? all.at(-1) : null);
	const trouble = open.slice(1).filter((f) => flightRisk(f).level !== 'normal')
		.sort((a, b) => rank(flightRisk(b)) - rank(flightRisk(a)))[0] ?? null;
	return { next, trouble, departed: !next && all.some(left) };
};

// May the Pi's flights be believed? It asks for them only while one is near: with the last one gone, or the next one hours away, an old list is
// still right
const fresh = (flights, lastUpdate, now = Date.now()) => now - Date.parse(lastUpdate) < 60 * 60000 || !flights.some((f) => !f.actual
	&& f.status !== 'DEPARTED' && !/CANCEL/i.test(f.status ?? '') && Date.parse(f.scheduled) - now < 3 * 3600000);

export {
	AIRPORTS, severity, forecast, flightRisk, nextFlight, worst, fresh,
};
