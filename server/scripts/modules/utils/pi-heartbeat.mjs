// heartbeat for the kiosk watchdog on the Raspberry Pi: each time the rotation moves to another
// screen, tell the skypaddock-hub service (at most once a minute). If the page goes blank,
// freezes or never loads, the beats stop and skypaddock-kiosk restarts the browser.
// Only in kiosk mode, so a browser elsewhere never knocks on its own 127.0.0.1.
// eslint-disable-next-line import/no-cycle
import settings from '../settings.mjs';

const BEAT_URL = 'http://127.0.0.1:8095/beat';
const MIN_GAP_MS = 60 * 1000;

let last = 0;

const piHeartbeat = (screen) => {
	if (!settings.kiosk?.value) return;
	if (Date.now() - last < MIN_GAP_MS) return;
	last = Date.now();
	fetch(`${BEAT_URL}?screen=${encodeURIComponent(screen ?? '')}`, { signal: AbortSignal.timeout(3000), cache: 'no-store' }).catch(() => {});
};

// timings for the Pi (kiosk only): how long each screen stayed, how long a reload of the data took, which requests were slow. The hub
// keeps them in `pagina-tempos.log` to find why a screen sometimes takes long to change. Only a short name and a number are sent: never
// the address of a request with its query, so no place or key leaves the page.
const TIMING_URL = 'http://127.0.0.1:8095/timing';
const piTiming = (what, ms) => {
	if (!settings.kiosk?.value) return;
	fetch(`${TIMING_URL}?what=${encodeURIComponent(what)}&ms=${Math.round(ms)}`, { signal: AbortSignal.timeout(3000), cache: 'no-store' }).catch(() => {});
};

// a slow request, told by utils/fetch.mjs without importing this file
if (typeof window !== 'undefined') window.addEventListener('sp-slow-fetch', (e) => piTiming(`slow:${e.detail.what}`, e.detail.ms));

export default piHeartbeat;
export { piTiming };
