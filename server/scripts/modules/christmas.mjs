// Christmas effects over every screen: a string of lights along the top of the page and a pile of snow along the bottom (the owner's pictures).
// Normal mode only: flakes fall behind the pile of snow (hidden in work mode by _christmas.scss).
// The setting Christmas Effects is Off, On or Automatic (1 to 25 December).
import isChristmas from './utils/christmas.mjs';
import { snowLayout } from './utils/snow.mjs';
import { OFF } from './utils/dark-mode.mjs';
import autoTimer from './utils/auto-timer.mjs';

let mode = OFF;
let timer = null;
let built = false;

// falling snow (utils/snow.mjs): three layers of depth, every flake one element with a CSS animation of transform and opacity
const flakes = () => {
	const holder = document.createElement('div');
	holder.className = 'flakes';
	snowLayout().forEach((layer, index) => {
		const part = document.createElement('div');
		part.className = `layer ${layer.name}`;
		// the wind blows on every layer together; the near layer is a little ahead of the far one (parallax)
		part.style.cssText = `--gust:${layer.gust}px;animation-delay:${(-30 + (2 - index) * 0.5).toFixed(1)}s`;
		layer.flakes.forEach((f) => {
			const flake = document.createElement('i');
			if (f.crystal) flake.className = 'crystal';
			const pixel = f.column === undefined ? '' : `;--w:${f.size}px;--cx:${f.column};--cy:${f.row}`;
			flake.style.cssText = `left:${f.left.toFixed(1)}%;width:${f.size.toFixed(1)}px;height:${f.size.toFixed(1)}px;--o:${f.opacity.toFixed(2)};`
				+ `--sway:${f.sway.toFixed(0)}px;animation-duration:${f.fall.toFixed(1)}s;animation-delay:${f.delay.toFixed(1)}s;`
				+ `--swt:${f.swayTime.toFixed(1)}s;--swd:${f.swayDelay.toFixed(1)}s${pixel}`;
			part.append(flake);
		});
		holder.append(part);
	});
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
