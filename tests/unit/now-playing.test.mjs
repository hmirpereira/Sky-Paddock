// the track playing on the Pi in the bottom line
import test from 'node:test';
import assert from 'node:assert/strict';
import { musicLine } from '../../server/scripts/modules/utils/now-playing.mjs';

test('a track is a line with the Now Playing: label, without accents', () => {
	assert.deepEqual(musicLine('Bing Crosby - White Christmas'), [{
		news: true, fixedLabel: true, source: 'Now Playing:', text: 'Bing Crosby - White Christmas',
	}]);
	assert.equal(musicLine('Música Ação')[0].text, 'Musica Acao');
});

test('nothing playing is no line', () => {
	assert.deepEqual(musicLine(''), []);
	assert.deepEqual(musicLine('   '), []);
	assert.deepEqual(musicLine(undefined), []);
});
