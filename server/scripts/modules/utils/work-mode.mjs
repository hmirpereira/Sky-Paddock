// work mode (for a break room): only the aviation screens that make sense there, and of the Work Schedule only the Gates page, of everybody's gates
import settings from '../settings.mjs';

// the weather screens (when their setting is on) are allowed in work mode too, except the Hourly Forecast list (the graph stays)
const WEATHER_SCREENS = ['hazards', 'current-weather', 'hourly-graph', 'travel', 'regional-forecast', 'extended-forecast', 'almanac', 'radar', 'pollen'];
// the screens that exist only in work mode (Birthday: on the day somebody of the roster has a birthday)
const WORK_ONLY_SCREENS = ['birthday'];
const WORK_SCREENS = ['birthday', 'work-schedule', 'departures', 'cancellations', 'overhead', 'metar', 'news', ...WEATHER_SCREENS];

const workMode = () => !!settings.workMode?.value;

export { WORK_SCREENS, WORK_ONLY_SCREENS, workMode };
