// Sky Paddock: Vite builds the site into docs/ (published by .github/workflows/pages.yml)
// and serves it while developing (npm run dev).
// The page itself is views/index.ejs (with its partials), rendered here with EJS.
import { execSync } from 'node:child_process';
import { cpSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import ejs from 'ejs';
import { minify } from 'html-minifier-terser';
import { buildPolicy } from './csp.mjs';

const { version, workVersion } = JSON.parse(readFileSync('package.json', 'utf8'));
// date of the commit being built, in Lisbon time, for the version mark (settings: Show Version Mark);
// GitHub Actions builds the pushed commit, so on the site it is the date of that commit
const commitDate = (() => {
	let date = new Date();
	try {
		date = new Date(execSync('git log -1 --format=%cI', { encoding: 'utf8' }).trim());
	} catch {
		// no git here: the build date instead
	}
	const part = (options) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', ...options }).format(date);
	return `${part({ day: '2-digit', month: 'short', year: 'numeric' })} ${part({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`;
})();
const server = resolve('server');
const out = resolve('docs');

// server/index.html only includes views/index.ejs: render it before Vite reads the scripts and styles
const renderEjs = () => ({
	name: 'sky-paddock-ejs',
	transformIndexHtml: {
		order: 'pre',
		handler: (html) => ejs.render(html, { version, workVersion, commitDate }, { filename: resolve(server, 'index.html') }),
	},
});

// as gulp-htmlmin did until 1.5.x: no spaces and line breaks between the tags, which the many
// white-space: pre boxes would otherwise show
const collapseHtml = () => ({
	name: 'sky-paddock-collapse',
	transformIndexHtml: {
		order: 'post',
		handler: (html) => minify(html, { collapseWhitespace: true }),
	},
});

// the Content-Security-Policy of the site (csp.mjs): a <meta> tag, because GitHub Pages sends no headers; only when building,
// the dev server needs inline scripts and a websocket of its own
const contentSecurityPolicy = () => ({
	name: 'sky-paddock-csp',
	apply: 'build',
	transformIndexHtml: {
		order: 'post',
		handler: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: buildPolicy() }, injectTo: 'head-prepend' }],
	},
});

// the screens load images by name at run time (flags, logos, icons), so they are copied as they are
// (fonts are only used by the styles, so Vite already puts them in assets/)
const copyStatic = () => ({
	name: 'sky-paddock-static',
	apply: 'build',
	closeBundle() {
		['images', 'robots.txt', 'manifest.json', 'sw.js', 'flyovers.json'].forEach((item) => {
			cpSync(resolve(server, item), resolve(out, item), { recursive: true });
		});
	},
});

export default defineConfig({
	root: server,
	// relative links, because the site lives in /Sky-Paddock/ on GitHub Pages
	base: './',
	// images and fonts are served from server/ while developing; copyStatic copies the images when building
	publicDir: false,
	plugins: [renderEjs(), collapseHtml(), contentSecurityPolicy(), copyStatic()],
	build: {
		outDir: out,
		emptyOutDir: true,
		// the Raspberry Pi runs a recent Chromium
		target: 'es2022',
	},
	// the styles still use Sass @import (one file per screen); fine until Dart Sass 3, so the warning is silenced
	css: { preprocessorOptions: { scss: { silenceDeprecations: ['import', 'global-builtin'] } } },
	server: { port: 8080 },
	preview: { port: 8080 },
});
