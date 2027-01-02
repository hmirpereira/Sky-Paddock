// work shifts: page 1 shows the next shift with a countdown and the weather at the start and at the end (9 seconds),
// page 2 lists the next 7 days with the weather at the start of each shift (10 seconds),
// page 3, Gates: the flights of my gates today, or of the next day with my gates once the last one has left (of every gate with
// the setting Personal Gates off), with the date in the title, each with the staff on the gate, the stand and
// the ETA of the aircraft that does the rotation, and the supervisors of the day in one line under them.
// Shifts are read from the skypaddock-hub service on the Raspberry Pi, which serves what
// skypaddock-horario extracts from a private schedule spreadsheet. The schedule never leaves the Pi;
// anywhere else this screen is skipped. Weather: Open-Meteo hourly forecast for the chosen location.
import { DateTime } from 'luxon';
import STATUS from './status.mjs';
import { json } from './utils/fetch.mjs';
import WeatherDisplay from './weatherdisplay.mjs';
import { registerDisplay } from './navigation.mjs';
import ConversionHelpers from './utils/conversionHelpers.mjs';
import fillFooter from './utils/footer.mjs';
import { getConditionText } from './utils/weather.mjs';
import { getWeatherRegionalIconFromIconLink } from './icons.mjs';
import settings from './settings.mjs';
import { workMode } from './utils/work-mode.mjs';
import { fitRows, scaleSteps } from './utils/fit-rows.mjs';
import { ON, OFF } from './utils/dark-mode.mjs';
import {
	LOCAL_TZ, shiftTimes, keepDays, stillShown, gatesDay, flightsToCome, gatesLabel, gateStaff,
} from './utils/shifts.mjs';

const SERVICE_URL = 'http://127.0.0.1:8095/schedule.json';

// the (R) schedule of a day, to show in small under the main one (the Pi adds it as day.r; nothing without it)
const rSchedule = (day) => {
	if (!day.r) return {};
	const times = shiftTimes({ ...day.r, date: day.date });
	return {
		'r-shift': day.r.off ? 'Day off' : day.r.code,
		'r-start': times ? ConversionHelpers.formatTime(times.start) : '',
		'r-end': times ? ConversionHelpers.formatTime(times.end) : '',
	};
};

// hourly forecast at the location, 8 days, keyed by local hour ("2026-10-09T03:00");
// kept for an hour, so the 10-minute data refresh does not ask Open-Meteo again each time
const FORECAST_CACHE_MINUTES = 60;
// the Gates page: all the flights of the day go on one page, at the biggest size that fits them (down to 60%); only with more than the
// smallest size takes are there more pages (1/2, 2/2). 252 px: the 280 of the lines minus the 28 of the line of the supervisors
const GATES_HEIGHT = 252;
// work mode: the column headings are 6 px thinner, so the list is 6 px taller
const gatesHeight = () => GATES_HEIGHT + (workMode() ? 6 : 0);
const GATES_PAGE_S = 45;
const GATE_SCALES = scaleSteps(0.6, 0.02);
// work mode (a wide TV, seen from across the room): with few gates the rows grow up to 120 % (1.2, 1.16, ... 1.04, then as above; more and the tail icon touches the number)
const WORK_GATE_SCALES = [...Array.from({ length: 5 }, (_, i) => Math.round((1.2 - i * 0.04) * 100) / 100), ...GATE_SCALES];
const gateScales = () => (workMode() ? WORK_GATE_SCALES : GATE_SCALES);
// the names of a gate: one per line, or in pairs from three on (see drawAssignments); each line is 20 px. In work mode (16:9, wide rows)
// all the names of a gate on one line (the wide rows), on lines of 24 px
const crewLines = (names) => {
	if (workMode()) return Math.min(names, 1);
	return names <= 2 ? names : Math.ceil(names / 2);
};
const crewLineHeight = () => (workMode() ? 24 : 20);
// the height of a row at full size: the tail icon makes it at least 46 px (in work mode 50: 2 px more over and under, the air between the lines of flights)
const gateHeight = (flight) => Math.max(workMode() ? 50 : 46, crewLines(flight.crew?.length ?? 0) * crewLineHeight() + 2);
let forecastCache = null;
const getForecast = async (weatherParameters) => {
	const key = `${weatherParameters.latitude},${weatherParameters.longitude}`;
	if (forecastCache?.key === key && DateTime.now().diff(forecastCache.fetched, 'minutes').minutes < FORECAST_CACHE_MINUTES) {
		return forecastCache.data;
	}
	try {
		const data = await json(`https://api.open-meteo.com/v1/forecast?latitude=${weatherParameters.latitude}&longitude=${weatherParameters.longitude}&hourly=temperature_2m,weather_code,precipitation_probability,wind_speed_10m,is_day&timezone=${encodeURIComponent(LOCAL_TZ)}&forecast_days=8`);
		// Open-Meteo answers errors (e.g. daily limit) with a 200 and { error, reason }
		if (!data?.hourly?.time) throw new Error(data?.reason ?? 'no hourly data');
		const byHour = {};
		(data?.hourly?.time ?? []).forEach((time, i) => {
			byHour[time] = {
				code: data.hourly.weather_code[i],
				temperature: data.hourly.temperature_2m[i],
				rain: data.hourly.precipitation_probability[i],
				wind: data.hourly.wind_speed_10m[i],
				isDay: data.hourly.is_day[i],
			};
		});
		forecastCache = { key, fetched: DateTime.now(), data: byHour };
		return byHour;
	} catch (error) {
		console.warn('WorkSchedule: no forecast', error.message);
		// keep using an older forecast rather than none
		return forecastCache?.data ?? {};
	}
};

// forecast for the hour that contains a time (03:30 uses 03:00)
const weatherAt = (forecast, time) => {
	const hour = forecast[time.startOf('hour').toFormat("yyyy-MM-dd'T'HH:mm")];
	if (!hour) return null;
	const condition = getConditionText(Number(hour.code));
	return {
		condition,
		icon: getWeatherRegionalIconFromIconLink(condition, hour.isDay),
		temperature: Math.round(ConversionHelpers.convertTemperatureUnits(hour.temperature)),
		rain: hour.rain ?? 0,
		wind: Math.round(ConversionHelpers.convertWindUnits(hour.wind)),
	};
};

const countdown = (from, to) => {
	const minutes = Math.max(0, Math.round(to.diff(from, 'minutes').minutes));
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	if (h >= 48) return `${Math.round(h / 24)} days`;
	return h > 0 ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
};

// the short names the Pi sends (`nomes`: roster name in capitals -> the name to show, from its private file of equivalences); empty without it
let shortNames = {};

// "SUELI B" -> "Sueli" (the Pi's short name) or, without one, "Sueli B" (the team file is in capitals)
const niceName = (name) => shortNames[name.trim().toUpperCase()]
	?? name.toLowerCase().replace(/(^|[ .])([a-z])/g, (m, sep, letter) => sep + letter.toUpperCase());

// everybody's gates: with the setting Personal Gates off, or in work mode
const wantsAllGates = () => workMode() || Number(settings.personalGates?.value) === OFF;

class WorkSchedule extends WeatherDisplay {
	constructor(elemId, defaultActive) {
		super(elemId, 'Work Schedule', defaultActive);

		// three pages: Next Shift 9 seconds, Work Schedule 10 seconds, each Gates page 20 seconds
		this.timing.baseDelay = 1000;
		this.timing.delay = [9, 10, 20];
	}

	async getData(weatherParameters) {
		if (!super.getData(weatherParameters)) return;

		let response;
		try {
			response = await json(SERVICE_URL, { signal: AbortSignal.timeout(5000) });
		} catch (error) {
			// not on the Pi, or the service is down: skip the screen quietly
			console.warn('WorkSchedule: schedule service not reachable', error.message);
			this.setStatus(STATUS.noData);
			return;
		}

		// from yesterday on, for a night shift still going on (the file on the Pi is refreshed every hour)
		// the name of the owner as the roster writes it (the Pi sends it)
		this.me = response.me ?? '';
		shortNames = response.nomes ?? {};
		// when the roster was last read on the Pi without error (hourly), for the footer
		const checked = response.checked ?? response.generated;
		this.lastUpdate = checked ? DateTime.fromISO(checked).setZone(LOCAL_TZ) : null;
		// the partner, as the roster writes her name (set on the Pi): her gates join mine, and her name is highlighted too
		this.partner = response.partner ?? '';
		this.days = keepDays(response.days ?? [], DateTime.now().setZone(LOCAL_TZ)).slice(0, 9);
		if (this.days.length === 0) {
			this.setStatus(STATUS.noData);
			return;
		}
		// (work mode shows only the Gates page: no weather at the shifts)
		if (!workMode()) this.forecast = await getForecast(this.weatherParameters ?? weatherParameters);

		// the Gates page (the Pi adds day.gates: [{ dests: ['MUC'], with: ['ANA M'], flights: [...] }]): which day it shows is
		// decided here, with each refresh of the data, so that the time of the page matches what it shows
		this.pickGates();
		this.setGateTiming();
		this.setStatus(STATUS.loaded);
	}

	// my gates, or those of everybody with the setting Personal Gates off (the Pi adds them as day.allGates)
	pickGates() {
		this.allGates = wantsAllGates();
		this.gates = gatesDay(this.days, DateTime.now().setZone(LOCAL_TZ), this.allGates);
	}

	// one row per flight, in the order of the departures (etd, or the time of the team file: "06:40"); a gate with no known
	// flights shows its destination
	// today's flights leave the list as they depart; the flights of a later day all stay
	gateFlights() {
		const { day, later } = this.gates;
		const flights = (day?.gates ?? [])
			.flatMap((gate) => (gate.flights?.length ? gate.flights : [{ number: gate.dests.join('/') }]).map((f) => ({ ...f, crew: gate.with, star: gate.star })))
			.sort((x, y) => (x.etd ?? x.time ?? '').localeCompare(y.etd ?? y.time ?? ''));
		return later ? flights : flightsToCome(flights, day.date, DateTime.now().setZone(LOCAL_TZ));
	}

	// the flights in pages and the size of the rows (utils/fit-rows.mjs); each page is one more screen
	gateLayout() {
		const flights = this.gateFlights();
		const { scale, pages } = fitRows(flights.map(gateHeight), gatesHeight(), gateScales());
		return { scale, pages: pages.map((rows) => rows.map((i) => flights[i])) };
	}

	gatePages() {
		return this.gateLayout().pages;
	}

	setGateTiming() {
		// work mode: the Gates page only, each page at least 45 s (the notice of the bottom line must be readable)
		this.timing.delay = [...(workMode() ? [] : [9, 10]), ...this.gatePages().map(() => (workMode() ? GATES_PAGE_S : 20))];
		this.calcNavTiming();
	}

	async drawCanvas() {
		super.drawCanvas();
		// the setting was changed since the data came: the pages are counted again
		const changed = this.allGates !== wantsAllGates();
		// the day of the Gates page is decided each time it is drawn: once the last flight has left it is the next day with gates
		this.pickGates();
		if (changed) this.setGateTiming();
		// in work mode the first screen is the first Gates page
		const screen = Math.min(Math.max(this.screenIndex, 0), this.timing.totalScreens - 1) + (workMode() ? 2 : 0);
		// the screens after the second are the pages of the Gates page
		const page = Math.min(screen, 2);
		this.elem.querySelector('.schedule-page.week').style.display = page === 1 ? 'block' : 'none';
		this.elem.querySelector('.schedule-page.next').style.display = page === 0 ? 'block' : 'none';
		this.elem.querySelector('.schedule-page.assignments').style.display = page === 2 ? 'block' : 'none';
		// the day of the Gates page in the title: "Gates Today", "Gates Tomorrow" or the date from two days on ("Gates Fri 20/11")
		const gatesDate = this.gates.day ? ` ${gatesLabel(this.gates.day.date, DateTime.now().setZone(LOCAL_TZ))}` : '';
		// work mode: "Gates" and, below, only the day ("Today")
		this.elem.querySelector('.header .title.dual .top').textContent = workMode() ? 'Gates' : 'Work Schedule';
		this.elem.querySelector('.header .title.dual .bottom').innerHTML = workMode() ? gatesDate.trim() || 'Today'
			: ['Next Shift', 'Next 7 Days', `${this.allGates ? 'All ' : ''}Gates${gatesDate}`][page];
		if (page === 0) this.drawNext(); else if (page === 1) this.drawWeek(); else this.drawAssignments(screen - 2);
		// the supervisors and the update time are only on the Gates page: the bar of the other two pages is empty (it used to keep what the Gates page had put in it,
		// over the last day of the week), and the list has its height
		if (page < 2) fillFooter(this.elem, [], 0, 1);
		this.finishDraw();
	}

	drawWeek() {
		const now = DateTime.now().setZone(LOCAL_TZ);
		const today = now.toISODate();
		// today's shift leaves the list once it has ended; yesterday's night shift stays while it lasts
		const days = this.days.filter((day) => stillShown(day, now)).slice(0, 7);
		// the (R) schedule under each day only when the setting Personal Schedule is On
		const showR = Number(settings.personalSchedule?.value) === ON;
		const lines = days.map((day) => {
			const date = DateTime.fromISO(day.date, { zone: LOCAL_TZ });
			const times = shiftTimes(day);
			const row = this.fillTemplate('schedule-row', {
				day: `${date.toFormat('ccc')} ${date.day}`,
				shift: day.off ? 'Day off' : day.code,
				start: times ? ConversionHelpers.formatTime(times.start) : '',
				end: times ? ConversionHelpers.formatTime(times.end) : '',
				temp: '',
				...(showR ? rSchedule(day) : {}),
			});
			// weather at the start of the shift: icon and temperature (hidden on days off or beyond the forecast)
			const weather = times ? weatherAt(this.forecast, times.start) : null;
			const icon = row.querySelector('.wx img');
			if (weather) {
				icon.src = weather.icon;
				row.querySelector('.temp').textContent = `${weather.temperature}°`;
			} else {
				icon.style.visibility = 'hidden';
			}
			if (day.off) row.classList.add('off');
			if (day.date === today) row.classList.add('today');
			return row;
		});
		const list = this.elem.querySelector('.schedule-lines');
		list.innerHTML = '';
		list.append(...lines);
		// with the (R) schedule the rows are laid out for a second, small line under each value
		list.classList.toggle('has-r', showR && days.some((day) => day.r));
	}

	// the gates of the day: flight, staff, stand and ETA of the aircraft that arrives for the rotation; the supervisors under them
	drawAssignments(pageIndex = 0) {
		const { day, later, message } = this.gates;
		// with no gates, only a message in the middle ("Day off", "No gates assigned")
		const box = this.elem.querySelector('.schedule-page.assignments');
		box.classList.toggle('message', !!message);
		box.querySelector('.assign-message').textContent = message;
		const { scale, pages } = this.gateLayout();
		// flights may have left since the pages were counted: never past the last page
		const shown = Math.min(pageIndex, pages.length - 1);
		const flights = pages[shown];
		const gates = flights.map((f) => {
			const block = this.fillTemplate('assign-gate', {});
			const div = (parent, text) => {
				const elem = document.createElement('div');
				elem.textContent = text;
				block.querySelector(parent).append(elem);
				return elem;
			};
			const row = div('.flights', '');
			// airline tail icon to the left of the flight number: images/airlines/<IATA code>.png (none when there is no picture)
			if (/^[A-Z0-9]{2}\d/.test(f.number)) {
				const tail = document.createElement('img');
				tail.alt = '';
				tail.addEventListener('error', () => { tail.style.visibility = 'hidden'; });
				tail.src = `images/airlines/${f.number.slice(0, 2)}.png`;
				row.append(tail);
			}
			// the number with the ramp agent of the flight in small under it ("(R) Rui T"), when the roster names one
			const number = document.createElement('div');
			number.className = 'number';
			number.textContent = f.number;
			const ramp = document.createElement('div');
			ramp.className = 'ramp';
			ramp.textContent = f.ramp ? niceName(f.ramp) : '';
			number.append(ramp);
			row.append(number);
			// the staff as the Pi gives it (me included): two names, one under the other; three or more, in pairs ("A - B", "C"),
			// to use less height
			// (the owner first and in capitals, but not in work mode)
			// (only with Personal Gates on: with it off, and in work mode, every name is like any other)
			const plain = this.allGates;
			const staff = plain ? f.crew.map(niceName) : gateStaff(f.crew, this.me, niceName, this.partner);
			// my name (in the orange of the flight numbers) and the partner's (green) are the ones the Pi gave in capitals
			const crewLine = (names) => {
				const line = div('.crew', '');
				names.forEach((name, n) => {
					// the names of a gate are told apart by a thin bar, with little room round it (_work-schedule.scss)
					if (n) {
						const bar = document.createElement('span');
						bar.className = 'sep';
						bar.textContent = '|';
						line.append(bar);
					}
					const span = document.createElement('span');
					span.textContent = name;
					if (!plain && name === name.toUpperCase()) span.className = name === this.me.trim().toUpperCase() ? 'me' : 'partner';
					line.append(span);
				});
			};
			// a flight of the group that the team file has nobody for (the Pi adds it from the FLIC page with an empty "with")
			if (!staff.length) {
				crewLine(['No team assigned']);
				// who to ask, in small under it
				div('.crew', 'Contact duty SPV').className = 'hint';
			} else if (workMode()) crewLine(staff);
			else if (staff.length <= 2) staff.forEach((name) => crewLine([name]));
			else for (let i = 0; i < staff.length; i += 2) crewLine(staff.slice(i, i + 2));
			// a star to the right of the names of a gate that the Pi marks (who makes a starred team is set on the Pi, not here)
			// (never in work mode: the star is the owner's, with a colleague)
			if (f.star && !workMode()) {
				const star = document.createElement('img');
				star.className = 'star';
				star.alt = '';
				star.src = 'images/star-icon.svg';
				block.querySelector('.crew').append(star);
			}
			// the Pi adds the stand and the ETA of the arriving aircraft to the flight ("S32", "05:55"); empty until they are known
			div('.stands', f.stand ?? '');
			// (-1) or (+1) after an ETA of the day before or of the next day (etaDay, from the Pi)
			const eta = div('.etas', f.eta && f.etaDay ? `${f.eta} (${f.etaDay > 0 ? '+' : ''}${f.etaDay})` : f.eta ?? '');
			// minutes to the arrival in small under the ETA ("T-45"), as of the moment the page is drawn; nothing once it has passed.
			// Under 20 minutes it is orange and blinks slowly, under 10 red and faster
			const at = DateTime.fromISO(`${day.date}T${f.eta}`, { zone: LOCAL_TZ }).plus({ days: f.etaDay ?? 0 });
			const mins = Math.ceil(at.diffNow('minutes').minutes);
			if (!later && at.isValid && mins >= 0) {
				const left = document.createElement('div');
				left.className = 'left';
				if (mins < 20) left.classList.add(mins < 10 ? 'now' : 'soon');
				left.textContent = `T-${mins}`;
				eta.append(left);
			}
			return block;
		});
		const list = this.elem.querySelector('.assign-lines');
		list.replaceChildren(...gates);
		// the size of the rows (--gs, see _work-schedule.scss); one more step smaller if what is drawn is taller than what was counted
		let size = scale;
		list.style.setProperty('--gs', size);
		while (list.scrollHeight > list.clientHeight && size > gateScales().at(-1)) {
			size = Math.round((size - 0.02) * 100) / 100;
			list.style.setProperty('--gs', size);
		}
		// work mode: a gate with many names has them on one line, in a smaller font until they all fit (no cut name)
		if (workMode()) {
			// (measured when the page has a size: while it is hidden everything measures 0, so a ResizeObserver does it once it is shown)
			const fit = (crew) => {
				if (!crew.clientWidth) return;
				crew.style.fontSize = '';
				for (let pt = 17; crew.scrollWidth > crew.clientWidth && pt > 10; pt -= 1) crew.style.fontSize = `${pt - 1}pt`;
			};
			// (again when the font arrives and when the window changes: the box of the names keeps its size then, so the observer does not see it)
			const again = () => list.querySelectorAll('.crew > div').forEach(fit);
			list.querySelectorAll('.crew > div').forEach((crew) => {
				fit(crew);
				new ResizeObserver(() => fit(crew)).observe(crew);
			});
			document.fonts?.ready.then(again);
			if (!this.refitListener) window.addEventListener('resize', () => this.refitNames());
			this.refitListener = true;
			this.refitNames = again;
		}
		// the bottom bar like the other screens: the supervisors of the day in order (morning, afternoon, night), "SPV: Tiago - Cristiano -
		// Angela" (each name once), and the page counter (1/2) when the flights take more than one page
		// "Angela (SV8)": the shift code (`spv`, from the Pi) after each name; the same name with the same code is already once there. An older Pi
		// sends only the names (`supervisors`): each named once
		const supv = day?.spv
			? day.spv.map(({ name, code }) => (code ? `${niceName(name)} (${code})` : niceName(name)))
			: [...new Set(['morning', 'afternoon', 'night'].flatMap((part) => day?.supervisors?.[part] ?? []).map(niceName))];
		const text = document.createElement('span');
		const label = document.createElement('span');
		label.className = 'supv-label';
		label.textContent = 'SPV: ';
		text.append(label, supv.join(' - '));
		// the supervisors and the update time share the centre of the bar and take turns (opacity only, _work-schedule.scss)
		const updated = this.lastUpdate ?? this.loadedAt;
		const parts = [];
		if (supv.length && !message) parts.push(text);
		if (updated) {
			const time = document.createElement('span');
			time.textContent = `Updated ${ConversionHelpers.formatTime(updated)}`;
			parts.push(time);
		}
		parts.forEach((part) => part.classList.add('bar-part'));
		fillFooter(this.elem, parts, shown, message ? 1 : pages.length);
	}

	drawNext() {
		const now = DateTime.now().setZone(LOCAL_TZ);
		// the shift going on now, or the next one
		const shifts = this.days.map((day) => ({ day, times: shiftTimes(day) })).filter((s) => s.times && s.times.end > now);
		const box = this.elem.querySelector('.schedule-page.next');
		if (shifts.length === 0) {
			box.querySelector('.when').textContent = 'No shifts in the next 7 days';
			box.querySelectorAll('.hours, .countdown, .weather-pair').forEach((e) => { e.style.visibility = 'hidden'; });
			return;
		}
		box.querySelectorAll('.hours, .countdown, .weather-pair').forEach((e) => { e.style.visibility = 'visible'; });
		const { day, times } = shifts[0];
		const onShift = times.start <= now;
		box.querySelector('.when').textContent = `${times.start.toFormat('cccc d LLLL')}   ${day.code}`;
		box.querySelector('.hours').textContent = `${ConversionHelpers.formatTime(times.start)} to ${ConversionHelpers.formatTime(times.end)}`;
		box.querySelector('.countdown').textContent = onShift ? `On shift, ends in ${countdown(now, times.end)}` : `Starts in ${countdown(now, times.start)}`;

		[['start', times.start, 'Start'], ['end', times.end, 'End']].forEach(([cls, time, label]) => {
			const elem = box.querySelector(`.weather-pair .${cls}`);
			const weather = weatherAt(this.forecast, time);
			elem.querySelector('.label').textContent = `${label} ${ConversionHelpers.formatTime(time)}`;
			if (!weather) {
				elem.querySelector('.icon img').style.visibility = 'hidden';
				elem.querySelector('.cond').textContent = 'No forecast yet';
				elem.querySelector('.details').textContent = '';
				return;
			}
			elem.querySelector('.icon img').style.visibility = 'visible';
			elem.querySelector('.icon img').src = weather.icon;
			elem.querySelector('.cond').textContent = weather.condition;
			elem.querySelector('.details').textContent = `${weather.temperature}°${ConversionHelpers.getTemperatureUnitText()}  Rain ${weather.rain}%  Wind ${weather.wind} ${ConversionHelpers.getWindUnitText()}`;
		});
	}
}

// register display (off by default: it only works on the Pi running skypaddock-hub and skypaddock-horario)
registerDisplay(new WorkSchedule('work-schedule', true));
