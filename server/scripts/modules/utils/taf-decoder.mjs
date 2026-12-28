// Decodes a raw TAF (the forecast of an airport) into periods: the base forecast, the changes that stay (BECMG, FM) and the temporary or
// probable ones (TEMPO, PROB30/40). Every period is decoded with the METAR decoder (wind, visibility, weather, clouds) and has its flight category.
import decodeMetar from './metar-decoder.mjs';
import { flightCategory } from './metar-view.mjs';

// the date of a day of the month and an hour (24 is the end of the day) near a reference date: the month of the reference, the next one when the day is behind it
const resolve = (day, hour, ref) => {
	let date = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), day, hour));
	if (date - ref < -12 * 3600 * 1000) date = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() + 1, day, hour));
	// a day far ahead of the reference belongs to the month before it (a TAF of the 31st read just after midnight of the 1st)
	else if (date - ref > 20 * 24 * 3600 * 1000) date = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() - 1, day, hour));
	return date;
};

const RANGE = /^(\d{2})(\d{2})\/(\d{2})(\d{2})$/;

// null when the text is not a TAF
const decodeTaf = (raw, now = new Date()) => {
	const tokens = String(raw ?? '').trim().split(/\s+/).filter((t) => t && !['TAF', 'AMD', 'COR', 'CNL', 'NIL'].includes(t));
	const station = /^[A-Z]{4}$/.test(tokens[0]) ? tokens.shift() : null;
	const issue = tokens[0]?.match(/^(\d{2})(\d{2})(\d{2})Z$/);
	if (!station || !issue) return null;
	tokens.shift();
	const issued = resolve(Number(issue[1]), Number(issue[2]), now);
	issued.setUTCMinutes(Number(issue[3]));
	const valid = tokens[0]?.match(RANGE);
	if (!valid) return null;
	tokens.shift();
	const validFrom = resolve(Number(valid[1]), Number(valid[2]), issued);
	const validTo = resolve(Number(valid[3]), Number(valid[4]), validFrom);

	// cut at every change group; each starts a period whose body runs until the next one
	const periods = [{
		kind: 'BASE', prob: null, from: validFrom, to: validTo, body: [],
	}];
	for (let i = 0; i < tokens.length; i += 1) {
		const token = tokens[i];
		const prob = token.match(/^PROB(30|40)$/);
		const fm = token.match(/^FM(\d{2})(\d{2})(\d{2})$/);
		let kind = null;
		let probability = null;
		if (prob) {
			probability = Number(prob[1]);
			kind = tokens[i + 1] === 'TEMPO' ? 'TEMPO' : 'PROB';
			if (kind === 'TEMPO') i += 1;
		} else if (token === 'BECMG' || token === 'TEMPO') kind = token;
		if (fm) {
			const from = resolve(Number(fm[1]), Number(fm[2]), validFrom);
			from.setUTCMinutes(Number(fm[3]));
			periods.push({
				kind: 'FM', prob: null, from, to: validTo, body: [],
			});
		} else if (kind) {
			const range = tokens[i + 1]?.match(RANGE);
			if (range) {
				i += 1;
				const from = resolve(Number(range[1]), Number(range[2]), validFrom);
				const to = resolve(Number(range[3]), Number(range[4]), from);
				periods.push({
					kind, prob: probability, from, to, becomes: to, body: [],
				});
			} else {
				periods.push({
					kind, prob: probability, from: validFrom, to: validTo, body: [],
				});
			}
		} else periods.at(-1).body.push(token);
	}

	// the base forecast and the changes that stay end where the next one that stays begins; the temporary ones keep their own end
	const stays = periods.filter((period) => !['TEMPO', 'PROB'].includes(period.kind));
	// a gradual change (BECMG) says until when it takes: up to then the old conditions may still be there (`until`)
	stays.forEach((period, i) => {
		const next = stays[i + 1];
		period.to = next ? next.from : validTo;
		period.until = next?.kind === 'BECMG' ? next.becomes : period.to;
	});
	// a change that says nothing about the wind, the visibility or the clouds leaves them as they were: it takes them from the forecast in force
	// (the base or the last change that stays); a temporary change does not become the one in force
	let current = null;
	periods.forEach((period) => {
		period.raw = period.body;
		const report = decodeMetar(`${station} 010000Z ${period.body.join(' ')}`, new Date(Date.UTC(2000, 0, 1)));
		if (current && period.kind !== 'FM') {
			if (report.windSpeedKt === null) Object.assign(report, { windDirection: current.windDirection, windSpeedKt: current.windSpeedKt, windGustKt: current.windGustKt });
			if (report.visibilityMetres === null) Object.assign(report, { visibility: current.visibility, visibilityMetres: current.visibilityMetres });
			if (!report.clouds.length) Object.assign(report, { clouds: current.clouds, cloudLayers: current.cloudLayers, cavok: current.cavok });
			// weather that goes on is not written again; NSW says it ended, CAVOK too
			if (!report.weather.length && !report.cavok && !period.raw.includes('NSW')) report.weather = current.weather;
		}
		Object.assign(period, { report, category: flightCategory(report) });
		delete period.body;
		delete period.raw;
		if (!['TEMPO', 'PROB'].includes(period.kind)) current = report;
	});
	return {
		station, issued, validFrom, validTo, periods,
	};
};

export default decodeTaf;
