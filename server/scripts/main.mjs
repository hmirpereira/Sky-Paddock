// Sky Paddock: the single entry for Vite (dev server and build). Each screen registers itself on import
// (the rotation order is DISPLAY_ORDER in modules/navigation.mjs); index.mjs (last) starts the page.
import './vendor-globals.mjs';
import './modules/utils/net-status.mjs';
import './modules/currentweatherscroll.mjs';
import './modules/hazards.mjs';
import './modules/currentweather.mjs';
import './modules/almanac.mjs';
import './modules/icons.mjs';
import './modules/extendedforecast.mjs';
import './modules/hourly.mjs';
import './modules/hourly-graph.mjs';
import './modules/radar.mjs';
import './modules/regionalforecast.mjs';
import './modules/travelforecast.mjs';
import './modules/pollen.mjs';
import './modules/metar.mjs';
import './modules/departures.mjs';
import './modules/cancellations.mjs';
import './modules/disruptions.mjs';
import './modules/metro.mjs';
import './modules/birthday.mjs';
import './modules/team-today.mjs';
import './modules/merry-christmas.mjs';
import './modules/new-year.mjs';
import './modules/flyover.mjs';
import './modules/fuel.mjs';
import './modules/overhead.mjs';
import './modules/workschedule.mjs';
import './modules/news.mjs';
import './modules/plex.mjs';
import './modules/plexnow.mjs';
import './modules/sources-status.mjs';
import './modules/f1lastrace.mjs';
import './modules/f1grid.mjs';
import './modules/f1telemetry.mjs';
import './modules/f1standings.mjs';
import './modules/f1nextrace.mjs';
import './modules/f1jet.mjs';
import './modules/f1photo.mjs';
import './modules/progress.mjs';
import './modules/tabs.mjs';
import './index.mjs';

// pictures and fonts are kept on the device (server/sw.js); only on the built site, not while developing
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
	navigator.serviceWorker.register(`sw.js?v=${document.querySelector('#version').textContent.trim()}`);
}
