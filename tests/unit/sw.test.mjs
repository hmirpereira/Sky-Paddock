import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// runs server/sw.js with a network that fails `failures` times, and asks it for a font
const ask = async (failures) => {
	const handlers = {};
	let calls = 0;
	vm.runInNewContext(readFileSync(new URL('../../server/sw.js', import.meta.url), 'utf8'), {
		URL,
		setTimeout: (done) => done(),
		self: { location: { href: 'https://x/sw.js?v=1', origin: 'https://x' }, addEventListener: (name, fn) => { handlers[name] = fn; } },
		caches: { open: async () => ({ match: async () => undefined, put: async () => {} }) },
		fetch: async () => {
			calls += 1;
			if (calls <= failures) throw new Error('offline');
			return { status: 200, clone: () => ({}) };
		},
	});
	let answer;
	handlers.fetch({ request: { method: 'GET', url: 'https://x/a.woff' }, respondWith: (p) => { answer = p; }, waitUntil: () => {} });
	await answer;
	return calls;
};

test('a font that fails to arrive is asked for again', async () => assert.equal(await ask(2), 3));

test('it gives up after four tries', async () => assert.rejects(ask(9), /offline/));
