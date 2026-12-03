import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import builtinModules from 'node:module';

const OBSIDIAN_EXTERNALS = [
	'obsidian',
	'electron',
	'@codemirror/autocomplete',
	'@codemirror/collab',
	'@codemirror/commands',
	'@codemirror/language',
	'@codemirror/lint',
	'@codemirror/search',
	'@codemirror/state',
	'@codemirror/view',
	'@lezer/common',
	'@lezer/highlight',
	'@lezer/lr',
	...builtinModules.builtinModules,
	...builtinModules.builtinModules.map((mod) => `node:${mod}`),
];

function devHtmlFallbackPlugin(): Plugin {
	return {
		name: 'gridline-dev-html-fallback',
		configureServer(server) {
			server.middlewares.use((req, _res, next) => {
				if (req.url === '/' || req.url === '/index.html') {
					req.url = '/dev.html';
				}
				next();
			});
		},
	};
}

export default defineConfig(({ mode }) => {
	const isPlugin = mode === 'plugin';

	return {
		plugins: [react(), tailwindcss(), ...(!isPlugin ? [devHtmlFallbackPlugin()] : [])],
		resolve: {
			alias: {
				'@core': path.resolve(__dirname, 'src/core'),
				'@adapters': path.resolve(__dirname, 'src/adapters'),
				'@ui': path.resolve(__dirname, 'src/ui'),
				'@obsidian': path.resolve(__dirname, 'src/obsidian'),
			},
		},
		define: isPlugin
			? {
					'process.env.NODE_ENV': JSON.stringify('production'),
				}
			: undefined,
		build: isPlugin
			? {
					outDir: '.',
					emptyOutDir: false,
					sourcemap: false,
					minify: true,
					cssCodeSplit: false,
					lib: {
						entry: path.resolve(__dirname, 'src/obsidian/main.ts'),
						formats: ['cjs'],
						fileName: () => 'main.js',
					},
					rollupOptions: {
						external: OBSIDIAN_EXTERNALS,
						output: {
							entryFileNames: 'main.js',
							assetFileNames: (assetInfo) => {
								if (assetInfo.names?.some((n) => n.endsWith('.css'))) {
									return 'styles.css';
								}
								return 'assets/[name][extname]';
							},
						},
					},
				}
			: {
					outDir: 'dist',
					emptyOutDir: true,
					rollupOptions: {
						input: path.resolve(__dirname, 'dev.html'),
					},
				},
	};
});
