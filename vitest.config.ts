import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
	resolve: {
		alias: {
			'@core': path.resolve(__dirname, 'src/core'),
			'@adapters': path.resolve(__dirname, 'src/adapters'),
			'@ui': path.resolve(__dirname, 'src/ui'),
			'@obsidian': path.resolve(__dirname, 'src/obsidian'),
		},
	},
	test: {
		environment: 'node',
		include: ['tests/**/*.test.ts'],
	},
});
