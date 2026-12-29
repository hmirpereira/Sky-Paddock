// what an aircraft is doing on the runway axis of the airport: "Final 17", "Departing 35" or '' (no DOM here: tests/unit/runway-phase.test.mjs)
const rad = (d) => (d * Math.PI) / 180;
const off = (a, b) => Math.abs(((a - b + 540) % 360) - 180); // degrees between two headings

// runway: a line of [lat, lon]; aircraft: alt in feet, track in degrees, vrate in feet per minute
const runwayPhase = (runway, ac) => {
	if (!runway?.length || ac.ground || ac.alt > 6000 || !Number.isFinite(ac.track)) return '';
	const [a, b] = [runway[0], runway[runway.length - 1]].sort((p, q) => p[0] - q[0]); // south end first
	const east = (lat, lon) => [(lon - a[1]) * 111.32 * Math.cos(rad(a[0])), (lat - a[0]) * 111.32];
	const [rx, ry] = east(...b);
	const length = Math.hypot(rx, ry);
	const axis = ((Math.atan2(rx, ry) * 180) / Math.PI + 360) % 360; // heading from the south end to the north end
	const [x, y] = east(ac.lat, ac.lon);
	const along = (x * rx + y * ry) / length;
	const across = Math.abs(x * ry - y * rx) / length;
	if (across > 1.5 || along < -25 || along > length + 25) return '';
	const name = (heading) => String(Math.round(heading / 10) % 36 || 36).padStart(2, '0'); // true heading: right for Porto
	const north = off(ac.track, axis) < 20;
	if (!north && off(ac.track, axis + 180) >= 20) return '';
	const runwayName = name(north ? axis : axis + 180);
	// past the runway in the direction of flight it is leaving, before it arriving
	const ahead = north ? along > length : along < 0;
	const behind = north ? along < 0 : along > length;
	if (ahead && ac.vrate > 300) return `Departing ${runwayName}`;
	if (behind && ac.vrate < 300) return `Final ${runwayName}`;
	return '';
};

export default runwayPhase;
