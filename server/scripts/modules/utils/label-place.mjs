// Overhead Ground: where the box of each aircraft goes so that none covers another: always a little off its aircraft and joined to it by a
// line, and clear of what the map shows when there is a place for that (no DOM here: tests/unit/label-place.test.mjs).
// Boxes are [x, y, width, height]
const DISTANCES = [14, 24, 32, 46, 64, 92, 126, 168, 220, 300];
// right and left first, then the diagonals, then above and below
const ANGLES = [0, 180, -35, 215, 35, 145, -65, -115, 65, 115, -90, 90].map((a) => (a * Math.PI) / 180);

const overlaps = ([ax, ay, aw, ah], [bx, by, bw, bh]) => ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;
const holds = ([x, y, w, h], px, py) => px > x && px < x + w && py > y && py < y + h;
// the points of a line, every 3 px
const samples = ([x1, y1, x2, y2]) => {
	const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 3));
	return Array.from({ length: n + 1 }, (_, i) => [x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]);
};
// the line from the edge of the aircraft (radius r) to the nearest point of the box; null when the box touches it
const leader = ({ x, y, r }, box) => {
	const x2 = Math.max(box[0], Math.min(x, box[0] + box[2]));
	const y2 = Math.max(box[1], Math.min(y, box[1] + box[3]));
	const d = Math.hypot(x2 - x, y2 - y);
	return d > r + 5 ? [x + ((x2 - x) * r) / d, y + ((y2 - y) * r) / d, x2, y2] : null;
};

// placer({ left, right, top, bottom }, boxes already there, map boxes better left uncovered): place({ x, y, r }, w, h) gives { box, line } or
// null (no room at all)
const placer = (bounds, taken, map = []) => {
	const lines = [];
	const free = (box) => box[0] >= bounds.left && box[0] + box[2] <= bounds.right && box[1] >= bounds.top && box[1] + box[3] <= bounds.bottom
		&& !taken.some((other) => overlaps(box, other))
		&& !lines.some((line) => samples(line).some(([px, py]) => holds(box, px, py)));
	// a line that does not run across another box (those its own aircraft sits in do not count)
	const clean = (anchor, line) => !line || !samples(line).some(([px, py]) => taken.some((box) => !holds(box, anchor.x, anchor.y) && holds(box, px, py)));

	return (anchor, w, h) => {
		const near = DISTANCES.flatMap((d) => ANGLES.map((a) => [
			anchor.x + Math.cos(a) * (anchor.r + d + w / 2) - w / 2,
			anchor.y + Math.sin(a) * (anchor.r + d + h / 2) - h / 2,
			w, h,
		]));
		// always with a line (a box on a diagonal can end up touching its aircraft: not that one)
		const lined = (b) => free(b) && leader(anchor, b);
		const tidy = (b) => lined(b) && clean(anchor, leader(anchor, b));
		// anywhere at all, the closest first (only built when no place beside the aircraft will do)
		const away = (b) => Math.hypot(b[0] + w / 2 - anchor.x, b[1] + h / 2 - anchor.y);
		const anywhere = () => {
			const all = [];
			for (let x = bounds.left; x + w <= bounds.right; x += 6) for (let y = bounds.top; y + h <= bounds.bottom; y += 6) all.push([x, y, w, h]);
			return all.sort((a, b) => away(a) - away(b));
		};
		// a longer line is better than one that runs across another box
		let box = near.find((b) => tidy(b) && !map.some((other) => overlaps(b, other))) ?? near.find(tidy);
		if (!box) {
			const all = anywhere();
			box = all.find(tidy) ?? near.find(lined) ?? all.find(lined) ?? near.find(free) ?? all.find(free);
		}
		if (!box) return null;
		const line = leader(anchor, box);
		taken.push([box[0] - 3, box[1] - 3, w + 6, h + 6]); // the next box keeps a little air
		if (line) lines.push(line);
		return { box, line };
	};
};

export { overlaps, placer };
