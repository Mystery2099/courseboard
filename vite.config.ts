import tailwindcss from '@tailwindcss/vite';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { loadEnv, type Plugin } from 'vite';
import { buildContentSecurityPolicyDirectives } from './server/ContentSecurityPolicyDirectives.js';
import { attachSocketServer } from './server/SocketServerAttacher.js';

// Specs never reach the database in `.env`: an access a spec doesn't mock fails at a closed port.
// Integration specs use their own TEST_MONGODB_URI.
if (process.env.VITEST) {
	process.env.MONGODB_URI = 'mongodb://127.0.0.1:9/';
	process.env.MONGODB_DATABASE_NAME = 'specs_never_connect';
}

const socketServerDevPlugin: Plugin = {
	name: 'academic-platform-socket-server',
	configureServer(server) {
		if (server.httpServer) attachSocketServer(server.httpServer as import('node:http').Server);
	}
};

export default defineConfig(({ mode }) => ({
	plugins: [
		tailwindcss(),
		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			strategy: ['cookie', 'preferredLanguage', 'baseLocale']
		}),
		socketServerDevPlugin,
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			csp: {
				mode: 'auto',
				directives: buildContentSecurityPolicyDirectives(
					loadEnv(mode, process.cwd(), '').PUBLIC_CLERK_PUBLISHABLE_KEY
				)
			}
		})
	],
	test: {
		expect: { requireAssertions: true },
		passWithNoTests: true,
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}', 'scripts/**/*.spec.ts'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
}));
