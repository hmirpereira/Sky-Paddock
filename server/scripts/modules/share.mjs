import { SETTING_KINDS, expandParams } from './utils/url-settings.mjs';

document.addEventListener('DOMContentLoaded', () => init());

const init = () => {
	// add action to existing link
	const shareLink = document.querySelector('#share-link');
	shareLink.addEventListener('click', createLink);
	document.querySelector('#tv-link')?.addEventListener('click', createTvLink);

	// if navigator.clipboard does not exist, change text
	if (!navigator?.clipboard) {
		shareLink.textContent = 'Get Permalink';
	}
};

// settings the TV always needs, whatever is chosen on this page (kiosk, widescreen, scan lines; no debug text)
const TV_SETTINGS = {
	'settings-kiosk-checkbox': true,
	'settings-wide-checkbox': true,
	'settings-scanLines-checkbox': true,
	'settings-debugMode-checkbox': false,
};

// the same address with the TV settings, as a "skypaddock-tv url" command for the Pi
const createTvLink = async (e) => {
	e.preventDefault();
	if (!localStorage.getItem('latLon') && !parseQueryString().latLon) return; // the TV needs a location first
	const command = `skypaddock-tv url '${buildUrl(TV_SETTINGS).toString()}'`;
	try {
		await navigator.clipboard.writeText(command);
		const confirmSpan = document.querySelector('#tv-link-copied');
		confirmSpan.style.display = 'inline';
		setTimeout(() => { confirmSpan.style.display = 'none'; }, 5000);
	} catch (error) {
		console.error(error);
	}
};

const createLink = async (e) => {
	// cancel default event (click on hyperlink)
	e.preventDefault();
	const url = buildCompactUrl();

	// send to proper function based on availability of clipboard
	if (navigator?.clipboard) {
		copyToClipboard(url);
	} else {
		writeLinkToPage(url);
	}
};

const buildUrl = (overrides = {}) => {
	// get all checkboxes on page
	const checkboxes = document.querySelectorAll('input[type=checkbox]');

	// list to receive checkbox statuses
	const queryStringElements = {};

	[...checkboxes].forEach((elem) => {
		if (elem?.id) {
			queryStringElements[elem.id] = elem?.checked ?? false;
		}
	});

	// get all select boxes
	const selects = document.querySelectorAll('select');
	[...selects].forEach((elem) => {
		if (elem?.id) {
			queryStringElements[elem.id] = elem?.value ?? 0;
		}
	});

	// text settings (airport code and name)
	document.querySelectorAll('input[type=text][id^="settings-"]').forEach((elem) => {
		if (elem.value.trim()) queryStringElements[elem.id] = elem.value.trim();
	});

	// add the location string (left out when no location has been chosen yet)
	const latLonQuery = localStorage.getItem('latLonQuery') ?? parseQueryString().latLonQuery;
	const latLon = localStorage.getItem('latLon') ?? parseQueryString().latLon;
	if (latLonQuery) queryStringElements.latLonQuery = latLonQuery;
	if (latLon) queryStringElements.latLon = latLon;

	Object.assign(queryStringElements, overrides);

	const queryString = (new URLSearchParams(queryStringElements)).toString();

	return new URL(`?${queryString}`, document.location.href);
};

// the permalink: only what is not the default, in short names (docs-src/url-settings.md), and "clean=true" so that what the other
// browser remembered does not mix with it.
const buildCompactUrl = () => {
	const params = new URLSearchParams();
	const differs = (elem) => elem.dataset.default !== undefined && elem.dataset.default !== String(elem.type === 'checkbox' ? elem.checked : elem.value);
	document.querySelectorAll('[id^="settings-"]').forEach((elem) => {
		const [, name] = elem.id.split('-');
		if (SETTING_KINDS[name] && differs(elem)) params.set(name, elem.type === 'checkbox' ? elem.checked : elem.value);
	});
	// the screens that differ from the default: on=status (on, off by default), off=news (off, on by default)
	const screens = [...document.querySelectorAll('[id$="-checkbox"]:not([id^="settings-"])')].filter(differs);
	[['on', true], ['off', false]].forEach(([key, checked]) => {
		const ids = screens.filter((elem) => elem.checked === checked).map((elem) => elem.id.replace(/-checkbox$/, ''));
		if (ids.length) params.set(key, ids.join(','));
	});
	const place = localStorage.getItem('latLonQuery') ?? parseQueryString().latLonQuery;
	if (place) params.set('place', place);
	try {
		const { lat, lon } = JSON.parse(localStorage.getItem('latLon') ?? parseQueryString().latLon ?? 'null') ?? {};
		if (lat !== undefined) params.set('latLon', `${lat},${lon}`);
	} catch { /* not a place: the link has none */ }
	params.set('clean', 'true');
	return new URL(`?${params}`, document.location.href);
};

const copyToClipboard = async (url) => {
	try {
		// write to clipboard
		await navigator.clipboard.writeText(url.toString());
		// alert user
		const confirmSpan = document.querySelector('#share-link-copied');
		confirmSpan.style.display = 'inline';

		// hide confirm text after 5 seconds
		setTimeout(() => {
			confirmSpan.style.display = 'none';
		}, 5000);
	} catch (error) {
		console.error(error);
	}
};

const writeLinkToPage = (url) => {
	// get elements
	const shareLinkInstructions = document.querySelector('#share-link-instructions');
	const shareLinkUrl = shareLinkInstructions.querySelector('#share-link-url');
	// populate url and display
	shareLinkUrl.value = url;
	shareLinkInstructions.style.display = 'inline';
	// highlight for convenience
	shareLinkUrl.focus();
	shareLinkUrl.select();
};

const parseQueryString = () => {
	// return memoized result
	if (parseQueryString.params) return parseQueryString.params;
	const urlSearchParams = new URLSearchParams(window.location.search);

	// short names, presets and the long names, all in the long form (utils/url-settings.mjs)
	parseQueryString.params = expandParams([...urlSearchParams]);

	return parseQueryString.params;
};

export {
	createLink,
	parseQueryString,
};
