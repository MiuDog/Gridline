import { describe, expect, it } from 'vitest';
import { sanitizeColumnMarkdown } from '@ui/views/columns/ColumnsView';

describe('sanitizeColumnMarkdown', () => {
	it('preserves native Obsidian Markdown, callouts, wikilinks, and non-gridline code blocks', () => {
		const md = [
			'# Heading',
			'',
			'- [ ] Task with [[Note Link]]',
			'',
			'```ts',
			'const x = 1;',
			'```',
			'',
			'> [!note] Callout',
			'> Content',
		].join('\n');

		const res = sanitizeColumnMarkdown(md);
		expect(res.blockedGridline).toBe(false);
		expect(res.markdown).toBe(md);
	});

	it('blocks nested ```gridline and ~~~gridline code blocks', () => {
		const md = [
			'Before',
			'```gridline',
			'id: table-abc123',
			'```',
			'After',
			'~~~gridline',
			'id: calendar-xyz',
			'~~~',
		].join('\n');

		const res = sanitizeColumnMarkdown(md);
		expect(res.blockedGridline).toBe(true);
		expect(res.markdown).not.toContain('id: table-abc123');
		expect(res.markdown).not.toContain('id: calendar-xyz');
		expect(res.markdown).toContain('Before');
		expect(res.markdown).toContain('After');
		expect(res.markdown).toContain('Gridline widgets cannot be nested');
	});
});
