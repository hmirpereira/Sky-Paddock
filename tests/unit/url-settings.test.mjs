// The address of the page: short names, presets, the list of screens, and that every setting is in the table and in the docs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
	SETTING_KINDS, expandParams, screenFromUrl, ignoresStored,
} from '../../server/scripts/modules/utils/url-settings.mjs';

test('a short name is the long one', () => {
	const params = expandParams([['windUnits', '3'], ['kiosk', 'true'], ['airportIcao', 'LPPT']]);
	assert.equal(params['settings-windUnits-select'], '3');
	assert.equal(params['settings-kiosk-checkbox'], 'true');
	assert.equal(params['settings-airportIcao-text'], 'LPPT');
});

test('the long names still work, and win over the short ones and the preset', () => {
	const params = expandParams([['mode', 'work'], ['wide', 'false'], ['settings-workMode-checkbox', 'false']]);
	assert.equal(params['settings-workMode-checkbox'], 'false');
	assert.equal(params['settings-wide-checkbox'], 'false');
	assert.equal(expandParams([['settings-windUnits-select', '2.00']])['settings-windUnits-select'], '2.00');
});

test('mode=work sets work mode and widescreen, mode=home sets work mode off', () => {
	const work = expandParams([['mode', 'work']]);
	assert.equal(work['settings-workMode-checkbox'], 'true');
	assert.equal(work['settings-wide-checkbox'], 'true');
	assert.equal(expandParams([['mode', 'home']])['settings-workMode-checkbox'], 'false');
	assert.equal(expandParams([['mode', 'nothing']])['settings-workMode-checkbox'], undefined);
});

test('screens=a,b turns those on and the others off; a screen\'s own value wins', () => {
	const params = expandParams([['screens', 'metar, departures'], ['departures-checkbox', 'false']]);
	assert.equal(screenFromUrl(params, 'metar'), true);
	assert.equal(screenFromUrl(params, 'departures'), false);
	assert.equal(screenFromUrl(params, 'radar'), false);
	assert.equal(screenFromUrl(expandParams([]), 'radar'), undefined);
	assert.equal(screenFromUrl(expandParams([['radar-checkbox', 'true']]), 'radar'), true);
});

test('on= and off= change single screens on top of the defaults', () => {
	const params = expandParams([['on', 'status,plex'], ['off', 'news']]);
	assert.equal(screenFromUrl(params, 'status'), true);
	assert.equal(screenFromUrl(params, 'plex'), true);
	assert.equal(screenFromUrl(params, 'news'), false);
	assert.equal(screenFromUrl(params, 'radar'), undefined);
});

test('the place in short form: place= and latLon=lat,lon (the long form still works)', () => {
	const short = expandParams([['place', 'Maia, Porto, Portugal'], ['latLon', '41.2382,-8.6481']]);
	assert.equal(short.latLonQuery, 'Maia, Porto, Portugal');
	assert.deepEqual(JSON.parse(short.latLon), { lat: 41.2382, lon: -8.6481 });
	const long = expandParams([['latLonQuery', 'Maia'], ['latLon', '{"lat":41.2382,"lon":-8.6481}']]);
	assert.equal(long.latLon, '{"lat":41.2382,"lon":-8.6481}');
	assert.equal(long.latLonQuery, 'Maia');
});

test('clean=true ignores what the browser remembered', () => {
	assert.equal(ignoresStored(expandParams([['clean', 'true']])), true);
	assert.equal(ignoresStored(expandParams([])), false);
});

test('every setting of settings.mjs is in the table and in docs-src/url-settings.md', () => {
	const source = fs.readFileSync('server/scripts/modules/settings.mjs', 'utf8');
	const names = [...source.matchAll(/settings\.(\w+) = new Setting\('(\w+)'/g)].map(([, , name]) => name);
	assert.ok(names.length >= 20);
	const docs = fs.readFileSync('docs-src/url-settings.md', 'utf8');
	names.forEach((name) => {
		assert.ok(SETTING_KINDS[name], `${name} is not in SETTING_KINDS (utils/url-settings.mjs)`);
		assert.ok(docs.includes(`\`${name}\``), `${name} is not in docs-src/url-settings.md`);
	});
	Object.keys(SETTING_KINDS).forEach((name) => assert.ok(docs.includes(`\`${name}\``), `${name} is not in docs-src/url-settings.md`));
});
