// airport observation (METAR) display, decoded into plain English
import STATUS from './status.mjs';
import { text, json } from './utils/fetch.mjs';
import WeatherDisplay from './weatherdisplay.mjs';
import { registerDisplay, timeZone } from './navigation.mjs';
import decodeMetar from './utils/metar-decoder.mjs';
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

// the cloud layers as rows: a glyph of four clouds filled by the cover (FEW 1, SCT 2, BKN 3, OVC 4), the cover, the height and the type
const COVER_CLOUDS = {
	FEW: 1, SCT: 2, BKN: 3, OVC: 4, VV: 4,
};
const cloudGlyph = (on) => {
	const glyph = svgEl('svg', { viewBox: '0 0 16 10', class: on ? 'on' : '' });
	glyph.append(
		svgEl('circle', { cx: 5, cy: 6, r: 3.2 }),
		svgEl('circle', { cx: 9, cy: 4.5, r: 3.8 }),
		svgEl('circle', { cx: 12.5, cy: 6.3, r: 2.7 }),
		svgEl('rect', {
			x: 2, y: 6, width: 12.5, height: 3, rx: 1.5,
		}),
	);
	return glyph;
};
const drawLayers = (elem, d) => {
	const box = elem.querySelector('.tile.clouds .layers');
	const known = d.cloudLayers.filter((layer) => layer.feet !== null).sort((a, b) => a.feet - b.feet);
	const unknown = d.cloudLayers.filter((layer) => layer.feet === null);
	const rows = [...known, ...unknown].map((layer) => {
		const row = document.createElement('div');
		row.className = `layer ${layer.cover.toLowerCase()}${layer.type ? ' storm' : ''}`;
		const glyphs = document.createElement('span');
		glyphs.className = 'glyphs';
		glyphs.append(...[0, 1, 2, 3].map((n) => cloudGlyph(n < COVER_CLOUDS[layer.cover])));
		const cover = document.createElement('b');
		cover.textContent = layer.cover === 'VV' ? 'VV' : layer.cover;
		const height = document.createElement('span');
		height.className = 'height';
		const base = layer.feet === null ? 'height n/a' : `${metres(layer.feet).toLocaleString('en-US')} m`;
		height.textContent = `${layer.cover === 'VV' ? 'Obscured ' : ''}${base}${layer.type ? ` ${layer.type}` : ''}`;
		row.append(glyphs, cover, height);
		return row;
	});
	box.classList.toggle('two', rows.length > 4);
	if (!rows.length) {
		const none = document.createElement('div');
		none.className = 'none';
		none.textContent = d.cavok ? 'CAVOK' : ({ 'No significant cloud': 'No significant cloud', 'No cloud detected': 'No cloud detected' }[d.clouds[0]] ?? d.clouds[0] ?? 'No cloud data');
		rows.push(none);
	}
	box.replaceChildren(...rows);
};

// "100° · 11 kt", "Calm", "VRB · 5 kt", "n/a"
const windText = (d) => {
	if (d.windSpeedKt === null) return 'n/a';
	if (d.windSpeedKt === 0 && !d.windGustKt) return 'Calm';
	const direction = d.windDirection === null ? 'VRB' : `${String(d.windDirection).padStart(3, '0')}°`;
	return `${direction} ${d.windSpeedKt} kt`;
};

const drawMetar = (elem, d, runways = []) => {
	const nil = /\sNIL$/.test(d.raw);
	const category = flightCategory(d);
	let caption = 'No category';
	if (category) caption = CATEGORY_TEXT[category];
	else if (nil) caption = 'No report';
	const hero = elem.querySelector('.metar-hero');
	hero.className = `metar-hero c-${tone(category)}`;
	set(hero, '.badge .cat', category ?? '—');
	set(hero, '.badge .cat-text', caption);
	set(hero, '.place .icao', airport().icao);
	set(hero, '.place .city', airportCity() ? ` - ${airportCity()}` : '');

	// the wind, large; orange from 15 kt, red from 25 (the worst of the wind and the gusts)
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
		set(hero, '.age', `METAR ${local} - ${ageText(Math.max(0, Math.round((Date.now() - d.observed) / 60000)))}`);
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
		if (sub !== undefined) node.querySelector('.sub').textContent = sub;
		return node;
	};
	tile('temperature', d.temperature === null ? 'n/a' : `${d.temperature}°C`, d.dewPoint === null ? '' : `dew point ${d.dewPoint}°`, 'temp');
	tile('pressure', d.pressureHpa === null ? 'n/a' : `${Math.round(d.pressureHpa)} hPa`, undefined, 'temp');
	const spread = d.temperature !== null && d.dewPoint !== null ? d.temperature - d.dewPoint : null;
	let humiditySub = spread === null ? '' : `spread ${spread}°`;
	if (fogRisk(d)) humiditySub = 'Fog risk';
	const humidity = tile('humidity', d.humidity === null ? 'n/a' : `${d.humidity}%`, humiditySub, fogRisk(d) ? 'ifr' : 'temp');
	humidity.querySelector('.meter').style.setProperty('--p', `${d.humidity ?? 0}%`);

	// the visibility and the ceiling are coloured by the category each one gives alone
	const visibilityCategory = d.visibilityMetres === null ? null : flightCategory({ visibilityMetres: d.visibilityMetres, cloudLayers: [], cavok: false });
	// one sentence: the weather (or that there is none)
	const sentence = d.weather.map((item, i) => (i ? item.charAt(0).toLowerCase() + item.slice(1) : item)).join(', ') || (nil ? '' : 'No significant weather');
	const visibility = tile('visibility', visibilityText(d), sentence, tone(visibilityCategory));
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
	tile('clouds', ceilingText, undefined, ceilingColour);
	drawLayers(elem, d);

	drawCompass(elem, d, runways);
};

// register display
registerDisplay(new Metar('metar', true));
