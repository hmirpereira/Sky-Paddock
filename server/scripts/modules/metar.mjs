// airport observation (METAR) display, decoded into plain English
import STATUS from './status.mjs';
import { text, json } from './utils/fetch.mjs';
import WeatherDisplay from './weatherdisplay.mjs';
import { registerDisplay, timeZone } from './navigation.mjs';
import decodeMetar from './utils/metar-decoder.mjs';
import decodeTaf from './utils/taf-decoder.mjs';
import {
	airport, airportCity, airportPoint, loadAirportCity, placeTitle,
} from './utils/local-place.mjs';
import { workMode } from './utils/work-mode.mjs';
import fillFooter from './utils/footer.mjs';
import {
	flightCategory, ceilingFeet, runwayNumber, runwayWind, fogRisk,
} from './utils/metar-view.mjs';

// metar.vatsim.net mirrors real-world METARs and allows browser (CORS) requests without a key
const METAR_URL = (icao) => `https://metar.vatsim.net/${icao}`;

class Metar extends WeatherDisplay {
	constructor(elemId, defaultActive) {
		super(elemId, 'Airport METAR', defaultActive);

		// set timings (seconds on screen)
		this.timing.baseDelay = 12000;
	}

	async getData(_weatherParameters) {
		if (!super.getData(_weatherParameters)) return;

		// no airport set: nothing to show
		const { icao } = airport();
		if (!icao) {
			this.setStatus(STATUS.noData);
			return;
		}
		const [metar] = await Promise.all([getMetar(icao), loadAirportCity()]);
		[this.runways, this.taf] = metar ? await Promise.all([getRunways(), getTaf(icao)]) : [[], null];
		if (!metar) {
			this.setStatus(STATUS.failed);
			return;
		}

		this.data = metar;
		this.timing.totalScreens = 1;

		this.calcNavTiming();
		this.setStatus(STATUS.loaded);
	}

	async drawCanvas() {
		super.drawCanvas();

		drawMetar(this.elem, this.data, this.runways ?? [], this.taf ?? null);

		this.elem.querySelector('.header .title.dual .top').textContent = workMode() ? 'METAR' : placeTitle('Airport');
		this.elem.querySelector('.header .title.dual .bottom').innerHTML = `${airport().icao} METAR`;
		fillFooter(this.elem, []);

		this.finishDraw();
	}
}

const getMetar = async (icao) => {
	try {
		const raw = (await text(METAR_URL(icao))).trim().split('\n')[0];
		if (!raw) throw new Error('Empty METAR response');
		return decodeMetar(raw);
	} catch (error) {
		console.error(`Metar: unable to get METAR for ${icao}`, error);
		return null;
	}
};

// the forecast (TAF) of the airport: the Pi fetches it (the NOAA site does not answer a browser) for the one airport of its configuration, so it is
// shown only when that is the airport of the screen; null otherwise
const getTaf = async (icao) => {
	try {
		const data = await json('http://127.0.0.1:8095/taf.json', { signal: AbortSignal.timeout(10000) });
		return data?.station === icao && data.raw ? decodeTaf(data.raw) : null;
	} catch (error) {
		return null;
	}
};

// the runways of the airport, from the plan the Pi keeps (the same one of the Overhead screen): heading of each one (degrees, from its first
// point to its last) and its length; none when the plan is of another airport or the Pi does not answer
const getRunways = async () => {
	try {
		const point = airportPoint();
		const plan = (await json('http://127.0.0.1:8095/overhead.json', { signal: AbortSignal.timeout(10000) })).airport;
		if (!point || !plan?.map?.runways?.length || Math.abs(plan.lat - point.lat) > 0.05 || Math.abs(plan.lon - point.lon) > 0.05) return [];
		return plan.map.runways.slice(0, 4).map((way) => {
			const [a, b] = [way[0], way.at(-1)];
			const north = b[0] - a[0];
			const east = (b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180);
			return { heading: (Math.atan2(east, north) * 180 / Math.PI + 360) % 360, length: Math.hypot(north, east) };
		}).filter((way) => way.length > 0).sort((a, b) => b.length - a.length)
			// parallel runways (the same heading within 12 degrees) are drawn once
			.filter((way, i, all) => all.slice(0, i).every((other) => { const diff = Math.abs(((way.heading - other.heading + 540) % 360) - 180); return Math.min(diff, 180 - diff) > 12; }));
	} catch (error) {
		return [];
	}
};

const CATEGORY_TEXT = {
	VFR: 'Good',
	MVFR: 'Marginal',
	IFR: 'Poor',
	LIFR: 'Very poor',
};

// "12 min ago", "3 h ago", "2 d ago"
const ageText = (minutes) => {
	if (minutes < 120) return `${minutes} min ago`;
	if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
	return `${Math.round(minutes / 1440)} d ago`;
};

const set = (elem, selector, value) => { elem.querySelector(selector).textContent = value ?? ''; };

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attributes = {}, content = '') => {
	const node = document.createElementNS(SVG_NS, tag);
	Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
	node.textContent = content;
	return node;
};

// point at an angle (degrees clockwise from the top) and a radius around a centre
const polar = (cx, cy, radius, deg) => [cx + radius * Math.sin((deg * Math.PI) / 180), cy - radius * Math.cos((deg * Math.PI) / 180)];
const pt = (point) => point.map((n) => n.toFixed(1)).join(' ');
const arc = (cx, cy, radius, from, to) => `M${pt(polar(cx, cy, radius, from))}A${radius} ${radius} 0 ${(to - from + 360) % 360 > 180 ? 1 : 0} 1 ${pt(polar(cx, cy, radius, to))}`;

// colour class of a value: the flight category it gives, or a neutral one
const tone = (category) => (category ? category.toLowerCase() : 'none');

// short enough for the card: "10 km+", "6 mi+", "Under 1/4 mi"
// metric units: metres, kilometres, hPa (the report gives feet, statute miles or inHg); the wind stays in knots, as the pilots and the owner read it
const metres = (feet) => Math.round((feet * 0.3048) / 10) * 10;
const visibilityText = (d) => {
	if (d.visibilityMetres === null) return 'n/a';
	const more = /or more|^More than/.test(d.visibility) ? '+' : '';
	const under = /^Less than/.test(d.visibility) ? 'Under ' : '';
	if (d.visibilityMetres < 1000) return `${under}${Math.round(d.visibilityMetres / 10) * 10} m`;
	return `${under}${Math.round(d.visibilityMetres / 100) / 10} km${more}`;
};

// wind compass: 36 ticks, the arrow comes in from where the wind blows from, a band shows a variable direction
const drawCompass = (elem, d) => {
	const compass = elem.querySelector('.compass');
	const ticks = [];
	for (let deg = 0; deg < 360; deg += 10) ticks.push(`M${pt(polar(80, 80, deg % 30 ? 46 : 42, deg))}L${pt(polar(80, 80, 50, deg))}`);
	compass.querySelector('.ticks').replaceChildren(svgEl('path', { d: ticks.join('') }));
	const known = d.windDirection !== null;
	const arrow = compass.querySelector('.arrow');
	arrow.classList.toggle('hidden', !known);
	if (known) arrow.setAttribute('transform', `rotate(${d.windDirection} 80 80)`);
	const v = d.windVariation;
	// the band between the two ends of a variable direction, just inside the ring
	const band = v ? `${arc(80, 80, 50, v.from, v.to)}L${pt(polar(80, 80, 43, v.to))}A43 43 0 ${(v.to - v.from + 360) % 360 > 180 ? 1 : 0} 0 ${pt(polar(80, 80, 43, v.from))}Z` : '';
	compass.querySelector('.sector').setAttribute('d', band);
	let centre = 'VRB';
	if (d.windSpeedKt === 0) centre = 'CALM';
	if (d.windSpeedKt === null) centre = 'n/a';
	set(compass, '.centre', (known && `${String(d.windDirection).padStart(3, '0')}°`) || centre);
};

// the size of the cloud of a layer by its cover (1 is the size of a full cloud, CLOUD_HEIGHT high)
const COVER_SIZE = {
	FEW: 0.4, SCT: 0.5, BKN: 0.6, OVC: 0.7, VV: 0.7,
};
// cloud chart: the height scale on the left, every layer drawn as a cloud on its base line, a label with cover and height
// the height of a cloud drawing (units of the chart), at full size, the room kept between two clouds, and the size of a label and the room between two
const CLOUD_HEIGHT = 19;
const CLOUD_GAP = 2.5;
const CLOUD_CLOSE = 7;
const PILL_HEIGHT = 15;
const PILL_GAP = 19;
const drawSky = (elem, d) => {
	const sky = elem.querySelector('.sky');
	// the box is as wide as its tile less the padding, set here in pixels: left to `width: 100%` it came out 23 px wide on the Raspy3 (the chart then spilled out of it);
	// the tile is watched too, so the box follows it
	const tile = sky.parentElement;
	const padding = parseFloat(getComputedStyle(tile).paddingLeft) + parseFloat(getComputedStyle(tile).paddingRight);
	if (tile.clientWidth) sky.style.width = `${tile.clientWidth - padding}px`;
	// the chart is drawn at the width the box has on this screen; drawn while the screen is hidden the box has no size yet, so it is
	// drawn again as soon as it has one
	sky.skyData = d;
	if (!sky.skyWatch) {
		sky.skyWatch = new ResizeObserver(() => {
			if (tile.clientWidth && `${tile.clientWidth}x${sky.clientHeight}` !== sky.skySize) drawSky(elem, sky.skyData);
		});
		sky.skyWatch.observe(sky);
		sky.skyWatch.observe(tile);
	}
	const width = sky.clientWidth || 230;
	const height = sky.clientHeight || 150;
	sky.skySize = `${tile.clientWidth}x${sky.clientHeight}`;
	sky.setAttribute('viewBox', `0 0 ${width} ${height}`);
	const known = d.cloudLayers.filter((layer) => layer.feet !== null).sort((a, b) => a.feet - b.feet);
	const unknown = d.cloudLayers.filter((layer) => layer.feet === null).map((layer) => layer.cover);
	// a label is a pill PILL_HEIGHT high and two labels are PILL_GAP apart: as many layers are drawn as have a label that fits in the chart (at most four);
	// the lowest ones (the ceiling is among them) are drawn and the rest is counted under the 0 line, which takes some room from the bottom
	const slotsIn = (top, bottom) => Math.max(1, Math.min(4, Math.floor((bottom - top - PILL_HEIGHT) / PILL_GAP) + 1));
	const TOP = 5;
	let bottom = height - 7;
	let slots = slotsIn(TOP, bottom);
	if (unknown.length || known.length > slots) {
		bottom = height - 9;
		slots = slotsIn(TOP, bottom);
	}
	const CHART = {
		left: 42, right: width - 8, top: TOP, bottom, puffsFrom: 44,
	};
	const drawn = known.slice(0, slots);
	const high = Math.max(0, ...drawn.map((layer) => metres(layer.feet)));
	// the scale keeps some room above the highest layer (the clouds are drawn above their base)
	const scale = [{ max: 600, step: 100 }, { max: 1500, step: 300 }, { max: 3000, step: 600 }, { max: 4800, step: 1200 }, { max: 6000, step: 1200 }, { max: 12000, step: 2400 }, { max: 15000, step: 3000 }]
		.find((option) => high <= option.max * 0.85) ?? { max: 15000, step: 3000 };
	const { max } = scale;
	const y = (feet) => CHART.bottom - (Math.min(feet, max) / max) * (CHART.bottom - CHART.top);
	const nodes = [];
	// an empty sky has only its message
	for (let i = 0; d.cloudLayers.length && i <= max / scale.step; i += 1) {
		const feet = scale.step * i;
		nodes.push(svgEl('path', { class: 'grid', d: `M${CHART.left} ${y(feet).toFixed(1)}H${CHART.right}` }));
		// a small chart has room for a figure every other line only
		// (the top figure is left out where it would run out of the box)
		if ((height >= 120 || i % 2 === 0) && y(feet) >= 8) {
			nodes.push(svgEl('text', {
				class: 'axis', x: CHART.left - 5, y: (y(feet) + 3).toFixed(1), 'text-anchor': 'end',
			}, feet.toLocaleString('en-US')));
		}
	}
	// the pills are as wide as their text (measured with the pill's own style, plus room for its outline) and sit at the right edge
	const measure = (label) => {
		const probe = svgEl('g', { class: 'pill' });
		probe.append(svgEl('text', {}, label));
		sky.append(probe);
		const textWidth = probe.querySelector('text').getComputedTextLength();
		probe.remove();
		return Math.ceil(textWidth) + 20;
	};
	// one style of caption for the whole chart: with the unit; if one is too wide (four figures with a type), without the comma, and only then without the unit
	// for all (and the axis says "0 m" once)
	const captionOf = (layer, style) => {
		const cover = layer.cover === 'VV' ? 'Obscured' : layer.cover;
		const figure = metres(layer.feet);
		const figureText = ['full', 'short'].includes(style) ? figure.toLocaleString('en-US') : `${figure}`;
		return `${cover} ${figureText}${['full', 'tight'].includes(style) ? ' m' : ''}${layer.type ? ` ${layer.type}` : ''}`;
	};
	const style = ['full', 'tight', 'short', 'plain'].find((one) => Math.max(...drawn.map((layer) => measure(captionOf(layer, one)))) <= 86) ?? 'plain';
	if (['short', 'plain'].includes(style)) nodes.filter((node) => node.classList?.contains('axis') && node.textContent === '0').forEach((node) => { node.textContent = '0 m'; });
	const labels = drawn.map((layer) => {
		const caption = captionOf(layer, style);
		return {
			text: caption, width: measure(caption), y: y(metres(layer.feet)) - 8, base: y(metres(layer.feet)) - 3,
		};
	});
	// every cloud stands on its own base line: its height is CLOUD_HEIGHT times its size, and a layer with another one above it within CLOUD_CLOSE is drawn
	// flatter, down to a strip. Layers closer than that (a few metres apart) are a cluster: they share the width, side by side, each on its own base line
	const bases = drawn.map((layer) => y(metres(layer.feet)));
	const clusters = [];
	bases.forEach((base, i) => {
		if (i && bases[i - 1] - base < CLOUD_CLOSE) clusters[clusters.length - 1].push(i);
		else clusters.push([i]);
	});
	const clusterOf = (i) => clusters.find((cluster) => cluster.includes(i));
	// the room above the cluster of a layer (up to the next layer, or the top of the chart)
	const sizeAbove = (i) => {
		const last = clusterOf(i).at(-1);
		return Math.max(0.2, Math.min(1, (bases[i] - (last + 1 < bases.length ? bases[last + 1] : CHART.top) - CLOUD_GAP) / CLOUD_HEIGHT));
	};
	// labels at the right edge, each at the height of its layer; where two would overlap they are pushed apart, and a short line joins each pill to its layer
	// first upwards, so that none sits on the one below; then, where the top of the chart stops them, downwards again, so that every one stays in the box
	labels.forEach((label, i) => { if (i && label.y > labels[i - 1].y - PILL_GAP) label.y = labels[i - 1].y - PILL_GAP; });
	labels.forEach((label, i) => { label.y = Math.max(label.y, CHART.top + PILL_HEIGHT / 2 + PILL_GAP * (labels.length - 1 - i)); });
	labels.forEach((label) => { label.y = Math.min(label.y, CHART.bottom - 4); });
	// the clouds stay to the left of the labels at their height (all of them)
	const leftOf = (i) => Math.min(...labels.filter((label) => label.y + PILL_HEIGHT / 2 + 1 > bases[i] - CLOUD_HEIGHT - 1 && label.y - PILL_HEIGHT / 2 - 1 < bases[i] + 2)
		.map((label) => CHART.right + 4 - label.width));
	// the room of a layer: its own slice of the width beside the labels (a cluster shares it, with 3 units between the clouds); the cloud is as big as the room and
	// the layer above allow, at least 0.3 (the labels are short enough, see `measure`, for that to fit)
	const spots = drawn.map((layer, i) => {
		const cluster = clusterOf(i);
		const edge = Math.min(...cluster.map(leftOf)) - 3;
		const slice = (edge - CHART.puffsFrom) / cluster.length;
		// a cluster in a room too narrow for its clouds side by side is one cloud, on the lowest layer; the other layers of it keep their line and their label
		const merged = cluster.length > 1 && slice < 14;
		const lead = cluster[0] === i;
		const from = merged ? CHART.puffsFrom : CHART.puffsFrom + slice * cluster.indexOf(i) + (cluster.length > 1 ? 1.5 : 0);
		const span = merged ? edge - CHART.puffsFrom : slice - (cluster.length > 1 ? 3 : 0);
		// the cover shows in the size: few smallest, overcast the largest
		const size = Math.min(sizeAbove(i), COVER_SIZE[layer.cover] ?? 0.6, Math.max(0.3, span / 32));
		return {
			from, span, size, apart: cluster.length > 1, merged, lead, edge, storm: cluster.some((one) => drawn[one].type),
		};
	});
	drawn.forEach((layer, i) => {
		const base = bases[i];
		const {
			from, span, size: shrink, apart, merged, lead, edge, storm,
		} = spots[i];
		const group = svgEl('g', { class: `puffs ${layer.cover.toLowerCase()}${(merged ? storm : layer.type) ? ' storm' : ''}` });
		if (merged && !lead) group.dataset.merged = 'true';
		// one cloud on its line, in the middle of its room
		const x = from + Math.max(15 * shrink, span / 2);
		if (!merged || lead) {
			group.append(
				svgEl('ellipse', {
					cx: x.toFixed(1), cy: (base - 3 * shrink).toFixed(1), rx: 15 * shrink, ry: 4 * shrink,
				}),
				svgEl('circle', { cx: x.toFixed(1), cy: (base - 9 * shrink).toFixed(1), r: 9 * shrink }),
				svgEl('circle', { cx: (x - 10 * shrink).toFixed(1), cy: (base - 5 * shrink).toFixed(1), r: 6.5 * shrink }),
				svgEl('circle', { cx: (x + 10 * shrink).toFixed(1), cy: (base - 5 * shrink).toFixed(1), r: 6.5 * shrink }),
			);
		}
		// the line of a layer in a cluster runs only under its own clouds: across the chart it would cut through the clouds of its neighbours
		// (the lines of the merged layers run from the cloud to the labels)
		const [lineFrom, lineTo] = merged && !lead ? [edge, CHART.right] : [apart ? from : CHART.left, apart ? from + span : CHART.right];
		nodes.push(svgEl('path', { class: 'base', d: `M${lineFrom.toFixed(1)} ${base.toFixed(1)}H${lineTo.toFixed(1)}` }), group);
	});
	labels.forEach((label) => {
		const pillWidth = label.width;
		const lab = svgEl('g', { class: 'pill' });
		if (Math.abs(label.y - label.base) > 3) nodes.push(svgEl('path', { class: 'leader', d: `M${CHART.right + 4 - pillWidth} ${label.y.toFixed(1)}L${CHART.right - pillWidth - 2} ${label.base.toFixed(1)}` }));
		lab.append(svgEl('rect', {
			x: CHART.right + 4 - pillWidth, y: (label.y - PILL_HEIGHT / 2).toFixed(1), width: pillWidth, height: PILL_HEIGHT, rx: PILL_HEIGHT / 2,
		}), svgEl('text', { x: CHART.right - pillWidth / 2 + 4, y: (label.y + 4).toFixed(1), 'text-anchor': 'middle' }, label.text));
		nodes.push(lab);
	});
	// layers without a known height cannot be drawn, and the ones above the fourth are not: they are named at the bottom, under the 0 line
	const notes = [];
	if (unknown.length) notes.push(`${[...new Set(unknown)].map((cover) => (cover === 'VV' ? 'Obscured' : cover)).join(', ')} height n/a`);
	if (known.length > drawn.length) notes.push(`+${known.length - drawn.length} more`);
	if (notes.length) nodes.push(svgEl('text', { class: 'note', x: CHART.left + 8, y: height - 1 }, notes.join(' - ')));
	if (!d.cloudLayers.length) {
		const message = { 'No significant cloud': 'No significant cloud', 'No cloud detected': 'No cloud detected' }[d.clouds[0]] ?? d.clouds[0] ?? 'No cloud data';
		// two lines, centred in the box
		const words = message.split(' ');
		const cut = Math.ceil(words.length / 2);
		[words.slice(0, cut).join(' '), words.slice(cut).join(' ')].filter(Boolean).forEach((line, i, all) => {
			nodes.push(svgEl('text', {
				class: 'none', x: width / 2, y: height / 2 + (i - (all.length - 1) / 2) * 18 + 4, 'text-anchor': 'middle',
			}, line));
		});
	}
	sky.replaceChildren(...nodes);
};

// "100° · 11 kt", "Calm", "VRB · 5 kt", "n/a"
const windText = (d) => {
	if (d.windSpeedKt === null) return 'n/a';
	if (d.windSpeedKt === 0 && !d.windGustKt) return 'Calm';
	const direction = d.windDirection === null ? 'VRB' : `${String(d.windDirection).padStart(3, '0')}°`;
	return `${direction} ${d.windSpeedKt}\u00a0kt`;
};

// the forecast: a timeline of the next 24 hours coloured by flight category (a thin lane for the temporary changes) and the next periods in words
const TAF_KIND = {
	BASE: 'Base', BECMG: 'Then', FM: 'From', TEMPO: 'Temp', PROB: 'Prob',
};
const localHour = (date) => date.toLocaleTimeString([], {
	hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timeZone(),
});
const localDay = (date) => date.toLocaleDateString('en-GB', { weekday: 'short', timeZone: timeZone() });
// the weather of a forecast row in fewer letters (the row is one line): "thunderstorm with heavy rain and hail" is "TS hvy rain&hail"
const shortWeather = (words) => words.replace(/thunderstorm with /g, 'TS ').replace(/thunderstorm/g, 'TS').replace(/ with /g, ' ').replace(/ and /g, '&')
	.replace(/heavy /g, 'hvy ')
	.replace(/small /g, 'sm ')
	.replace(/rain showers/g, 'showers')
	.replace(/light /g, '');

const drawTaf = (elem, taf, nowMs = Date.now()) => {
	const tile = elem.querySelector('.tile.taf');
	tile.hidden = !taf || taf.validTo <= nowMs;
	if (tile.hidden) return;
	const start = nowMs;
	const end = Math.min(taf.validTo.getTime(), start + 24 * 3600 * 1000);
	const place = (time) => Math.max(0, Math.min(100, ((time - start) / (end - start)) * 100));
	const segments = (kinds) => taf.periods.filter((period) => kinds.includes(period.kind) && period.to > start && period.from < end).map((period) => {
		const bar = document.createElement('i');
		bar.className = `c-${tone(period.category)}${period.prob ? ' prob' : ''}`;
		bar.style.left = `${place(period.from)}%`;
		bar.style.width = `${place(period.to) - place(period.from)}%`;
		return bar;
	});
	tile.querySelector('.lane.base').replaceChildren(...segments(['BASE', 'BECMG', 'FM']));
	tile.querySelector('.lane.change').replaceChildren(...segments(['TEMPO', 'PROB']));
	// a mark every six hours of the local time
	const marks = [];
	for (let time = Math.ceil(start / 3600000) * 3600000; time < end; time += 3600000) {
		const hour = new Date(time);
		if (localHour(hour).endsWith(':00') && Number(localHour(hour).slice(0, 2)) % 6 === 0 && place(time) > 6 && place(time) < 94) {
			const mark = document.createElement('em');
			mark.textContent = localHour(hour);
			mark.style.left = `${place(time)}%`;
			marks.push(mark);
		}
	}
	tile.querySelector('.axis').replaceChildren(...marks);
	// the next periods (those not over), the soonest first
	const coming = taf.periods.filter((period) => period.to > start).sort((a, b) => a.from - b.from);
	const shown = coming.slice(0, 3);
	const more = tile.querySelector('.more');
	const list = tile.querySelector('.periods');
	list.replaceChildren(...shown.map((period) => {
		const row = document.createElement('div');
		row.className = `period c-${tone(period.category)}`;
		const when = document.createElement('span');
		when.className = 'when';
		const from = new Date(Math.max(period.from.getTime(), start));
		const day = (date) => (localDay(date) === localDay(new Date(start)) ? '' : `${localDay(date)} `);
		// whole hours without their minutes ("Temp 16-21"), so that the text has the room; the base forecast keeps the minute it starts at
		const hours = (date) => localHour(date).replace(/:00$/, '');
		when.textContent = `${period.prob ? `${period.prob}% ` : ''}${TAF_KIND[period.kind]} ${day(from)}${hours(from)}-${localDay(period.to) === localDay(from) ? '' : `${localDay(period.to)} `}${hours(period.to)}`;
		const chip = document.createElement('b');
		chip.className = 'chip';
		chip.textContent = period.category ?? '';
		const r = period.report;
		const base = taf.periods[0].report;
		const partsOf = (report) => {
			const layer = report.cloudLayers.find((one) => ['BKN', 'OVC', 'VV'].includes(one.cover)) ?? report.cloudLayers[0];
			const ceiling = layer ? `${layer.cover}${layer.feet === null ? '' : ` ${metres(layer.feet).toLocaleString('en-US')} m`}` : '';
			// good visibility (10 km or more) and CAVOK say nothing a forecast row needs; the wind is "300° 18G30" (knots), a calm one is left out
			const visible = report.visibilityMetres === null || report.visibilityMetres >= 9999 || report.cavok ? '' : visibilityText(report);
			const direction = report.windDirection === null ? 'VRB' : `${String(report.windDirection).padStart(3, '0')}°`;
			const calm = report.windSpeedKt === null || (report.windSpeedKt === 0 && !report.windGustKt);
			return [
				shortWeather(report.weather.join(', ').toLowerCase()),
				ceiling,
				visible,
				calm ? '' : `${direction} ${report.windSpeedKt}${report.windGustKt ? `G${report.windGustKt}` : ''}`,
			];
		};
		const baseParts = partsOf(base);
		// the parts in the order of what matters most (weather, ceiling, visibility, wind); a change shows first what differs from the base forecast (and the wind
		// only when it differs); the row is one line and what does not fit is dropped whole, from the end, and counted ("+2"): nothing is cut and nothing goes without a sign
		const differs = (part, i) => period !== taf.periods[0] && part !== baseParts[i];
		// a long weather of the common kind ("rain showers") comes after the ceiling and the visibility, which say why the period has its category;
		// a storm, ice, snow or fog always leads
		const rank = ({ part, i }) => (i === 0 && part.length > 8 && !/TS|freez|snow|hail|fog|sand|dust|squall|funnel/i.test(part) ? 2.5 : i);
		const parts = partsOf(r).map((part, i) => ({ part, i, first: differs(part, i) }))
			.filter(({ part, i }) => part && (i < 3 || period === taf.periods[0] || differs(part, i)))
			.sort((one, other) => Number(other.first) - Number(one.first) || rank(one) - rank(other))
			.map(({ part }) => part);
		const detail = document.createElement('span');
		detail.className = 'text';
		detail.parts = parts;
		detail.weatherFirst = parts[0] === partsOf(r)[0];
		// the ceiling of an IFR or LIFR period is what makes it so: it is never dropped, the weather before it is cut instead
		const ceilingPart = /^L?IFR$/.test(period.category ?? '') ? partsOf(r)[1] : '';
		detail.keep = Math.max(1, parts.indexOf(ceilingPart) + 1);
		row.append(when, chip, detail);
		return row;
	}));
	// each row shows as many of its parts as fit its width; a row has a width only where the tile is on screen, so the fit is made again when it gets one.
	// What is left out is always counted ("+2"): whole parts from the end, then the groups of a weather too long even alone, then all of it but its kind
	const INTENSITY = ['hvy', 'light', 'sm', '+', '-', 'freezing', 'showers', 'shallow', 'patches', 'low', 'blowing', 'drifting', 'partial', 'in', 'the', 'vicinity'];
	const fit = () => list.querySelectorAll('.text').forEach((detail) => {
		const full = () => detail.clientWidth && detail.scrollWidth > detail.clientWidth + 0.5;
		// "+N" counts the parts that are not shown whole: those dropped and the weather when it is cut
		const render = (count, first = detail.parts[0], cut = false) => {
			const dropped = detail.parts.length - count + (cut ? 1 : 0);
			detail.replaceChildren(
				...detail.parts.slice(0, count).map((part, i) => Object.assign(document.createElement('i'), { textContent: i ? part : first })),
				...(dropped > 0 ? [Object.assign(document.createElement('i'), { textContent: `+${dropped}`, className: 'dropped' })] : []),
			);
		};
		let count = detail.parts.length;
		render(count);
		while (count > detail.keep && full()) {
			count -= 1;
			render(count);
		}
		if (!full() || !detail.weatherFirst) return;
		const groups = detail.parts[0].split(', ');
		for (let kept = groups.length - 1; kept >= 1 && full(); kept -= 1) render(detail.keep, groups.slice(0, kept).join(', '), true);
		// the first group alone too long: the kind of weather (its first word that is not an intensity), with the rest counted
		const words = groups[0].split(/[ &]/);
		if (full()) render(detail.keep, words.find((word) => !INTENSITY.includes(word)) ?? words[0], true);
	});
	fit();
	// (the widths are those of the letters in use: measured again once the fonts are loaded)
	document.fonts?.ready.then(() => list.fit?.());
	// one observer for the list, which calls the latest fit
	list.fit = fit;
	if (!list.fitWatch) {
		list.fitWatch = new ResizeObserver(() => { if (list.clientWidth && `${list.clientWidth}` !== list.fitWidth) { list.fitWidth = `${list.clientWidth}`; list.fit(); } });
		list.fitWatch.observe(list);
	}
	more.textContent = coming.length > list.children.length ? `+${coming.length - list.children.length} more` : '';
};

// only the runway, as it lies on the ground (north up): a tall strip for a north-south one like Porto's. The wind is an arrow from where it blows from, split into
// the part across the runway and the part along it (the headwind) by a right angle, each with its figure; without a wind the strip alone
const drawRunwayView = (elem, d, runways, rwy) => {
	const view = elem.querySelector('.rwyview');
	const compass = elem.querySelector('.compass');
	// (SVG elements have no `hidden` property: the attribute does it)
	view.toggleAttribute('hidden', !runways.length);
	compass.toggleAttribute('hidden', runways.length > 0);
	if (!runways.length) return;
	const [cx, cy] = [108, 135];
	const heading = rwy ? rwy.heading : [...runways].sort((a, b) => b.length - a.length)[0].heading;
	const rad = (deg) => (deg * Math.PI) / 180;
	// the strip as long as the picture allows at this heading (200 x 270): an east-west one is shorter
	const length = Math.min(250, 140 / (Math.abs(Math.sin(rad(heading))) + 0.001), 250 / (Math.abs(Math.cos(rad(heading))) + 0.001));
	const axis = [Math.sin(rad(heading)), -Math.cos(rad(heading))];
	const along = (distance) => [cx + axis[0] * distance, cy + axis[1] * distance];
	const upright = (point, content, extra = {}) => svgEl('text', {
		class: 'number', x: point[0].toFixed(1), y: (point[1] + 5).toFixed(1), 'text-anchor': 'middle', ...extra,
	}, content);
	const nodes = [
		// the north mark as on the Overhead Ground page: a solid arrow head (12 x 16) with the N under it
		svgEl('path', { class: 'north-line', d: 'M10 3L16 19H4Z' }),
		svgEl('text', {
			class: 'north', x: 10, y: 40, 'text-anchor': 'middle',
		}, 'N'),
		svgEl('g', { transform: `rotate(${heading} ${cx} ${cy})` }),
	];
	nodes[2].append(
		svgEl('rect', {
			class: 'strip', x: cx - 14, y: cy - length / 2, width: 28, height: length, rx: 3,
		}),
		svgEl('path', { class: 'centreline', d: `M${cx} ${cy - length / 2 + 30}V${cy + length / 2 - 30}` }),
		// the landing direction: a chevron near the threshold, pointing along the runway
		svgEl('path', { class: 'landing', d: `M${cx - 6} ${cy + length / 2 - 38}l6 -8 6 8` }),
	);
	// the threshold (landing end) is at the back of the heading, the far end at the front
	nodes.push(upright(along(-(length / 2 - 14)), runwayNumber(heading)), upright(along(length / 2 - 14), runwayNumber(heading + 180)));
	if (rwy) {
		const from = rad(d.windDirection);
		const speed = d.windSpeedKt;
		let k = Math.min(8, 66 / (speed * Math.abs(Math.sin(from)) + 0.001), 118 / (speed * Math.abs(Math.cos(from)) + 0.001));
		const tipAt = (scale) => [cx + speed * scale * Math.sin(from), cy - speed * scale * Math.cos(from)];
		// the arrow stops short of the runway numbers (a wind along the runway would reach them): 16 units between a number and the line of the arrow
		const numbers = [along(-(length / 2 - 14)), along(length / 2 - 14)];
		const nearArrow = (scale) => numbers.some((number) => {
			const [tx, ty] = tipAt(scale);
			const [dx, dy] = [cx - tx, cy - ty];
			const t = Math.max(0, Math.min(1, (((number[0] - tx) * dx) + ((number[1] - ty) * dy)) / (dx * dx + dy * dy || 1)));
			return Math.hypot(number[0] - (tx + t * dx), number[1] - (ty + t * dy)) < 16;
		});
		while (k > 1 && nearArrow(k)) k *= 0.93;
		const tip = tipAt(k);
		// the foot of the perpendicular on the runway axis
		const reach = (tip[0] - cx) * axis[0] + (tip[1] - cy) * axis[1];
		const foot = [cx + axis[0] * reach, cy + axis[1] * reach];
		const pointOf = (start, end, t) => [start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t];
		const f = (n) => n.toFixed(1);
		nodes.push(
			svgEl('path', { class: 'part', d: `M${f(tip[0])} ${f(tip[1])}L${f(foot[0])} ${f(foot[1])}L${cx} ${cy}` }),
			svgEl('path', { class: 'wind', d: `M${f(tip[0])} ${f(tip[1])}L${cx} ${cy}` }),
			svgEl('circle', {
				class: 'wind-tail', cx: f(tip[0]), cy: f(tip[1]), r: 4,
			}),
		);
		const long = Math.hypot(cx - tip[0], cy - tip[1]) || 1;
		const [ux, uy] = [(cx - tip[0]) / long, (cy - tip[1]) / long];
		const base = [cx - 15 * ux, cy - 15 * uy];
		nodes.push(svgEl('path', { class: 'wind-head', d: `M${cx} ${cy}L${f(base[0] - 7 * uy)} ${f(base[1] + 7 * ux)}L${f(base[0] + 7 * uy)} ${f(base[1] - 7 * ux)}Z` }));
		// the figures beside the two parts of the right angle: each one at the first place that is inside the picture and clear of the strip and of the other
		// figure (the strip is sampled along its axis)
		const half = length / 2;
		const onStrip = (x0, y0, x1, y1) => {
			for (let t = -half; t <= half; t += 6) {
				const [px, py] = along(t);
				if (px > x0 - 16 && px < x1 + 16 && py > y0 - 14 && py < y1 + 14) return true;
			}
			return false;
		};
		// the figures in one block near the tail of the arrow, on its side of the strip: the first place of a grid that is inside the picture and clear of the strip,
		// of the arrow and of the north arrow (the strip is sampled along its axis)
		const lines = [[tip, [cx, cy]], [tip, foot], [foot, [cx, cy]]];
		const onLines = (x0, y0, x1, y1) => lines.some(([start, end]) => [0, 0.2, 0.4, 0.6, 0.8, 1].some((t) => {
			const [px, py] = pointOf(start, end, t);
			return px > x0 - 3 && px < x1 + 3 && py > y0 - 3 && py < y1 + 3;
		}));
		const entries = [];
		if (rwy.cross) entries.push([rwy.cross, 'cross']);
		entries.push([Math.abs(rwy.head), rwy.head < 0 ? 'tail' : 'head']);
		const width = Math.max(...entries.map(([figure, role]) => `${figure} kt ${role}`.length)) * 9;
		const height = entries.length * 18;
		let best = null;
		for (let x0 = 2; x0 <= 198 - width; x0 += 6) {
			for (let y0 = 8; y0 <= 262 - height; y0 += 6) {
				const [x1, y1] = [x0 + width, y0 + height];
				const free = !(x0 < 30 && y0 < 64) && !onStrip(x0, y0, x1, y1) && !onLines(x0, y0, x1, y1);
				// near the tail of the arrow; the side of the strip the arrow is on is preferred
				const distance = Math.hypot((x0 + x1) / 2 - tip[0], (y0 + y1) / 2 - tip[1]) + (((x0 + x1) / 2 - cx) * (tip[0] - cx) < 0 ? 70 : 0);
				if (free && (!best || distance < best.distance)) best = { x0, y0, distance };
			}
		}
		const spot = best ?? { x0: 2, y0: 64 };
		entries.forEach(([figure, role], i) => {
			const node = svgEl('text', {
				class: 'figure', x: f(spot.x0), y: f(spot.y0 + 12 + 18 * i), 'text-anchor': 'start',
			}, `${figure} kt `);
			node.append(svgEl('tspan', { class: 'role' }, role));
			nodes.push(node);
		});
	}
	view.replaceChildren(...nodes);
};

// the dew point, in the words that fit the tile (a two-digit negative one has no room for "point": the figure is never cut)
const dewText = (dew) => {
	if (dew === null) return '';
	return `dew point ${dew}°`.length > 13 ? `dew ${dew}°` : `dew point ${dew}°`;
};

const drawMetar = (elem, d, runways = [], taf = null) => {
	drawTaf(elem, taf);
	const nil = /\sNIL$/.test(d.raw);
	const category = flightCategory(d);
	let caption = 'No category';
	if (category) caption = CATEGORY_TEXT[category];
	else if (nil) caption = 'No report';
	const hero = elem.querySelector('.metar-hero');
	hero.className = `metar-hero c-${tone(category)}`;
	set(hero, '.badge .cat', category ?? '—');
	set(hero, '.cat-text', caption);
	set(hero, '.place .icao', airport().icao);
	set(hero, '.place .city', airportCity() ? ` - ${airportCity()}` : '');

	// the wind, large; orange above 15 kt, red above 25 (the worst of the wind and the gusts)
	const worst = Math.max(d.windSpeedKt ?? 0, d.windGustKt ?? 0);
	let windColour = 'vfr';
	if (worst > 25) windColour = 'ifr';
	else if (worst > 15) windColour = 'orange';
	const windMain = hero.querySelector('.wind-main');
	windMain.textContent = windText(d);
	windMain.className = `wind-main c-${d.windSpeedKt === null ? 'none' : windColour}`;
	const more = [d.windGustKt ? `gusts ${d.windGustKt} kt` : '', d.windVariation ? `varying ${String(d.windVariation.from).padStart(3, '0')}°-${String(d.windVariation.to).padStart(3, '0')}°` : ''].filter(Boolean);
	set(hero, '.wind-more', more.join(' - '));

	// the time of the report in the local time of the screen, and how old it is; what is going to change
	if (d.observed) {
		const local = d.observed.toLocaleTimeString([], {
			hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timeZone(),
		});
		set(hero, '.age', `${local} - ${ageText(Math.max(0, Math.round((Date.now() - d.observed) / 60000)))}`);
	} else set(hero, '.age', '');
	set(hero, '.trend', d.trend && d.trend !== 'No significant change expected' ? d.trend.replace(/ \(.*\)$/, '') : '');

	// the runway to land on and the wind along it and across it; nothing without the runways or a known wind direction
	const rwy = runwayWind(runways, d.windDirection, d.windSpeedKt, d.windGustKt);
	const rwyBox = hero.querySelector('.rwy');
	rwyBox.hidden = !rwy;
	if (rwy) {
		const gust = (part) => (rwy.gust ? ` (G${Math.abs(rwy.gust[part])})` : '');
		set(rwyBox, '.rwy-id', `RWY ${rwy.number}`);
		set(rwyBox, '.head .label', 'Headwind');
		set(rwyBox, '.head b', `${Math.abs(rwy.head)} kt${gust('head')}`);
		set(rwyBox, '.cross .label', 'Crosswind');
		set(rwyBox, '.cross b', `${rwy.cross} kt${gust('cross')}`);
		set(rwyBox, '.rwy-side', rwy.cross ? `from the ${rwy.from}` : '');
		rwyBox.className = `rwy${rwy.cross > 15 ? ' strong' : ''}`;
	}

	const tile = (name, value, sub, colour) => {
		const node = elem.querySelector(`.tile.${name}`);
		node.className = `tile ${name} c-${colour}`;
		node.querySelector('.value').textContent = value;
		if (sub !== undefined) {
			node.querySelector('.sub').textContent = sub;
			// a long sentence (several kinds of weather) gets a smaller type rather than being cut
			node.querySelector('.sub').classList.toggle('long', sub.length > 36);
		}
		return node;
	};
	tile('temperature', d.temperature === null ? 'n/a' : `${d.temperature}°C`, dewText(d.dewPoint), 'temp');
	tile('pressure', d.pressureHpa === null ? 'n/a' : `${Math.round(d.pressureHpa)} hPa`, undefined, 'temp');
	const spread = d.temperature !== null && d.dewPoint !== null ? d.temperature - d.dewPoint : null;
	let humiditySub = spread === null ? '' : `spread ${spread}°`;
	if (fogRisk(d)) humiditySub = 'Fog risk';
	const humidity = tile('humidity', d.humidity === null ? 'n/a' : `${d.humidity}%`, humiditySub, fogRisk(d) ? 'ifr' : 'temp');
	humidity.querySelector('.meter').style.setProperty('--p', `${d.humidity ?? 0}%`);

	// the visibility and the ceiling are coloured by the category each one gives alone
	const visibilityCategory = d.visibilityMetres === null ? null : flightCategory({ visibilityMetres: d.visibilityMetres, cloudLayers: [], cavok: false });
	// one sentence: the weather (or that there is none)
	// (a METAR has three groups of weather at most; more than that ends in "+N more" rather than in a cut)
	const groups = d.weather.map((item, i) => (i ? item.charAt(0).toLowerCase() + item.slice(1) : item));
	const sentence = (groups.length > 3 ? [...groups.slice(0, 3), `+${groups.length - 3} more`] : groups).join(', ') || (nil ? '' : 'No significant weather');
	// the weather in words goes in the main card, under the wind, where there is room for it (a long sentence, of several kinds of weather, in a smaller type)
	const visibility = tile('visibility', visibilityText(d), '', tone(visibilityCategory));
	set(hero, '.hero-weather', sentence);
	hero.querySelector('.hero-weather').classList.toggle('long', sentence.length > 40);
	// the marker on the scale: 0 to 10 km, as far right as 10 km or more
	const mark = d.visibilityMetres === null ? null : Math.min(100, d.visibilityMetres / 100);
	visibility.querySelector('.vis-scale').hidden = mark === null;
	if (mark !== null) visibility.querySelector('.mark').style.left = `${mark}%`;

	// the ceiling by its own category: unknown heights are not a ceiling of 0 or of none
	const ceilingCategory = flightCategory({ visibilityMetres: 10000, cloudLayers: d.cloudLayers, cavok: false });
	const ceiling = ceilingFeet(d.cloudLayers);
	const noHeight = d.cloudLayers.some((layer) => layer.feet === null && ['BKN', 'OVC', 'VV'].includes(layer.cover));
	let ceilingText = ceiling === null ? 'None' : `${metres(ceiling).toLocaleString('en-US')} m`;
	let ceilingColour = tone(ceilingCategory);
	if (nil || (ceiling === null && noHeight)) [ceilingText, ceilingColour] = ['n/a', 'none'];
	else if (d.cloudLayers.some((layer) => layer.cover === 'VV' && layer.feet === null)) [ceilingText, ceilingColour] = ['Obscured', 'lifr'];
	tile('clouds', ceilingText === 'None' ? 'no ceiling' : `ceiling ${ceilingText}`, undefined, ceilingColour);
	drawSky(elem, d);

	drawCompass(elem, d);
	drawRunwayView(elem, d, runways, rwy);
};

// register display
registerDisplay(new Metar('metar', true));
