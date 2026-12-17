// the bottom bar of a screen (views/partials/footer.ejs): the sources of the data on the left, the page counter on the right
import { sourceLogo } from './news.mjs';
import ConversionHelpers from './conversionHelpers.mjs';

// sources: names (shown by their logo when there is one, see utils/news.mjs) or elements; page is the index of the page shown;
// updated: the time the data on the screen was updated (a DateTime, or nothing), shown before the page counter
const fillFooter = (elem, sources, page = 0, pages = 1, updated = null) => {
	const footer = elem.querySelector('.source-footer');
	footer.querySelector('.sources').replaceChildren(...sources.map((source) => (typeof source === 'string' ? sourceLogo(source) : source)));
	const parts = [];
	if (updated) parts.push(`Updated ${ConversionHelpers.formatTime(updated)}`);
	if (pages > 1) parts.push(`${page + 1}/${pages}`);
	footer.querySelector('.page').textContent = parts.join('   ');
};

export default fillFooter;
