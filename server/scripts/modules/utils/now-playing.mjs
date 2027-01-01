// The track playing on the Pi, for the bottom line (currentweatherscroll.mjs): "Now Playing: Artist - Name", or only the name when the file has
// no artist (the Pi decides, registo.lua). Read from the skypaddock-hub service (/musica.json); anywhere else there is no line.
import { plainText } from './text.mjs';

const MUSIC_URL = 'http://127.0.0.1:8095/musica.json';
const CHECK_EVERY_MS = 15000;

let line = [];
let lastCheck = 0;

// one line of the round for a track name, or none when nothing plays (like a headline, but the label stays and only the name crawls)
const musicLine = (track) => {
	const text = plainText(track).trim();
	return text ? [{
		news: true, fixedLabel: true, source: 'Now Playing:', text,
	}] : [];
};

const check = async () => {
	lastCheck = Date.now();
	try {
		const response = await fetch(MUSIC_URL, { signal: AbortSignal.timeout(3000), cache: 'no-store' });
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		line = musicLine((await response.json())?.track);
	} catch {
		// not on the Pi, or the service is down
		line = [];
	}
};

// the track now; asks again in the background at most every 15 s
const nowPlaying = () => {
	if (Date.now() - lastCheck > CHECK_EVERY_MS) check();
	return line;
};

export { musicLine };
export default nowPlaying;
