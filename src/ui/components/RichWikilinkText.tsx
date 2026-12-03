import React from 'react';
import type { NotePreviewBridge } from '@core/index';

interface TextSegment {
	kind: 'text' | 'wikilink';
	text: string;
	target?: string;
}

export function parseWikilinkSegments(input: string): TextSegment[] {
	const segments: TextSegment[] = [];
	const re = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
	let lastIdx = 0;
	let match: RegExpExecArray | null;

	while ((match = re.exec(input)) !== null) {
		if (match.index > lastIdx) {
			segments.push({ kind: 'text', text: input.slice(lastIdx, match.index) });
		}
		const target = match[1].trim();
		const alias = (match[2] ?? target).trim();
		segments.push({ kind: 'wikilink', text: alias, target });
		lastIdx = re.lastIndex;
	}

	if (lastIdx < input.length) {
		segments.push({ kind: 'text', text: input.slice(lastIdx) });
	}
	return segments;
}

/**
 * Renders plain text while turning native Obsidian [[Note]] / [[Note|Alias]]
 * references into clickable internal links.
 */
export const RichWikilinkText: React.FC<{
	text: string;
	previewBridge?: NotePreviewBridge;
	className?: string;
}> = ({ text, previewBridge, className = '' }) => {
	const segments = parseWikilinkSegments(text);
	return (
		<span className={className}>
			{segments.map((seg, idx) =>
				seg.kind === 'wikilink' && seg.target ? (
					<a
						key={idx}
						href={`obsidian://open?file=${encodeURIComponent(seg.target)}`}
						data-href={seg.target}
						className="internal-link gl-wikilink"
						onClick={(e) => {
							e.preventDefault();
							e.stopPropagation();
							previewBridge?.openInHost(seg.target!, e.metaKey || e.ctrlKey);
						}}
					>
						{seg.text}
					</a>
				) : (
					<React.Fragment key={idx}>{seg.text}</React.Fragment>
				),
			)}
		</span>
	);
};
