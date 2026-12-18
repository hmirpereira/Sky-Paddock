// The falling snow of the Christmas effects: three layers of depth (far, middle, near). The layout is fixed (a small seeded
// generator), so every start looks the same. Each flake is one element; its fall is a CSS animation of transform and opacity.
// The sideways sway runs on the flake's ::after, so no flake needs a second element.
const random = (seed) => {
	let state = seed;
	// a linear congruential generator: the product stays below 2^53, so the arithmetic is exact
	return () => {
		state = (state * 1664525 + 1013904223) % 4294967296;
		return state / 4294967296;
	};
};

// count, size (px), fall time (s), highest opacity, sway (px), gust (px, how much the wind pushes the layer), the shape and the seed
const LAYERS = [
	{
		name: 'far', count: 28, size: [2, 3.2], fall: [24, 34], opacity: [0.35, 0.5], sway: [6, 14], gust: 22, seed: 11,
	},
	{
		name: 'middle', count: 22, size: [3.8, 5.6], fall: [15, 22], opacity: [0.45, 0.55], sway: [10, 22], gust: 46, seed: 23,
	},
	{
		name: 'near', count: 16, size: [18, 36], pixel: true, fall: [8.5, 12.5], opacity: [0.4, 0.55], sway: [16, 34], gust: 88, seed: 37,
	},
];
// the most elements the snow may add to the page (the flakes, the three layers and the holder), and the most animations that run at once
// (every flake falls and sways, every layer has the gust): about 140 is what the Pi 5 is expected to hold
const MAX_ELEMENTS = 140;
const MAX_ANIMATIONS = 140;
// no flake is more opaque than this: the text of the header, the boxes and the bottom line stays readable under them
const MAX_OPACITY = 0.55;

// the pixel art snowflakes (images/christmas/flocos-pixel.png): a sheet of 6 x 3 cells of 9 x 9 px; the cell with the single dot is left out.
// A near flake is drawn at a whole multiple of 9 px (2 x, 3 x or 4 x), so the pixels stay sharp
const SHEET_COLUMNS = 6;
const SHEET_CELLS = 18;
const EMPTY_CELL = 12;
const CELL = 9;
// three more flakes (images/christmas/flocos-cristal.png, the top row of "killer snowflake": 3 cells of 32 x 32 px), drawn as they are
const CRYSTALS = 3;
const CRYSTAL_SIZE = 32;

const between = (rnd, [low, high]) => low + rnd() * (high - low);

const snowLayout = () => LAYERS.map((layer) => {
	const rnd = random(layer.seed);
	const flakes = Array.from({ length: layer.count }, () => {
		const fall = between(rnd, layer.fall);
		const flake = {
			left: -8 + rnd() * 112,
			size: between(rnd, layer.size),
			fall,
			delay: -rnd() * fall,
			opacity: between(rnd, layer.opacity),
			sway: between(rnd, layer.sway),
			swayTime: 3.5 + rnd() * 4.5,
			swayDelay: -rnd() * 8,
			cell: Math.floor(rnd() * (SHEET_CELLS - 1 + CRYSTALS)),
		};
		if (layer.pixel && flake.cell >= SHEET_CELLS - 1) {
			flake.crystal = true;
			flake.size = CRYSTAL_SIZE;
			flake.column = flake.cell - (SHEET_CELLS - 1);
			flake.row = 0;
		} else if (layer.pixel) {
			flake.size = Math.round(flake.size / CELL) * CELL;
			// the cells are numbered row by row; the empty one is skipped
			const cell = flake.cell >= EMPTY_CELL ? flake.cell + 1 : flake.cell;
			flake.column = cell % SHEET_COLUMNS;
			flake.row = Math.floor(cell / SHEET_COLUMNS);
		}
		return flake;
	});
	return { name: layer.name, gust: layer.gust, flakes };
});

export {
	snowLayout, MAX_ELEMENTS, MAX_ANIMATIONS, MAX_OPACITY, CELL, CRYSTAL_SIZE,
};
