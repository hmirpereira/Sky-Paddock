// work mode (for a break room): only the aviation screens that make sense there, and of the Work Schedule only the Gates page, of everybody's gates
import settings from '../settings.mjs';
import { parseQueryString } from '../share.mjs';
import { ignoresStored } from './url-settings.mjs';

// the weather screens (when their setting is on) allowed in work mode too: not the Hourly Forecast list, the Regional Forecast, the Radar and the Air & Pollen
const WEATHER_SCREENS = ['hazards', 'current-weather', 'hourly-graph', 'travel', 'extended-forecast', 'almanac'];
// the screens that exist only in work mode (Birthday: on the day somebody of the roster has a birthday; Merry Christmas: 24 and 25 December)
const WORK_ONLY_SCREENS = ['birthday', 'merry-christmas', 'new-year'];
const WORK_SCREENS = ['birthday', 'merry-christmas', 'new-year', 'work-schedule', 'team-today', 'departures', 'cancellations', 'disruptions', 'overhead', 'metar', 'flyover', 'metro', 'news', ...WEATHER_SCREENS];
// the ones that are on by default in work mode (the other allowed ones are there, switched off)
const WORK_DEFAULT_ON = ['birthday', 'merry-christmas', 'new-year', 'current-weather', 'work-schedule', 'team-today', 'departures', 'cancellations', 'disruptions', 'overhead', 'metar', 'flyover', 'metro'];

const workMode = () => !!settings.workMode?.value;

// work mode as the settings will have it, for the screens that are made before the settings are: the address, then what the browser kept
const workModeAtLoad = () => {
	const params = parseQueryString();
	if (params['settings-workMode-checkbox'] !== undefined) return params['settings-workMode-checkbox'] === 'true';
	try { return JSON.parse(localStorage.getItem('Settings') ?? '{}').workMode === true && !ignoresStored(params); } catch { return false; }
};

export {
	WORK_SCREENS, WORK_ONLY_SCREENS, WORK_DEFAULT_ON, workMode, workModeAtLoad,
};
