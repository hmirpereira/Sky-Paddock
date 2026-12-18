// the bottom bar of a screen (views/partials/footer.ejs): the sources of the data on the left, the page counter on the right
import { sourceLogo } from './news.mjs';
import ConversionHelpers from './conversionHelpers.mjs';

// sources: names (shown by their logo when there is one, see utils/news.mjs) or elements; page is the index of the page shown;
// updated: the time the data on the screen was updated (a DateTime, or nothing), shown in the centre with the sources (not on the right);
// the page counter (1/3) stays on the right
const fillFooter = (elem, sources, page = 0, pages = 1, updated = null) => {
	const footer = elem.querySelector('.source-footer');
	const items = sources.map((source) => (typeof source === 'string' ? sourceLogo(source) : source));
	if (updated) items.push(`Updated ${ConversionHelpers.formatTime(updated)}`);
	footer.querySelector('.sources').replaceChildren(...items);
	footer.querySelector('.page').textContent = pages > 1 ? `${page + 1}/${pages}` : '';
};

export default fillFooter;
