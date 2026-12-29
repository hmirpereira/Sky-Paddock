// the New Year screen: on 31 December it counts down to midnight, on 1 January it wishes the year that began; any other day,
// null. Takes a Luxon DateTime; gives { year, left } with the milliseconds left to midnight (0 on 1 January)
const newYear = (now) => {
	if (now.month === 12 && now.day === 31) return { year: now.year + 1, left: now.plus({ days: 1 }).startOf('day') - now };
	return now.month === 1 && now.day === 1 ? { year: now.year, left: 0 } : null;
};

// "09:05:07", a second that has started counting as a whole one
const countdown = (ms) => {
	const s = Math.ceil(ms / 1000);
	return [s / 3600, (s / 60) % 60, s % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
};

export { countdown };
export default newYear;
