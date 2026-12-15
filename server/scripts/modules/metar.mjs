// airport observation (METAR) display, decoded into plain English
import STATUS from './status.mjs';
import { text, json } from './utils/fetch.mjs';
import WeatherDisplay from './weatherdisplay.mjs';
import { registerDisplay, timeZone } from './navigation.mjs';
import decodeMetar from './utils/metar-decoder.mjs';
import {
	airport, airportPoint, loadAirportCity, placeTitle,
} from './utils/local-place.mjs';
import { workMode } from './utils/work-mode.mjs';
import fillFooter from './utils/footer.mjs';
import { flightCategory, ceilingFeet } from './utils/metar-view.mjs';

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
		this.runways = metar ? await getRunways() : [];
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

		drawMetar(this.elem, this.data, this.runways ?? []);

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

// the runways of the airport, from the plan the Pi keeps (the same one of the Overhead screen): heading of each one (degrees, from its first
// point to its last) and its length; none when the plan is of another airport or the Pi does not answer
const getRunways = async () => {
	try {
		const point = airportPoint();
		const plan = (await json('http://127.0.0.1:8095/overhead.json', { signal: AbortSignal.timeout(3000) })).airport;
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

// colour class of a card: the flight category it gives, or a neutral one
const tone = (category) => (category ? category.toLowerCase() : 'none');
const card = (elem, name, value, caption, colour) => {
	const node = elem.querySelector(`.card.${name}`);
	node.className = `card ${name} c-${colour}`;
	node.querySelector('.value').textContent = value;
	node.querySelector('.value').classList.toggle('long', value.length > 8 || (value.length > 7 && value.includes(',')));
	if (caption !== undefined) node.querySelector('.caption').textContent = caption;
};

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
// runway number from a heading: 100 degrees is 10, 280 is 28
const runwayNumber = (heading) => String(Math.round(heading / 10) % 36 || 36).padStart(2, '0');
// the runways as thin strips along their heading, with the numbers at the ends; the end that faces the wind (the one to land on, with the most headwind) is in orange
const drawRunways = (compass, runways, wind) => {
	const longest = Math.max(...runways.map((way) => way.length));
	compass.querySelector('.runways').replaceChildren(...runways.map((way) => {
		// drawn flat, turned to its heading, the numbers reading left to right
		let angle = way.heading - 90;
		if (angle > 90) angle -= 180;
		if (angle <= -90) angle += 180;
		const right = (angle + 90 + 360) % 360;
		const half = Math.floor(44 * Math.max(0.6, way.length / longest));
		// the headwind of each end: the cosine of the angle between its landing heading and where the wind comes from
		const headwind = (heading) => (wind === null ? -2 : Math.cos(((heading - wind) * Math.PI) / 180));
		const leftInto = headwind(right) >= headwind(right + 180);
		const group = svgEl('g', { transform: `rotate(${angle.toFixed(1)} 80 80)` });
		group.append(
			svgEl('rect', {
				x: 80 - half, y: 74, width: half * 2, height: 12, rx: 1,
			}),
			svgEl('path', { d: `M${80 - half + 18} 80H${80 + half - 18}` }),
			svgEl('text', {
				x: 80 - half + 8, y: 83, 'text-anchor': 'middle', class: wind !== null && leftInto ? 'into' : '',
			}, runwayNumber(right)),
			svgEl('text', {
				x: 80 + half - 8, y: 83, 'text-anchor': 'middle', class: wind !== null && !leftInto ? 'into' : '',
			}, runwayNumber(right + 180)),
		);
		return group;
	}));
};

const drawCompass = (elem, d, runways) => {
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
	drawRunways(compass, runways, known && d.windSpeedKt > 0 ? d.windDirection : null);
	// the runways take the middle of the compass, so the direction is then written in the wind card
	set(compass, '.centre', runways.length ? '' : (known && `${String(d.windDirection).padStart(3, '0')}°`) || centre);
};

// wind speed dial: 0 to 45 kt over 270 degrees, green up to 15, orange up to 25, red above; a needle and a mark for the gusts
const SPEED_MAX = 45;
const speedAngle = (kt) => -135 + (270 * Math.min(kt, SPEED_MAX)) / SPEED_MAX;
const drawSpeed = (elem, d) => {
	const dial = elem.querySelector('.speed');
	dial.querySelector('.band.green').setAttribute('d', arc(70, 80, 52, speedAngle(0), speedAngle(15)));
	dial.querySelector('.band.orange').setAttribute('d', arc(70, 80, 52, speedAngle(15), speedAngle(25)));
	dial.querySelector('.band.red').setAttribute('d', arc(70, 80, 52, speedAngle(25), speedAngle(SPEED_MAX)));
	dial.querySelector('.labels').replaceChildren(...[0, 10, 20, 30, 40].map((kt) => {
		const [x, y] = polar(70, 83, 64, speedAngle(kt));
		return svgEl('text', { x: x.toFixed(1), y: y.toFixed(1), 'text-anchor': 'middle' }, String(kt));
	}));
	const known = d.windSpeedKt !== null;
	const needle = dial.querySelector('.needle');
	needle.classList.toggle('hidden', !known);
	if (known) needle.setAttribute('transform', `rotate(${speedAngle(d.windSpeedKt)} 70 80)`);
	dial.querySelector('.gustmark').setAttribute('d', d.windGustKt ? `M${pt(polar(70, 80, 46, speedAngle(d.windGustKt)))}L${pt(polar(70, 80, 56, speedAngle(d.windGustKt)))}` : '');
	set(dial, '.reading', known ? String(d.windSpeedKt) : 'n/a');
	dial.querySelector('.unit').classList.toggle('hidden', !known);
	set(dial, '.gusts', d.windGustKt ? `gusts ${d.windGustKt} kt` : '');
};

// cloud chart: the height scale on the left, every layer drawn as a row of clouds at its base, a label with cover and height
const COVER_PUFFS = {
	FEW: 3, SCT: 5, BKN: 8, OVC: 11, VV: 11,
};
const drawSky = (elem, d) => {
	const sky = elem.querySelector('.sky');
	// the chart is drawn at the width the box has on this screen; drawn while the screen is hidden the box has no size yet, so it is
	// drawn again as soon as it has one
	sky.skyData = d;
	if (!sky.skyWatch) {
		sky.skyWatch = new ResizeObserver(() => {
			if (sky.clientWidth && `${sky.clientWidth}x${sky.clientHeight}` !== sky.skySize) drawSky(elem, sky.skyData);
		});
		sky.skyWatch.observe(sky);
	}
	const width = sky.clientWidth || 230;
	const height = sky.clientHeight || 150;
	sky.skySize = `${sky.clientWidth}x${sky.clientHeight}`;
	sky.setAttribute('viewBox', `0 0 ${width} ${height}`);
	const CHART = {
		left: 42, right: width - 8, top: 12, bottom: height - 16, puffsFrom: 62, puffsTo: width - 62,
	};
	const high = Math.max(0, ...d.cloudLayers.map((layer) => (layer.feet === null ? 0 : metres(layer.feet))));
	// the scale keeps some room above the highest layer (the clouds are drawn above their base)
	const scale = [{ max: 600, step: 100 }, { max: 1500, step: 300 }, { max: 3000, step: 600 }, { max: 6000, step: 1200 }, { max: 12000, step: 2400 }, { max: 15000, step: 3000 }]
		.find((option) => high <= option.max * 0.85) ?? { max: 15000, step: 3000 };
	const { max } = scale;
	const y = (feet) => CHART.bottom - (Math.min(feet, max) / max) * (CHART.bottom - CHART.top);
	const nodes = [];
	// an empty sky has only its message
	for (let i = 0; d.cloudLayers.length && i <= max / scale.step; i += 1) {
		const feet = scale.step * i;
		nodes.push(svgEl('path', { class: 'grid', d: `M${CHART.left} ${y(feet).toFixed(1)}H${CHART.right}` }));
		nodes.push(svgEl('text', {
			class: 'axis', x: CHART.left - 5, y: (y(feet) + 3).toFixed(1), 'text-anchor': 'end',
		}, feet.toLocaleString('en-US')));
	}
	const drawn = d.cloudLayers.filter((layer) => layer.feet !== null).sort((a, b) => a.feet - b.feet);
	const labels = [];
	drawn.forEach((layer) => {
		const base = y(metres(layer.feet));
		const puffs = COVER_PUFFS[layer.cover];
		const group = svgEl('g', { class: `puffs ${layer.cover.toLowerCase()}${layer.type ? ' storm' : ''}` });
		for (let i = 0; i < puffs; i += 1) {
			const x = CHART.puffsFrom + ((CHART.puffsTo - CHART.puffsFrom) * (puffs === 1 ? 0.5 : i / (puffs - 1)));
			group.append(
				svgEl('ellipse', {
					cx: x.toFixed(1), cy: (base - 3).toFixed(1), rx: 15, ry: 4,
				}),
				svgEl('circle', { cx: x.toFixed(1), cy: (base - 9).toFixed(1), r: 9 }),
				svgEl('circle', { cx: (x - 10).toFixed(1), cy: (base - 5).toFixed(1), r: 6.5 }),
				svgEl('circle', { cx: (x + 10).toFixed(1), cy: (base - 5).toFixed(1), r: 6.5 }),
			);
		}
		nodes.push(svgEl('path', { class: 'base', d: `M${CHART.left} ${base.toFixed(1)}H${CHART.right}` }), group);
		labels.push({ y: base - 8, text: `${layer.cover === 'VV' ? 'Obscured' : layer.cover} ${metres(layer.feet).toLocaleString('en-US')} m${layer.type ? ` ${layer.type}` : ''}` });
	});
	// labels at the right edge, pushed apart so that they never overlap
	// first upwards, so that none sits on the one below; then, where the top of the chart stops them, downwards again, so that every one stays in the box
	labels.forEach((label, i) => { if (i && label.y > labels[i - 1].y - 18) label.y = labels[i - 1].y - 18; });
	labels.forEach((label, i) => { label.y = Math.max(label.y, CHART.top + 8 + 18 * (labels.length - 1 - i)); });
	labels.forEach((label) => {
		const pillWidth = label.text.length * 7 + 12;
		const lab = svgEl('g', { class: 'pill' });
		lab.append(svgEl('rect', {
			x: CHART.right + 4 - pillWidth, y: (label.y - 8).toFixed(1), width: pillWidth, height: 16, rx: 8,
		}), svgEl('text', { x: CHART.right - pillWidth / 2 + 4, y: (label.y + 4).toFixed(1), 'text-anchor': 'middle' }, label.text));
		nodes.push(lab);
	});
	// layers without a known height cannot be drawn: they are named at the top
	const unknown = d.cloudLayers.filter((layer) => layer.feet === null).map((layer) => layer.cover);
	if (unknown.length) nodes.push(svgEl('text', { class: 'note', x: CHART.left + 8, y: CHART.top + 12 }, `${[...new Set(unknown)].map((cover) => (cover === 'VV' ? 'Obscured' : cover)).join(', ')} height n/a`));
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

const drawMetar = (elem, d, runways = []) => {
	const category = flightCategory(d);
	let caption = 'No category';
	if (category) caption = CATEGORY_TEXT[category];
	else if (/\sNIL$/.test(d.raw)) caption = 'No report';
	card(elem, 'category', category ?? '—', caption, tone(category));

	card(elem, 'temperature', d.temperature === null ? 'n/a' : `${d.temperature}°C`, d.dewPoint !== null ? `dew ${d.dewPoint}°` : 'Temperature', 'temp');

	const worst = Math.max(d.windSpeedKt ?? 0, d.windGustKt ?? 0);
	let windColour = 'vfr';
	if (worst > 25) windColour = 'ifr';
	else if (worst > 15) windColour = 'orange';
	let windValue = `${d.windSpeedKt} kt`;
	if (d.windSpeedKt === null) windValue = 'n/a';
	else if (d.windSpeedKt === 0 && !d.windGustKt) windValue = 'Calm';
	let windCaption = 'Wind';
	if (d.windDirection !== null) windCaption = `${String(d.windDirection).padStart(3, '0')}°${d.windGustKt ? ` G${d.windGustKt}` : ''}`;
	else if (d.windGustKt) windCaption = `gusts ${d.windGustKt} kt`;
	else if (d.windSpeedKt) windCaption = 'Variable';
	card(elem, 'wind', windValue, windCaption, d.windSpeedKt === null ? 'none' : windColour);

	// the visibility and the ceiling are coloured by the category each one gives alone
	const visibilityCategory = d.visibilityMetres === null ? null : flightCategory({ visibilityMetres: d.visibilityMetres, cloudLayers: [], cavok: false });
	card(elem, 'visibility', visibilityText(d), undefined, tone(visibilityCategory));
	// the ceiling by its own category: unknown heights are not a ceiling of 0 or of none
	const ceilingCategory = flightCategory({ visibilityMetres: 10000, cloudLayers: d.cloudLayers, cavok: false });
	const ceiling = ceilingFeet(d.cloudLayers);
	const noHeight = d.cloudLayers.some((layer) => layer.feet === null && ['BKN', 'OVC', 'VV'].includes(layer.cover));
	if (/\sNIL$/.test(d.raw)) card(elem, 'ceiling', 'n/a', undefined, 'none');
	else if (d.cloudLayers.some((layer) => layer.cover === 'VV' && layer.feet === null)) card(elem, 'ceiling', 'Obscured', undefined, 'lifr');
	else if (ceiling === null && noHeight) card(elem, 'ceiling', 'n/a', undefined, 'none');
	else card(elem, 'ceiling', ceiling === null ? 'None' : `${metres(ceiling).toLocaleString('en-US')} m`, undefined, tone(ceilingCategory));

	card(elem, 'pressure', d.pressureHpa === null ? 'n/a' : `${Math.round(d.pressureHpa)} hPa`, undefined, 'temp');

	drawCompass(elem, d, runways);
	drawSpeed(elem, d);
	drawSky(elem, d);

	// one sentence: the weather, then what is going to change; the age of the report at the right
	const sentence = [d.weather.map((item, i) => (i ? item.charAt(0).toLowerCase() + item.slice(1) : item)).join(', ') || (/\sNIL$/.test(d.raw) ? '' : 'No significant weather'), d.trend && d.trend !== 'No significant change expected' ? d.trend.replace(/ \(.*\)$/, '') : ''].filter(Boolean).join(' - ');
	set(elem, '.metar-notes .sentence', sentence.charAt(0).toUpperCase() + sentence.slice(1));
	if (d.observed) {
		// the time of the report in the local time of the screen
		const local = d.observed.toLocaleTimeString([], {
			hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timeZone(),
		});
		set(elem, '.metar-notes .age', `${local}, ${ageText(Math.max(0, Math.round((Date.now() - d.observed) / 60000)))}`);
	} else set(elem, '.metar-notes .age', '');
};

// register display
registerDisplay(new Metar('metar', true));
