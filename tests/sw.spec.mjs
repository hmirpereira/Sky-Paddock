// the service worker (server/sw.js): pictures and fonts come from the device after the first load, also with no connection
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

test.use({ serviceWorkers: 'allow' });

test('pictures and fonts are kept on the device and served without the site', async ({ page, context }) => {
	await page.goto('./');
	await page.evaluate(() => navigator.serviceWorker.ready);
	await page.evaluate(() => caches.open('sky-paddock-0.0.0'));
	await page.reload();
	await expect.poll(() => page.evaluate(async (name) => (await (await caches.open(name)).keys()).length, `sky-paddock-${version}`)).toBeGreaterThan(5);
	await context.setOffline(true);
	const result = await page.evaluate(async () => {
		const response = await fetch('images/BackGround1_1.png');
		return { status: response.status, bytes: (await response.blob()).size };
	});
	expect(result.status).toBe(200);
	expect(result.bytes).toBeGreaterThan(0);
	await context.setOffline(false);
});

test('a new version of the service worker drops the cache of the one before', async ({ page }) => {
	await page.goto('./');
	await page.evaluate(() => navigator.serviceWorker.ready);
	await page.evaluate(async () => {
		await caches.open('sky-paddock-0.0.0');
		await navigator.serviceWorker.register('sw.js?v=next');
	});
	await expect.poll(() => page.evaluate(() => caches.keys())).not.toContain('sky-paddock-0.0.0');
});
