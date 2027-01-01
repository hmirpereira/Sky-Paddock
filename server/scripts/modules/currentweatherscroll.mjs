import { elemForEach } from './utils/elem.mjs';
import getCurrentWeather from './currentweather.mjs';
import { currentDisplay } from './navigation.mjs';
import { getConditionText } from './utils/weather.mjs';
import piProblems from './utils/pi-health.mjs';
import { newsNow } from './utils/news.mjs';
import { hazardLines } from './utils/hazard-lines.mjs';
import nowPlaying from './utils/now-playing.mjs';
// eslint-disable-next-line import/no-cycle
import settings from './settings.mjs';
import { plainText } from './utils/text.mjs';
import { workMode } from './utils/work-mode.mjs';

// constants
const degree = String.fromCharCode(176);
const LINE_MS = 4000;
// breaking news: shown from the start for a moment, then crawl slowly to the end, then stay a while
const NEWS_HOLD_MS = 3000;
const NEWS_END_MS = 3500;
const NEWS_PX_PER_S = 60;
const BREAKING_PER_ROUND = 2;

// local variables
let timer;
let screenIndex = 0;
let roundNews = [];

// next step after `ms`
const schedule = (ms) => {
	clearTimeout(timer);
	timer = setTimeout(incrementInterval, ms);
};

// start drawing conditions
// reset starts from the first item in the text scroll list
const start = async () => {
	schedule(LINE_MS);
	// draw the data
	const ms = await drawScreen();
	if (ms) schedule(ms);
};

const stop = (reset) => {
	if (reset) screenIndex = 0;
};

// increment interval, roll over
const incrementInterval = async () => {
	// test current screen
	const display = currentDisplay();
	if (!display?.okToDrawCurrentConditions) {
		stop(display?.elemId === 'progress');
		schedule(LINE_MS);
		return;
	}
	screenIndex = (screenIndex + 1) % (allScreens().length);
	// a new round: choose its headlines
	if (screenIndex === 0) pickNews();
	// draw new text
	schedule(LINE_MS);
	const ms = await drawScreen();
	if (ms) schedule(ms);
};

// how long the line stays (ms), or nothing for the usual 4 seconds
const drawScreen = async () => {
	// the Gates notice needs no weather
	const only = allScreens()[0];
	if (only?.notice) {
		screenIndex = 0;
		// already there: do not wipe it again every few seconds
		const shown = [...document.querySelectorAll('.weather-display .scroll .fixed .text-layer.notice:not(.exit)')];
		if (shown.length && shown.every((layer) => layer.textContent === only.notice.join(''))) return undefined;
		drawCondition('').forEach((layer) => {
			layer.classList.add('notice');
			layer.querySelector('.text-content').replaceChildren(...only.notice.map((line) => {
				const span = document.createElement('span');
				span.textContent = line;
				return span;
			}));
		});
		return undefined;
	}
	// get the conditions
	const data = await getCurrentWeather();

	// nothing to do if there's no data yet
	if (!data) return undefined;

	const list = allScreens();
	if (screenIndex >= list.length) screenIndex = 0;
	const item = list[screenIndex];
	if (item?.news || item?.alert) return drawNews(item);
	// Pi warnings are drawn in red
	drawCondition(typeof item === 'string' ? item : item(data), typeof item === 'string');
	return undefined;
};

// headlines for the next round of the bottom line: only breaking news (the rest is on the News screen)
const pickNews = () => {
	roundNews = [];
	if (!settings.newsTicker?.value) return;
	const items = newsNow().items ?? [];
	roundNews = items.filter((item) => item.breaking).slice(0, BREAKING_PER_ROUND).map((item) => ({
		news: true, breaking: item.breaking, top: item.top, source: plainText(item.source), text: plainText(item.title),
	}));
};

// the "screens" are stored in an array for easy addition and removal
const screens = [
	// station name
	(data) => {
		let sanitizedText = 'Conditions at ';
		// Typically an airport with "International" at the second position
		if (data.city.split(' ').length > 2 && data.city.split(' ')[1].toLowerCase() === 'international') {
			sanitizedText += `${data.city.split(' ')[0]} Intl. ${data.city.split(' ')[2]} `;
		// or a very long city name...this will
		// truncate very long airports too, like
		// "John F. Kennedy International Airport"
		} else if (data.city.length > 20) {
			sanitizedText += `${data.city.slice(0, 18)}...`;
		} else {
			sanitizedText += `${data.city} `;
		}
		return sanitizedText;
	},

	// condition
	(data) => `Condition: ${getConditionText(data.TextConditions)}`,

	// temperature
	(data) => {
		const text = `Temp: ${data.Temperature}${degree}${data.TemperatureUnit}`;
		return text;
	},

	// humidity
	(data) => `Humidity: ${data.Humidity}%   Dewpoint: ${data.DewPoint}${degree}${data.TemperatureUnit}`,

	// barometric pressure
	(data) => `Barometric Pressure: ${data.Pressure} ${data.PressureUnit}`,

	// wind
	(data) => {
		let text = data.WindSpeed > 0
			? `Wind: ${data.WindDirection} ${data.WindSpeed} ${data.WindUnit}`
			: 'Wind: Calm';

		if (data.WindGust > 0) {
			text += `   Gusts to ${data.WindGust}`;
		}
		return text;
	},

	// visibility
	(data) => {
		const distance = `${data.Ceiling} ${data.CeilingUnit}`;
		return `Visib: ${data.Visibility} ${data.VisibilityUnit}   Ceiling: ${data.Ceiling === 0 ? 'Unlimited' : distance}`;
	},
];

// the weather lines, then the track playing on the Pi (if any), then one line per IPMA warning (the most severe three), then one line per warning from the
// Pi services (only when there is a problem), then this round's news headlines (if turned on)
// work mode, only while the Gates list is on the screen: a line that it is only information
// two lines: the first larger, the second smaller (see _text-wipe.scss)
const GATES_NOTICE = ['Information only. Changes may occur.', 'Confirm with the duty supervisor.'];
const gatesNotice = () => {
	// the screen is the one being shown (.show; the hidden ones keep their size) and its Gates page is the page on (the others are display: none)
	const gates = document.querySelector('#work-schedule-html.show .schedule-page.assignments');
	return workMode() && gates && gates.style.display !== 'none' && !gates.classList.contains('message') ? [{ notice: GATES_NOTICE }] : [];
};

// while it is shown the bottom line has nothing else: the notice stays, whole and still, as long as the Gates page is on
const allScreens = () => {
	const notice = gatesNotice();
	return notice.length ? notice : [...screens, ...nowPlaying(), ...hazardLines(), ...piProblems(), ...roundNews];
};

// a headline or an IPMA warning: its label, then the text, which crawls to the left until its end is shown.
// In a headline the whole line crawls; in a warning or the Now Playing line only the text does, so its label stays in view.
const drawNews = (item) => {
	const layers = drawCondition(item.text, false, item);
	// measure on the screen being shown (hidden screens have no size)
	let overflow = 0;
	layers.forEach((layer) => {
		const crawler = layer.querySelector('.alert-text');
		if (!layer.offsetParent) return;
		overflow = Math.max(overflow, crawler
			? crawler.offsetWidth - crawler.parentElement.clientWidth
			: layer.querySelector('.text-content').scrollWidth - layer.clientWidth);
	});
	if (overflow <= 0) return NEWS_HOLD_MS + NEWS_END_MS + 1000;
	const crawlMs = Math.round((overflow / NEWS_PX_PER_S) * 1000);
	layers.forEach((layer) => {
		const crawler = layer.querySelector('.alert-text');
		const moving = crawler ?? layer.querySelector('.text-content');
		moving.style.transition = `${crawler ? '' : 'clip-path 0.2s ease-out, '}transform ${crawlMs}ms linear ${NEWS_HOLD_MS}ms`;
		moving.style.transform = `translateX(-${overflow}px)`;
	});
	return NEWS_HOLD_MS + crawlMs + NEWS_END_MS;
};

// internal draw function with preset parameters
const drawCondition = (text, warning = false, news = null) => {
	const layersAdded = [];
	elemForEach('.weather-display .scroll .fixed', (elem) => {
		// Remove old text-layers with exit
		const layers = elem.querySelectorAll('.text-layer');
		layers.forEach((layer) => {
			layer.classList.remove('active');
			layer.classList.add('exit');
			// not on transitionend: on a screen that is not being shown no transition runs, and the old lines piled up
			// there (and showed over the new one when the screen came back)
			setTimeout(() => layer.remove(), 1000);
		});

		// Create new layer with wrapped content
		const newLayer = document.createElement('div');
		newLayer.className = warning ? 'text-layer warning' : 'text-layer';
		const content = document.createElement('div');
		content.className = 'text-content';
		if (news?.alert || news?.fixedLabel) {
			// "AVISO LARANJA  Precipitacao, ate TER 10 NOV 16:45": the label in the colour of the warning level
			// ("Now Playing:" has the same layout, with the look of a headline's source)
			newLayer.classList.add('alert');
			if (news.fixedLabel) newLayer.classList.add('news');
			const label = document.createElement('span');
			label.className = news.fixedLabel ? 'news-source' : `alert-label level-${news.level}`;
			// the space stays with the label, so it is still there while the name crawls
			label.textContent = news.fixedLabel ? `${news.source} ` : news.label;
			// the text sits in a window of its own: when it is too long only it crawls, the label stays
			const frame = document.createElement('span');
			frame.className = 'alert-window';
			const crawler = document.createElement('span');
			crawler.className = 'alert-text';
			crawler.textContent = news.fixedLabel ? text : ` ${text}`;
			frame.appendChild(crawler);
			content.append(label, frame);
		} else if (news) {
			// "BREAKING  Headline..." with a red label; the source is not shown (it is on the News screen)
			newLayer.classList.add('news');
			if (news.breaking) newLayer.classList.add('breaking');
			const source = document.createElement('span');
			source.className = 'news-source';
			source.textContent = news.breaking ? 'BREAKING' : news.source;
			content.append(source, ` ${text}`);
		} else {
			content.textContent = text;
		}
		newLayer.appendChild(content);
		layersAdded.push(newLayer);
		elem.appendChild(newLayer);

		// Force reflow
		// eslint-disable-next-line no-void
		void newLayer.offsetWidth;

		// Trigger wipe
		newLayer.classList.add('active');
	});
	return layersAdded;
};
document.addEventListener('DOMContentLoaded', () => {
	start();
	// work mode: the notice must be on the bottom line as soon as the Gates page is shown (and the weather back as soon as it is not),
	// not at the next step of the line (several seconds later): a small check twice a second
	setInterval(() => {
		if (!workMode()) return;
		const shown = Boolean(document.querySelector('.weather-display .scroll .fixed .text-layer.notice:not(.exit)'));
		if ((gatesNotice().length > 0) !== shown) start();
	}, 500);
});
