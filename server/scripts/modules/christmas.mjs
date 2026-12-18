// Christmas effects over every screen: a string of lights along the top of the page and a pile of snow along the bottom (the owner's pictures).
// Normal mode only: flakes fall behind the pile of snow (hidden in work mode by _christmas.scss).
// The setting Christmas Effects is Off, On or Automatic (1 to 25 December).
import isChristmas from './utils/christmas.mjs';
import { OFF } from './utils/dark-mode.mjs';
import autoTimer from './utils/auto-timer.mjs';

let mode = OFF;
let timer = null;
let built = false;

// falling snow: FLAKES small dots, each one a CSS animation on transform only (the compositor does the work, no script per frame).
// The layout is fixed (a small seeded generator), so every start looks the same.
const FLAKES = 48;
const flakes = () => {
	let state = 7;
	const rnd = () => { state = (state * 1664525 + 1013904223) % 4294967296; return state / 4294967296; };
	const holder = document.createElement('div');
	holder.className = 'flakes';
	for (let i = 0; i < FLAKES; i += 1) {
		const flake = document.createElement('i');
		const size = 2 + rnd() * 3;
		const round = 9 + rnd() * 9;
		flake.style.cssText = `left:${(rnd() * 100).toFixed(1)}%;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;opacity:${(0.55 + rnd() * 0.4).toFixed(2)};`
			+ `--dx:${Math.round(rnd() * 60 - 30)}px;animation-duration:${round.toFixed(1)}s;animation-delay:${(-rnd() * round).toFixed(1)}s`;
		holder.append(flake);
	}
	return holder;
};

const build = () => {
	const overlay = document.querySelector('#christmas');
	if (!overlay || built) return;
	built = true;
	overlay.append(flakes());
	[['lights', 'luzes'], ['snow', 'neve']].forEach(([className, name]) => {
		const picture = document.createElement('img');
		picture.className = className;
		picture.src = `images/christmas/${name}.png`;
		picture.alt = '';
		overlay.append(picture);
	});
};

const apply = () => {
	const on = isChristmas(mode, new Date());
	if (on) build();
	document.querySelector('#divTwc')?.classList.toggle('christmas', on);
};

// the setting changed (1 Off, 2 On, 3 Automatic); the automatic one looks at the date once a minute
const setChristmas = (value) => {
	mode = Number(value) || OFF;
	timer = autoTimer(timer, mode, apply);
	apply();
};

export default setChristmas;
