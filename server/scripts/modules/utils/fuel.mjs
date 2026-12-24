// The texts of the Gasoleo screen. The Star4000 fonts have no accented letters, so everything goes without accents.
import { DateTime } from 'luxon';

const plain = (text) => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '');
const day = (iso) => (iso ? DateTime.fromISO(iso).toFormat('dd/MM') : '');
const euros = (value) => (typeof value === 'number' ? value.toFixed(3) : '-');

const weekOf = (iso) => `Semana de ${plain(DateTime.fromISO(iso, { locale: 'pt-PT' }).toFormat("d 'de' MMMM")).replace(/de (\w)/, (m, c) => `de ${c.toUpperCase()}`)}`;

// forecast: {direction: 'up'|'down'|'same'|null, cents, source, date} or null
const headline = (forecast) => {
	const word = { up: 'SOBE', down: 'DESCE', same: 'MANTEM' }[forecast?.direction];
	if (!word) return { text: 'Sem previsao', direction: 'none', source: 'Costuma sair no fim da semana' };
	const cents = typeof forecast.cents === 'number' && forecast.direction !== 'same' ? ` ${String(forecast.cents).replace('.', ',')} cent.` : '';
	const source = plain(forecast.source).slice(0, 22);
	return { text: `${word}${cents}`, direction: forecast.direction, source: `Previsao de ${day(forecast.date)}${source ? ` - ${source}` : ''}` };
};

// the table: a head row, then name, simple, difference to the one above, special and the date of the price. The cheapest simple
// diesel first
const rows = (stations) => {
	const sorted = [...stations].sort((a, b) => a.simple - b.simple).slice(0, 4);
	return [
		['', 'Simples', 'Dif.', 'Especial', 'Em'],
		...sorted.map((s, i) => [plain(s.name).slice(0, 18), euros(s.simple), i ? `+${(s.simple - sorted[i - 1].simple).toFixed(3)}` : '-', euros(s.special), day(s.date)]),
	];
};

export { headline, weekOf, rows };
