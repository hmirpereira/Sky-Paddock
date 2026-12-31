// aircraft around the chosen location, served by the skypaddock-hub service on the Pi
// (the owner's ADS-B receiver first, completed by the adsb.fi network, with adsb.lol as backup; routes from adsbdb.com).
// Page 1: the closest aircraft in the air (flight, airline, route, altitude, speed, type).
// Page 2: radar of everything within 50 km (RANGE_KM), and a list sorted by distance.
// Page 3 (only with aircraft on the ground): airport plan with the aircraft on it, and in grey the
// group's aircraft still on their stand after switching the transponder off (old flight number and stand).
// Metric units.
// Off the Pi the screen is skipped. The airport marker comes from the service (no place in the code).
import STATUS from './status.mjs';
import { json } from './utils/fetch.mjs';
import WeatherDisplay from './weatherdisplay.mjs';
import { registerDisplay } from './navigation.mjs';
import { escapeHtml } from './utils/html.mjs';
import { plainText } from './utils/text.mjs';
import { KM_PER_NM } from './utils/units.mjs';
import { airportPoint, loadAirportCity } from './utils/local-place.mjs';
import { workMode } from './utils/work-mode.mjs';
import runwayPhase from './utils/runway-phase.mjs';
import { tailCode } from './utils/airline-tails.mjs';
import { placer } from './utils/label-place.mjs';

const SERVICE_URL = 'http://127.0.0.1:8095/overhead.json';
// everything on screen is metric; ADS-B gives feet and knots
const RANGE_KM = 50;
// the aircraft move: asked again when the first page is shown and the last answer is older than this
const REFRESH_MS = 60 * 1000;
const M_PER_FT = 0.3048;
const RADAR_RADIUS = 150; // px, keep in sync with _overhead.scss
// the radar background: map tiles (CARTO Dark Matter, from the Pi, which keeps the key and a cache) around home, drawn faint behind the rings
const MAP_ZOOM = 9;
const MAP_URL = (x, y) => `http://127.0.0.1:8095/tiles/dark_all/${MAP_ZOOM}/${x}/${y}.png`;
// a holding pattern as a racetrack: the fix at the end of the inbound leg, right-hand turns, the leg length from the time
// at the speed (1 minute at 230 kt is about 7.1 km), the turns of about 3 km radius (25 degrees of bank). Schematic: the
// AIP chart is the reference, this is only to show where the hold is.
const holdingPattern = ({
	lat, lon, inboundTrue, minutes = 1, speedKt = 230,
}) => {
	const legKm = (speedKt / 60) * minutes * 1.852;
	const turnKm = 3.0;
	const theta = toRad(inboundTrue);
	const along = [Math.sin(theta), Math.cos(theta)]; // east, north of the inbound course
	const right = [Math.cos(theta), -Math.sin(theta)];
	const arc = (cx, cy, from, to, n = 12) => Array.from({ length: n + 1 }, (_, i) => {
		const a = from + ((to - from) * i) / n;
		return [cx + turnKm * Math.cos(a), cy + turnKm * Math.sin(a)];
	});
	// local x across the track (to the right), y along it; the fix at (0, 0)
	const local = [[0, -legKm], [0, 0], ...arc(turnKm, 0, Math.PI, 0), [2 * turnKm, -legKm], ...arc(turnKm, -legKm, 0, -Math.PI), [0, -legKm]];
	return local.map(([x, y]) => {
		const east = x * right[0] + y * along[0];
		const north = x * right[1] + y * along[1];
		return [lat + north / 111.32, lon + east / (111.32 * Math.cos(toRad(lat)))];
	});
};
// other callsign prefixes flying under the same brand
const CALLSIGN_ALIASES = { CLH: 'DLH', EJU: 'EZY', EZS: 'EZY' };
const airlineCode = (callsign) => {
	const code = /^([A-Z]{3})\d/.exec(callsign ?? '')?.[1] ?? null;
	return CALLSIGN_ALIASES[code] ?? code;
};
// flight number (LH1176) from the Pi service; aircraft whose callsign does not give it
// (letters in it, like RYR10UB, or no airline known) show the callsign instead
// Lufthansa aircraft (DLH, and CityLine as DLH) keep the plane picture in its own colours
const isLufthansa = (ac) => airlineCode(ac.callsign) === 'DLH';
// the group's aircraft (Lufthansa, Swiss and Austrian: DLH, CLH, SWR, AUA; OVERHEAD_GROUP on the Pi): stand out on the airport plan
const GROUP_CALLSIGNS = ['DLH', 'CLH', 'SWR', 'AUA'];
const isGroup = (ac) => Boolean(ac.parked || ac.groupStand) || GROUP_CALLSIGNS.includes((ac.callsign ?? '').slice(0, 3));
const flightText = (ac) => ac.flight ?? ac.callsign;
const routeText = (ac) => (ac.from?.iata && ac.to?.iata ? `${ac.from.iata}-${ac.to.iata}` : '');

const toRad = (d) => (d * Math.PI) / 180;
const distanceNm = (a, b) => {
	const dLat = toRad(b.lat - a.lat);
	const dLon = toRad(b.lon - a.lon);
	const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
	return 2 * 3440.065 * Math.asin(Math.sqrt(h));
};
const bearing = (a, b) => {
	const y = Math.sin(toRad(b.lon - a.lon)) * Math.cos(toRad(b.lat));
	const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lon - a.lon));
	return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
};
const compass = (deg) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
const metres = (ac) => Math.round((ac.alt * M_PER_FT) / 10) * 10;
const altitudeText = (ac) => (ac.ground ? 'Ground' : `${metres(ac).toLocaleString('en-US')} m`);
// (an aircraft about to touch down can report a little under zero)
const shortAltitude = (ac) => (ac.ground ? 'GND' : Math.max(0, metres(ac)).toLocaleString('en-US'));
// climbing or descending, as a small triangle drawn in CSS (the Star4000 fonts have no arrows)
const trendOf = (ac) => (!ac.ground && ac.vrate > 300 && 'up') || (!ac.ground && ac.vrate < -300 && 'down') || '';
// the other end of the flight (the route above says which way), or that the route is not known
const cityText = (ac, here) => {
	if (!ac.from?.iata || !ac.to?.iata) return 'Unknown';
	return plainText((ac.to.iata === here ? ac.from.city : ac.to.city) ?? '').replace(/ Island$/, '');
};

// airport plan: lat/lon box around the runways, aprons and buildings
const planBounds = (airport) => {
	// map: { runways: [line, ...], ... }, each line a list of [lat, lon]
	const pts = Object.values(airport.map).flat(1).flat(1);
	const lats = pts.map((pt) => pt[0]);
	const lons = pts.map((pt) => pt[1]);
	return {
		south: Math.min(...lats), north: Math.max(...lats), west: Math.min(...lons), east: Math.max(...lons),
	};
};
const insidePlan = (airport, ac) => {
	const b = planBounds(airport);
	return ac.lat >= b.south - 0.003 && ac.lat <= b.north + 0.003 && ac.lon >= b.west - 0.004 && ac.lon <= b.east + 0.004;
};
// where an aircraft on the ground is: the stand it is parked on (within 40 m, nearly stopped),
// else the taxiway it is on (within 25 m), else nothing
const groundMetres = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos(toRad(a[0])));
const toLine = (pt, a, b) => {
	// distance from a point to a segment, in metres, on a flat local grid
	const k = 111320 * Math.cos(toRad(pt[0]));
	const [px, py] = [pt[1] * k, pt[0] * 111320];
	const [ax, ay] = [a[1] * k, a[0] * 111320];
	const [bx, by] = [b[1] * k, b[0] * 111320];
	const len = (bx - ax) ** 2 + (by - ay) ** 2;
	const f = len ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len)) : 0;
	return Math.hypot(px - (ax + f * (bx - ax)), py - (ay + f * (by - ay)));
};
const whereOnGround = (airport, ac) => {
	const pt = [ac.lat, ac.lon];
	if ((ac.gs ?? 0) < 5) {
		const stand = (airport.stands ?? []).map(([ref, lat, lon]) => [ref, groundMetres(pt, [lat, lon])])
			.sort((a, b) => a[1] - b[1])[0];
		if (stand && stand[1] <= 40) return stand[0];
	}
	const refs = airport.taxiwayRefs ?? [];
	let best = null;
	(airport.map.taxiways ?? []).forEach((way, i) => {
		if (!refs[i]) return;
		for (let j = 1; j < way.length; j += 1) {
			const d = toLine(pt, way[j - 1], way[j]);
			if (d <= 25 && (!best || d < best[1])) best = [refs[i], d];
		}
	});
	return best ? `TWY ${best[0]}` : '';
};

// list of the group's parked aircraft, in the empty corner under the runway (bottom left)
const LIST_BOX = {
	x: 10, y: 166, w: 262, h: 128,
};
const LIST_ROWS = 6;
const LIST_ROWS_RADAR = 5;
const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');

// a 16:9 screen (always so in work mode) uses its whole width (_work-wide.scss)
const fullWidth = () => !!document.querySelector('#divTwc')?.classList.contains('wide');
const planWidth = () => (fullWidth() ? 854 : 640);
const PLAN_H = 310;
// the plan is turned so the longest runway lies across the page, which fills the wide screen
// best; returns the projection and the turn in degrees (clockwise) for the north mark and the arrows
const planProjection = (airport) => {
	const b = planBounds(airport);
	const lat0 = (b.north + b.south) / 2;
	const lon0 = (b.east + b.west) / 2;
	const kx = Math.cos(toRad(lat0));
	// local x east, y south, in degrees of latitude
	const local = (lat, lon) => [(lon - lon0) * kx, lat0 - lat];
	const runway = (airport.map.runways ?? []).map((way) => [way[0], way.at(-1)])
		.sort(([a1, a2], [b1, b2]) => Math.hypot(...local(...b1).map((v, i) => v - local(...b2)[i]))
			- Math.hypot(...local(...a1).map((v, i) => v - local(...a2)[i])))[0];
	let turn = 0;
	if (runway) {
		const [x1, y1] = local(...runway[0]);
		const [x2, y2] = local(...runway[1]);
		turn = -Math.atan2(y2 - y1, x2 - x1) * (180 / Math.PI);
		// keep north on the upper half of the page
		if (turn > 90) turn -= 180;
		if (turn < -90) turn += 180;
	}
	const c = Math.cos(toRad(turn));
	const sn = Math.sin(toRad(turn));
	const turned = (lat, lon) => {
		const [x, y] = local(lat, lon);
		return [x * c - y * sn, x * sn + y * c];
	};
	const pts = Object.values(airport.map).flat(1).flat(1).map((pt) => turned(...pt));
	const xs = pts.map((pt) => pt[0]);
	const ys = pts.map((pt) => pt[1]);
	const minX = Math.min(...xs);
	const minY = Math.min(...ys);
	const w = Math.max(...xs) - minX;
	const h = Math.max(...ys) - minY;
	const scale = Math.min((planWidth() - 60) / w, (PLAN_H - 40) / h);
	const offX = (planWidth() - w * scale) / 2;
	const offY = (PLAN_H - h * scale) / 2;
	const project = (lat, lon) => {
		const [x, y] = turned(lat, lon);
		return { x: offX + (x - minX) * scale, y: offY + (y - minY) * scale };
	};
	return { project, turn };
};

class Overhead extends WeatherDisplay {
	constructor(elemId, defaultActive) {
		super(elemId, 'Overhead', defaultActive);
		this.timing.baseDelay = 12000;
		this.timing.totalScreens = 2;
	}

	async getData(weatherParameters) {
		if (!super.getData(weatherParameters)) return;
		// the centre of the radar: home (the location of the page), or the airport of the settings in work mode
		let home = { lat: (this.weatherParameters ?? weatherParameters).latitude, lon: (this.weatherParameters ?? weatherParameters).longitude };
		if (workMode()) {
			await loadAirportCity();
			home = airportPoint();
			if (!home) {
				this.setStatus(STATUS.noData);
				return;
			}
		}
		this.home = home;
		if (!(await this.fetchAircraft()) || !this.compute()) {
			this.setStatus(STATUS.noData);
			return;
		}
		this.setStatus(STATUS.loaded);
	}

	// the aircraft from the Pi; false (and the old ones kept) when it does not answer
	async fetchAircraft() {
		try {
			const data = await json(SERVICE_URL, { signal: AbortSignal.timeout(5000) });
			this.airport = data.airport ?? null;
			this.allAircraft = data.aircraft ?? [];
			// aircraft of the group still on their stand with the transponder off (last position kept by the Pi)
			this.parked = (data.parked ?? []).map((ac) => ({ ...ac, ground: true, parked: true }));
			this.fetchedAt = Date.now();
			return true;
		} catch (error) {
			console.error('Overhead: no data from the Pi', error);
			return false;
		}
	}

	// what the pages show, from the aircraft and the home; false when there is nothing to show (the pages are then left as they were)
	compute() {
		const aircraft = this.allAircraft
			.map((ac) => ({ ...ac, dist: distanceNm(this.home, ac) * KM_PER_NM, brg: bearing(this.home, ac) }))
			.filter((ac) => ac.dist <= RANGE_KM)
			.sort((a, b) => a.dist - b.dist);
		const closest = aircraft.find((ac) => !ac.ground);
		// aircraft on the airport plan: on the ground, or very low over it (landing or taking off)
		const onAirport = this.airport?.map ? [
			...this.allAircraft.filter((ac) => insidePlan(this.airport, ac) && (ac.ground || ac.alt * M_PER_FT < 300)),
			...this.parked.filter((ac) => insidePlan(this.airport, ac)),
		] : [];
		if (!closest && !onAirport.length) return false;
		this.aircraft = aircraft;
		this.closest = closest;
		this.onAirport = onAirport;
		// aircraft on the ground go to the airport plan page when there is one, so the radar shows what is flying
		this.radarAircraft = onAirport.length ? aircraft.filter((ac) => !ac.ground) : aircraft;
		// work mode: the radar and the airport plan, without Closest Now
		this.pages = [!workMode() && closest && 'closest', closest && 'radar', onAirport.length && 'ground'].filter(Boolean);
		this.timing.totalScreens = this.pages.length;
		this.calcNavTiming();
		return true;
	}

	async drawCanvas() {
		super.drawCanvas();
		// shows the page (and its title) of the screen index with the data at hand
		const showPage = () => {
			const page = this.pages[Math.min(Math.max(this.screenIndex, 0), this.pages.length - 1)];
			['closest', 'radar', 'ground'].forEach((name) => {
				this.elem.querySelector(`.overhead-page.${name}`).style.display = page === name ? 'block' : 'none';
			});
			const titles = { closest: 'Closest Now', radar: `Within ${RANGE_KM} km`, ground: `${this.airport?.name ?? ''} Ground` };
			this.elem.querySelector('.header .title.dual .bottom').innerHTML = titles[page];
			return page;
		};
		// at once, before asking the Pi: the screen is already on show, and until then it would keep the last page of the round before (the airport plan)
		showPage();
		// the data came with the refresh of the whole page (every 10 minutes), too old for a radar: the first page asks the Pi again
		if (this.screenIndex === 0 && Date.now() - this.fetchedAt > REFRESH_MS && await this.fetchAircraft()) this.compute();
		const page = showPage();
		if (page === 'closest') this.drawClosest();
		if (page === 'radar') this.drawRadar();
		if (page === 'ground') this.drawGround();
		this.finishDraw();
	}

	drawGround() {
		const page = this.elem.querySelector('.overhead-page.ground');
		const { project, turn } = planProjection(this.airport);
		const path = (way) => way.map(([lat, lon]) => {
			const p = project(lat, lon);
			return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
		}).join(' ');
		const { map } = this.airport;
		const stands = this.airport.stands ?? [];
		const svg = [
			...(map.aprons ?? []).map((w) => `<polygon class="apron" points="${path(w)}"/>`),
			...(map.buildings ?? []).map((w) => `<polygon class="building" points="${path(w)}"/>`),
			...(map.taxiways ?? []).map((w) => `<polyline class="taxiway" points="${path(w)}"/>`),
			...(map.runways ?? []).map((w) => `<polyline class="runway" points="${path(w)}"/>`),
			...stands.map(([, lat, lon]) => {
				const p = project(lat, lon);
				return `<circle class="stand" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="1.5"/>`;
			}),
		].join('');
		page.querySelector('.plan').innerHTML = `<svg viewBox="0 0 ${planWidth()} ${PLAN_H}">${svg}</svg>`;

		// nothing written may overlap: the list of the group's parked aircraft, aircraft labels, then
		// taxiway letters, then stand numbers (stands are close together, so only the ones with room
		// get their number). Boxes are [x, y, w, h].
		const taken = [];
		const list = this.groupList();
		const listBox = page.querySelector('.group-list');
		listBox.style.display = list.length ? '' : 'none';
		if (list.length) {
			taken.push([fullWidth() ? 34 : LIST_BOX.x, LIST_BOX.y, LIST_BOX.w, LIST_BOX.h]);
			const rows = list.slice(0, LIST_ROWS).map((ac) => `<div class="row${ac.parked ? ' parked' : ''}">`
				+ `<div class="flight">${escapeHtml(flightText(ac))}</div><div class="stand">${escapeHtml(ac.parked ? ac.stand ?? '' : ac.groupStand)}</div>`
				+ `<div class="since">${escapeHtml(clock(ac.since))}</div></div>`);
			if (list.length > LIST_ROWS) rows[LIST_ROWS - 1] = `<div class="row more">+${list.length - LIST_ROWS + 1} more</div>`;
			listBox.querySelector('.rows').innerHTML = rows.join('');
		}
		const edge = fullWidth() ? 30 : 0; // 16:9: clear of the TV's overscan
		const free = (x, y, w, h) => x >= edge && x + w <= planWidth() - edge && y >= 0 && y + h <= PLAN_H
			&& taken.every(([tx, ty, tw, th]) => x >= tx + tw || tx >= x + w || y >= ty + th || ty >= y + h);
		const take = (box) => {
			if (!free(...box)) return false;
			taken.push(box);
			return true;
		};

		// aircraft: arrow in the direction it points, and a box with the airline tail, the flight number and the stand or taxiway.
		// Every box is shown: one that finds no room beside its aircraft goes further off, joined by a line (utils/label-place.mjs)
		taken.push([edge + (fullWidth() ? 4 : 14), 10, 30, 50], [planWidth() - edge - 250, PLAN_H - 18, 250, 18]);
		// the group's aircraft first, so their boxes get the nearest places
		const onAirport = [...this.onAirport].sort((a, b) => isGroup(b) - isGroup(a));
		// every arrow is kept clear first, so no box covers an aircraft (the group's have a ring around them)
		onAirport.forEach((ac) => {
			const p = project(ac.lat, ac.lon);
			taken.push(isGroup(ac) ? [p.x - 17, p.y - 17, 34, 34] : [p.x - 8, p.y - 10, 16, 20]);
		});
		// what the map shows: the boxes go on the empty ground when they can
		const around = (points, pad) => {
			const xs = points.map(([lat, lon]) => project(lat, lon).x);
			const ys = points.map(([lat, lon]) => project(lat, lon).y);
			return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...ys) - Math.min(...ys) + 2 * pad];
		};
		// a runway or a taxiway is long and slanted: one small box every few px along it
		const along = (way) => way.slice(1).flatMap((end, i) => Array.from({ length: 12 }, (_, n) => around([[0, 1].map((k) => way[i][k] + ((end[k] - way[i][k]) * n) / 12)], 4)));
		const drawn = [
			...(map.buildings ?? []).map((w) => around(w, 2)),
			...[...(map.runways ?? []), ...(map.taxiways ?? [])].flatMap(along),
			...stands.map(([, lat, lon]) => around([[lat, lon]], 8)),
			...(this.airport.taxiwayLabels ?? []).map(([, lat, lon]) => around([[lat, lon]], 9)),
		];
		const place = placer({
			left: edge, right: planWidth() - edge, top: 0, bottom: PLAN_H,
		}, taken, drawn);
		const leaders = [];
		const targets = onAirport.map((ac) => {
			const p = project(ac.lat, ac.lon);
			let where = '';
			if (ac.parked) where = ac.stand ?? '';
			else if (ac.ground) where = whereOnGround(this.airport, ac);
			const flight = flightText(ac) ?? '';
			const tail = tailCode(ac.iataAirline, ac.callsign ?? '') ?? tailCode(ac.flight?.slice(0, 2));
			const w = (tail ? 37 : 10) + Math.max(flight.length, where.length) * 8 + 11;
			const spot = place({ x: p.x, y: p.y, r: isGroup(ac) ? 17 : 10 }, w, 36);
			const kind = `${ac.parked ? ' parked' : ''}${isGroup(ac) ? ' group' : ''}`;
			if (spot?.line) {
				const [x1, y1, x2, y2] = spot.line.map((v) => v.toFixed(1));
				leaders.push(`<line class="leader${kind}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
			}
			const label = spot ? `<div class="label${tail ? '' : ' plain'}" style="left:${spot.box[0] - p.x}px; top:${spot.box[1] - p.y}px; width:${w}px; height:${spot.box[3]}px">`
				+ `${tail ? `<img class="tail" src="images/airlines/${tail}.png" alt="">` : ''}<div class="flight">${escapeHtml(flight)}</div>`
				+ `${where ? `<div class="where">${escapeHtml(where)}</div>` : ''}</div>` : '';
			return `<div class="target${ac.ground ? '' : ' moving'}${ac.scheduled ? ' scheduled' : ''}${kind}" style="left:${p.x}px; top:${p.y}px">
				<div class="plane${isLufthansa(ac) ? ' lh' : ''}" style="transform: rotate(${(Number(ac.track) || 0) + turn}deg)"></div>${label}</div>`;
		});

		const marks = [];
		(this.airport.taxiwayLabels ?? []).forEach(([ref, lat, lon]) => {
			const p = project(lat, lon);
			const w = ref.length * 7 + 6;
			if (take([p.x - w / 2, p.y - 7, w, 14])) marks.push(`<div class="twy" style="left:${p.x - w / 2}px; top:${p.y - 7}px; width:${w}px">${escapeHtml(ref)}</div>`);
		});
		stands.forEach(([ref, lat, lon]) => {
			const p = project(lat, lon);
			// a little larger than the text, so the numbers keep a gap between them
			const w = ref.length * 6 + 4;
			// the number just off the stand mark, on whichever side has room
			const spot = [[3, -7], [-3 - w, -7], [-w / 2, -16], [-w / 2, 3]]
				.map(([dx, dy]) => [p.x + dx, p.y + dy]).find(([x, y]) => free(x, y, w, 13));
			if (spot) {
				taken.push([...spot, w, 13]);
				marks.push(`<div class="stand-ref" style="left:${spot[0]}px; top:${spot[1]}px">${escapeHtml(ref)}</div>`);
			}
		});
		page.querySelector('.plan-targets').innerHTML = `${marks.join('')}<svg class="leaders" viewBox="0 0 ${planWidth()} ${PLAN_H}">${leaders.join('')}</svg>${targets.join('')}`;
		page.querySelector('.north .arrow').style.transform = `rotate(${turn}deg)`;
	}

	// the group's aircraft on a stand: transponder on (white) and off (grey), by stand
	groupList() {
		return [...this.allAircraft.filter((ac) => ac.groupStand), ...this.parked.filter((ac) => ac.stand)]
			.sort((a, b) => String(a.groupStand ?? a.stand).localeCompare(String(b.groupStand ?? b.stand), 'en', { numeric: true }));
	}

	drawClosest() {
		const ac = this.closest;
		const card = this.elem.querySelector('.overhead-page.closest');
		card.querySelector('.where').textContent = `${ac.dist.toFixed(1)} km ${compass(ac.brg)} of home`;
		card.querySelector('.callsign').textContent = flightText(ac);
		card.querySelector('.airline').textContent = plainText(ac.airline ?? '');
		const tail = card.querySelector('.tail');
		// only the airlines that have a picture (utils/airline-tails.mjs): asking for the others would be a 404 at every draw
		const tailIata = tailCode(ac.iataAirline, ac.callsign);
		tail.style.display = tailIata ? '' : 'none';
		if (tailIata) tail.src = `images/airlines/${tailIata}.png`;
		// no route, or one that does not fit where the aircraft is (checked by the Pi service)
		card.querySelector('.route').classList.toggle('unknown', !(ac.from?.iata && ac.to?.iata));
		card.querySelector('.from .code').textContent = ac.from?.iata ?? '';
		card.querySelector('.from .city').textContent = plainText(ac.from?.city ?? '');
		card.querySelector('.to .code').textContent = ac.to?.iata ?? '';
		card.querySelector('.to .city').textContent = plainText(ac.to?.city ?? '');
		// the Star4000 fonts have no arrows: climbing or descending is a small triangle drawn in CSS
		let trend = '';
		if (ac.vrate > 300) trend = 'up';
		if (ac.vrate < -300) trend = 'down';
		card.querySelector('.alt .value').innerHTML = `${escapeHtml(altitudeText(ac))}<span class="trend ${trend}"></span>`;
		// an aircraft just picked up can have a position and no ground speed yet
		card.querySelector('.speed .value').textContent = Number.isFinite(ac.gs) ? `${Math.round(ac.gs * KM_PER_NM)} km/h` : '';
		card.querySelector('.type .value').textContent = ac.type ?? '';
		card.querySelector('.reg .value').textContent = ac.reg ?? '';
	}

	// the tiles that cover the scope, placed in scope pixels (the scope is RANGE_KM in every direction); built once per home
	drawMap(scope) {
		const key = `${this.home.lat},${this.home.lon}`;
		if (this.mapKey === key) return;
		this.mapKey = key;
		const n = 2 ** MAP_ZOOM;
		const world = 256 * n;
		const lat = toRad(this.home.lat);
		const cx = ((this.home.lon + 180) / 360) * world;
		const cy = ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * world;
		// scope pixels per tile pixel
		const k = ((40075016.686 * Math.cos(lat)) / world) / ((RANGE_KM * 1000) / RADAR_RADIUS);
		const half = RADAR_RADIUS / k;
		const map = scope.querySelector('.map');
		map.innerHTML = '';
		for (let ty = Math.floor((cy - half) / 256); ty <= Math.floor((cy + half) / 256); ty += 1) {
			for (let tx = Math.floor((cx - half) / 256); tx <= Math.floor((cx + half) / 256); tx += 1) {
				if (ty < 0 || ty >= n) continue; // eslint-disable-line no-continue
				const img = document.createElement('img');
				img.alt = '';
				img.style.left = `${RADAR_RADIUS + (tx * 256 - cx) * k}px`;
				img.style.top = `${RADAR_RADIUS + (ty * 256 - cy) * k}px`;
				img.style.width = `${256 * k + 1}px`;
				img.addEventListener('error', () => img.remove());
				img.src = MAP_URL(((tx % n) + n) % n, ty);
				map.append(img);
			}
		}
	}

	drawRadar() {
		const page = this.elem.querySelector('.overhead-page.radar');
		this.drawMap(page.querySelector('.scope'));
		const scope = page.querySelector('.scope .targets');
		scope.innerHTML = '';
		const place = (lat, lon) => {
			const d = distanceNm(this.home, { lat, lon });
			const b = toRad(bearing(this.home, { lat, lon }));
			const r = ((d * KM_PER_NM) / RANGE_KM) * RADAR_RADIUS;
			return { x: RADAR_RADIUS + r * Math.sin(b), y: RADAR_RADIUS - r * Math.cos(b) };
		};
		// runways, approach tracks and holding patterns (from the airport file of the Pi, not in this code): the runways in
		// grey, the approach solid, the missed approach dashed, the holds as racetracks (right turns, 1 minute, 230 kt)
		const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		svg.setAttribute('class', 'approach');
		svg.setAttribute('viewBox', `0 0 ${2 * RADAR_RADIUS} ${2 * RADAR_RADIUS}`);
		const plot = (points, cls) => {
			const pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
			pl.setAttribute('class', cls);
			pl.setAttribute('points', points.map(([lat, lon]) => `${place(lat, lon).x},${place(lat, lon).y}`).join(' '));
			svg.append(pl);
		};
		(this.airport?.map?.runways ?? []).forEach((line) => plot(line, 'runway'));
		Object.values(this.airport?.approaches ?? {}).forEach(({
			track = [], missed = [], holds = [], routes = [],
		}) => {
			routes.forEach((route) => plot(route.map(([, lat, lon]) => [lat, lon]), 'star'));
			plot(track.map(([, lat, lon]) => [lat, lon]), 'track');
			plot(missed.map(([, lat, lon]) => [lat, lon]), 'missed');
			holds.forEach((hold) => plot(holdingPattern(hold), 'hold'));
		});
		if (svg.childElementCount) scope.append(svg);
		// the airport of the settings, marked and named
		// what no label may cover: the compass letter, the ring distances, the home dot, the airport name and every aircraft
		const rings = { l1: [172, 132, 30, 16], l2: [213, 105, 30, 16], l3: [255, 60, 30, 16] };
		const taken = [[142, 4, 16, 18], [144, 144, 12, 12], ...Object.values(rings)];
		if (this.airport?.lat !== undefined) {
			const spot = place(this.airport.lat, this.airport.lon);
			const airport = document.createElement('div');
			// name on the side away from home, so it does not cover the home mark
			airport.className = `airport ${spot.x < RADAR_RADIUS ? 'west' : 'east'}`;
			airport.style.left = `${spot.x}px`;
			airport.style.top = `${spot.y}px`;
			airport.textContent = this.airport.name ?? '';
			scope.append(airport);
			const nameW = (this.airport.name ?? '').length * 9 + 10;
			const [x, y, w, h] = [spot.x < RADAR_RADIUS ? spot.x - 8 - nameW : spot.x + 8, spot.y - 10, nameW, 20];
			taken.push([x, y, w, h]);
			// a ring distance under the airport name is left out
			Object.entries(rings).forEach(([name, [rx, ry, rw, rh]]) => {
				page.querySelector(`.ring-label.${name}`).hidden = x < rx + rw && rx < x + w && y < ry + rh && ry < y + h;
			});
		}
		this.radarAircraft.forEach((ac) => {
			const p = place(ac.lat, ac.lon);
			taken.push([p.x - 9, p.y - 11, 18, 22]);
		});
		// the names of the points of the charts (where the holds are and where the arrival routes meet), where there is room
		const fixes = Object.values(this.airport?.approaches ?? {}).flatMap(({ holds = [], routes = [] }) => [
			...holds.map((hold) => [hold.fix, hold.lat, hold.lon]),
			...routes.map((route) => route[route.length - 1]),
		]);
		new Map(fixes.map(([name, lat, lon]) => [name, place(lat, lon)])).forEach((p, name) => {
			const [x, y, w, h] = [p.x + 5, p.y - 7, name.length * 9 + 4, 14];
			if (Math.hypot(x + w - RADAR_RADIUS, y + h / 2 - RADAR_RADIUS) > RADAR_RADIUS - 4) return;
			if (taken.some(([tx, ty, tw, th]) => x < tx + tw && tx < x + w && y < ty + th && ty < y + h)) return;
			taken.push([x, y, w, h]);
			const fix = document.createElement('div');
			fix.className = 'fix';
			fix.style.left = `${p.x}px`;
			fix.style.top = `${p.y}px`;
			fix.textContent = name;
			scope.append(fix);
		});
		// each box a little off its aircraft, joined by a line (utils/label-place.mjs); the closest first, so it gets the nearest place
		const labelPlace = placer({
			left: 2, right: 2 * RADAR_RADIUS - 2, top: 2, bottom: 2 * RADAR_RADIUS - 2,
		}, taken);
		const leaders = [];
		// the group's flights are always in the list, whatever their distance, and get their boxes first
		const groupFirst = [...this.radarAircraft].sort((a, b) => isGroup(b) - isGroup(a));
		const picked = new Set(groupFirst.slice(0, LIST_ROWS_RADAR));
		const listed = this.radarAircraft.filter((ac) => picked.has(ac));
		groupFirst.forEach((ac) => {
			const p = place(ac.lat, ac.lon);
			const target = document.createElement('div');
			target.className = `target${ac === this.closest ? ' closest' : ''}${ac.ground ? ' ground' : ''}${isGroup(ac) ? ' group' : ''}`;
			target.style.left = `${p.x}px`;
			target.style.top = `${p.y}px`;
			// aircraft on the ground: a dot at the airport, without a label
			let label = '';
			// only the ones in the list have a box, so a busy sky stays readable; the others are just their plane
			if (!ac.ground && listed.includes(ac)) {
				const flight = flightText(ac) ?? '';
				const alt = `${shortAltitude(ac)} m`;
				const w = Math.max(flight.length * 9, alt.length * 9 + 10) + 10;
				const spot = labelPlace({ x: p.x, y: p.y, r: 15 }, w, 40);
				if (spot) {
					label = `<div class="label" style="left:${spot.box[0] - p.x}px; top:${spot.box[1] - p.y}px; width:${w}px">`
						+ `<div class="flight">${escapeHtml(flight)}</div><div class="height">${escapeHtml(alt)}<span class="trend ${trendOf(ac)}"></span></div></div>`;
					if (spot.line) {
						const [x1, y1, x2, y2] = spot.line.map((v) => v.toFixed(1));
						leaders.push(`<line class="leader${ac === this.closest ? ' closest' : ''}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
					}
				}
			}
			target.innerHTML = ac.ground ? '<div class="dot"></div>'
				: `<div class="plane${isLufthansa(ac) ? ' lh' : ''}" style="transform: rotate(${Number(ac.track) || 0}deg)"></div>${label}`;
			scope.append(target);
		});
		page.querySelector('.scope .leaders').innerHTML = leaders.join('');

		const here = this.airport?.name;
		const lines = listed.map((ac) => {
			// work mode has the width for the airline's name, without the words that only make it long
			const airline = workMode() ? plainText(ac.airline ?? '').replace(/\b(Royal Dutch|Portugal|Europe|Air ?lines?|Airways|International|UK)\b/gi, '').trim() : '';
			const row = this.fillTemplate('overhead-row', {
				number: flightText(ac),
				type: [ac.type, airline].filter(Boolean).join(' '),
				route: routeText(ac),
				city: runwayPhase(this.airport?.map?.runways?.[0], ac) || cityText(ac, here),
				value: shortAltitude(ac),
				speed: Number.isFinite(ac.gs) ? `${Math.round(ac.gs * KM_PER_NM)} km/h` : '',
				dist: `${ac.dist.toFixed(0)}`,
			});
			if (ac === this.closest) row.classList.add('closest');
			if (isGroup(ac)) row.classList.add('group');
			row.querySelector('.trend').className = `trend ${trendOf(ac)}`;
			const tail = row.querySelector('.tail');
			const iata = tailCode(ac.iataAirline, ac.callsign ?? '');
			if (iata) tail.src = `images/airlines/${iata}.png`;
			else tail.style.visibility = 'hidden';
			return row;
		});
		const list = page.querySelector('.overhead-lines');
		list.innerHTML = '';
		list.append(...lines);
	}
}

// register display
registerDisplay(new Overhead('overhead', true));
