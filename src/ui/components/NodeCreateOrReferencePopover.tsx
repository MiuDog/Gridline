import React, { useMemo, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Link2, Plus, Search } from 'lucide-react';
import type { RecordItem } from '@core/index';
import { getGridlinePortalContainer } from './portal';

export interface NodeCreateOrReferencePopoverProps {
	trigger: React.ReactNode;
	referenceableNodes: RecordItem[];
	placeholder?: string;
	align?: 'start' | 'center' | 'end';
	onCreateNew(title: string): void;
	onReferenceExisting(nodeId: string): void;
}

/**
 * Unified flat popover for creating a new Gridline node OR referencing an existing
 * node from another widget without cluttering Unscheduled lists.
 */
export const NodeCreateOrReferencePopover: React.FC<NodeCreateOrReferencePopoverProps> = ({
	trigger,
	referenceableNodes,
	placeholder = 'New task title or search existing…',
	align = 'end',
	onCreateNew,
	onReferenceExisting,
}) => {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState('');
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;

	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q) return referenceableNodes.slice(0, 12);
		return referenceableNodes
			.filter((n) => n.name.toLowerCase().includes(q))
			.slice(0, 12);
	}, [referenceableNodes, query]);

	const handleCreate = () => {
		const title = query.trim() || 'Untitled Task';
		onCreateNew(title);
		setQuery('');
		setOpen(false);
	};

	const handleReference = (nodeId: string) => {
		onReferenceExisting(nodeId);
		setQuery('');
		setOpen(false);
	};

	return (
		<Popover.Root
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) setQuery('');
			}}
		>
			<Popover.Trigger asChild>{trigger}</Popover.Trigger>
			<Popover.Portal container={portalContainer}>
				<Popover.Content
					className="gl-popover w-72 p-2"
					align={align}
					sideOffset={6}
					onClick={(e) => e.stopPropagation()}
				>
					{/* Search / New Title Input */}
					<div
						className="mb-1.5 flex items-center gap-1.5 rounded px-2 py-1.5"
						style={{ backgroundColor: 'var(--gl-surface)' }}
					>
						<Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--gl-text-faint)' }} />
						<input
							type="text"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === 'Enter') {
									e.preventDefault();
									handleCreate();
								}
							}}
							placeholder={placeholder}
							className="w-full bg-transparent text-xs outline-none"
							autoFocus
						/>
					</div>

					{/* Primary Action: Create New Node */}
					<div
						role="button"
						tabIndex={0}
						onClick={handleCreate}
						className="gl-menu-item font-medium"
						style={{ color: 'var(--gl-accent)' }}
					>
						<span className="inline-flex min-w-0 items-center gap-1.5">
							<Plus className="h-3.5 w-3.5 shrink-0" />
							<span className="truncate">
								{query.trim() ? `Create "${query.trim()}"` : 'Create new node'}
							</span>
						</span>
						<span className="text-[10px] opacity-60">Enter</span>
					</div>

					{/* Reference Existing Nodes from Other Widgets */}
					{referenceableNodes.length > 0 && (
						<div className="mt-1.5 border-t pt-1.5" style={{ borderColor: 'var(--gl-border)' }}>
							<div
								className="mb-1 flex items-center gap-1 px-2 text-[10.5px] font-semibold uppercase tracking-wider"
								style={{ color: 'var(--gl-text-faint)' }}
							>
								<Link2 className="h-3 w-3" />
								<span>引用既有節點 ({filtered.length})</span>
							</div>

							{filtered.length === 0 ? (
								<div className="px-2 py-2 text-center text-[11px]" style={{ color: 'var(--gl-text-faint)' }}>
									No matching existing nodes
								</div>
							) : (
								<div className="max-h-48 space-y-0.5 overflow-y-auto">
									{filtered.map((node) => (
										<div
											key={node.id}
											role="button"
											tabIndex={0}
											onClick={() => handleReference(node.id)}
											className="gl-menu-item"
										>
											<span className="truncate">{node.name}</span>
											{typeof node.properties.due === 'string' && node.properties.due && (
												<span
													className="shrink-0 text-[10px] tabular-nums"
													style={{ color: 'var(--gl-text-faint)' }}
												>
													{node.properties.due}
												</span>
											)}
										</div>
									))}
								</div>
							)}
						</div>
					)}
				</Popover.Content>
			</Popover.Portal>
		</Popover.Root>
	);
};
