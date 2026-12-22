// Christmas effects (the string of lights): Off, On, or Automatic from 1 to 25 December, the days of the [Christmas] songs
import { ON, AUTOMATIC } from './dark-mode.mjs';

const isChristmas = (mode, now) => {
	if (Number(mode) === ON) return true;
	return Number(mode) === AUTOMATIC && now.getMonth() === 11 && now.getDate() <= 25;
};

// the days of the Merry Christmas screen (work mode): 24 and 25 December. Takes a Luxon DateTime
export const isGreetingDay = ({ month, day }) => month === 12 && (day === 24 || day === 25);

export default isChristmas;
