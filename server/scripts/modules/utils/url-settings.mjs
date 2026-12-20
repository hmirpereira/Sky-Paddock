// The address of the page: every setting has a short name (windUnits=3), a few presets (mode=work) and a list of screens
// (screens=metar,departures). The long names of the settings (settings-windUnits-select=3.00, metar-checkbox=true) keep working:
// the Pi scripts read them in the TV address. All of it is in docs-src/url-settings.md.

// every setting, with the kind of control that holds it (the long name is settings-<name>-<kind>)
const SETTING_KINDS = {
	airportIcao: 'text',
	ipmaArea: 'select',
	travelCity: 'select',
	windUnits: 'select',
	temperatureUnits: 'select',
	distanceUnits: 'select',
	pressureUnits: 'select',
	hoursFormat: 'select',
	speed: 'select',
	kiosk: 'checkbox',
	debugMode: 'checkbox',
	scanLines: 'checkbox',
	vignette: 'checkbox',
	colorFringe: 'checkbox',
	newsTicker: 'checkbox',
	personalSchedule: 'select',
	personalGates: 'select',
	workMode: 'checkbox',
	musicStream: 'checkbox',
	darkMode: 'select',
	christmas: 'select',
	halloween: 'select',
	snow: 'checkbox',
	wide: 'checkbox',
	screenOrder: 'text',
};

// a preset sets several settings at once; anything else in the address wins over it
const MODES = {
	work: { workMode: 'true', wide: 'true' },
	home: { workMode: 'false' },
};

const longName = (name) => `settings-${name}-${SETTING_KINDS[name]}`;

// the pairs of the address as they are written, in the long form: preset first, then short names, then long names
const expandParams = (pairs) => {
	const expanded = {};
	const mode = pairs.find(([key]) => key === 'mode')?.[1];
	Object.entries(MODES[mode] ?? {}).forEach(([name, value]) => { expanded[longName(name)] = value; });
	pairs.forEach(([key, value]) => { if (SETTING_KINDS[key]) expanded[longName(key)] = value; });
	pairs.forEach(([key, value]) => { expanded[key] = value; });
	// the place: place=Maia, Porto, Portugal and latLon=41.2382,-8.6481 (the long form is latLonQuery and latLon={"lat":..,"lon":..})
	if (expanded.place !== undefined && expanded.latLonQuery === undefined) expanded.latLonQuery = expanded.place;
	const [lat, lon] = /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(expanded.latLon ?? '') ? expanded.latLon.split(',').map(Number) : [];
	if (lat !== undefined) expanded.latLon = JSON.stringify({ lat, lon });
	return expanded;
};

const inList = (list, id) => list.split(',').map((name) => name.trim()).includes(id);

// a screen is on or off by the address: its own value (metar-checkbox=true), or on=status / off=news (on top of the defaults), or the
// whole list screens=metar,departures (the others off); undefined when the address says nothing about it
const screenFromUrl = (params, id) => {
	if (params[`${id}-checkbox`] !== undefined) return params[`${id}-checkbox`] === 'true';
	if (params.off !== undefined && inList(params.off, id)) return false;
	if (params.on !== undefined && inList(params.on, id)) return true;
	if (params.screens === undefined) return undefined;
	return inList(params.screens, id);
};

// "clean=true": what this browser remembered is ignored, so the address alone says everything (the permalink)
const ignoresStored = (params) => params.clean === 'true';

export {
	SETTING_KINDS, MODES, expandParams, longName, screenFromUrl, ignoresStored,
};
