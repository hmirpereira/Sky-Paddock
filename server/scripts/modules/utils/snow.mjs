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
		name: 'far', count: 58, size: [2, 3.2], fall: [24, 34], opacity: [0.35, 0.55], sway: [6, 14], gust: 22, seed: 11,
	},
	{
		name: 'middle', count: 44, size: [3.6, 5.4], fall: [15, 22], opacity: [0.5, 0.75], sway: [10, 22], gust: 46, seed: 23,
	},
	{
		name: 'near', count: 24, size: [8, 13], fall: [8.5, 12.5], opacity: [0.4, 0.55], sway: [16, 34], gust: 88, seed: 37,
	},
];
// every flake plus the three layers and the holder: the most elements the snow may add to the page
const MAX_ELEMENTS = 140;
// the near flakes are never more opaque than this: the text of the header and the bottom line stays readable under them
const NEAR_MAX_OPACITY = 0.55;

const between = (rnd, [low, high]) => low + rnd() * (high - low);

const snowLayout = () => LAYERS.map((layer) => {
	const rnd = random(layer.seed);
	const flakes = Array.from({ length: layer.count }, () => {
		const fall = between(rnd, layer.fall);
		return {
			left: -8 + rnd() * 112,
			size: between(rnd, layer.size),
			fall,
			delay: -rnd() * fall,
			opacity: between(rnd, layer.opacity),
			sway: between(rnd, layer.sway),
			swayTime: 3.5 + rnd() * 4.5,
			swayDelay: -rnd() * 8,
			spin: rnd() < 0.5 ? -1 : 1,
		};
	});
	return { name: layer.name, gust: layer.gust, flakes };
});

export { snowLayout, MAX_ELEMENTS, NEAR_MAX_OPACITY };
