import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Code2, FileText, Moon, RotateCcw, Sun } from 'lucide-react';
import {
	parseGridlineCodeBlock,
	serializeGridlineCodeBlock,
	type WorkspaceConfig,
} from '@core/index';
import { MockDataSourceAdapter } from '@adapters/MockDataSourceAdapter';
import { createWorkspaceStore } from '@ui/store/createWorkspaceStore';
import { GridlineShell } from '@ui/shell/GridlineShell';
import { syncPortalTheme } from '@ui/components/portal';
import '@ui/styles/gridline.css';

const MATRIX_SNIPPET = `type: matrix
preset: eisenhower
title: 本週決策四象限
`;

const TABLE_SNIPPET = `type: table
title: 專案與任務總表
maxHeight: 420
`;

interface InlineNoteBlockProps {
	adapter: MockDataSourceAdapter;
	initialYaml: string;
	blockId: string;
	theme: 'light' | 'dark';
}

const InlineNoteBlock: React.FC<InlineNoteBlockProps> = ({
	adapter,
	initialYaml,
	blockId,
	theme,
}) => {
	const parsed = useMemo(() => parseGridlineCodeBlock(initialYaml, blockId), [initialYaml, blockId]);
	const [liveYaml, setLiveYaml] = useState(() =>
		serializeGridlineCodeBlock(parsed.config, parsed.options),
	);
	const [showSource, setShowSource] = useState(false);

	const store = useMemo(
		() =>
			createWorkspaceStore({
				adapter,
				initialConfig: parsed.config,
				onConfigChange: (nextConfig: WorkspaceConfig) => {
					setLiveYaml(serializeGridlineCodeBlock(nextConfig, parsed.options));
				},
			}),
		[adapter, parsed],
	);

	useEffect(() => {
		return () => store.getState().dispose();
	}, [store]);

	return (
		<div className="my-4">
			<div className="mb-1 flex items-center justify-end">
				<button
					type="button"
					onClick={() => setShowSource((v) => !v)}
					className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] hover:bg-[var(--gl-surface-hover)]"
					style={{ color: 'var(--gl-text-muted)' }}
				>
					<Code2 className="h-3 w-3" />
					<span>{showSource ? 'Hide ```gridline YAML' : 'Inspect ```gridline YAML'}</span>
				</button>
			</div>

			{showSource && (
				<pre
					className="mb-2 overflow-x-auto rounded-md border p-3 text-xs"
					style={{
						borderColor: 'var(--gl-border)',
						backgroundColor: 'var(--gl-surface)',
						color: 'var(--gl-text-muted)',
						fontFamily: 'var(--gl-font-mono)',
					}}
				>
					{`\`\`\`gridline\n${liveYaml}\n\`\`\``}
				</pre>
			)}

			<GridlineShell
				store={store}
				adapter={adapter}
				toolbarMode={parsed.options.toolbar}
				autoHeight={!parsed.options.height}
				maxHeight={parsed.options.maxHeight}
				themeClass={theme === 'dark' ? 'gl-theme-dark' : 'gl-theme-light'}
			/>
		</div>
	);
};

const NativeNoteSimulator: React.FC = () => {
	const [theme, setTheme] = useState<'light' | 'dark'>('light');
	const [resetTick, setResetTick] = useState(0);
	const adapter = useMemo(() => new MockDataSourceAdapter({ persistToStorage: true }), []);

	useEffect(() => {
		document.documentElement.classList.toggle('gl-theme-dark', theme === 'dark');
		document.body.style.margin = '0';
		document.body.style.backgroundColor = theme === 'dark' ? '#191919' : '#ffffff';
		syncPortalTheme(theme);
	}, [theme]);

	return (
		<div
			className={`gl-root min-h-screen w-full ${theme === 'dark' ? 'gl-theme-dark' : 'gl-theme-light'}`}
		>
			{/* Simulated Obsidian Top Tab Bar */}
			<div
				className="sticky top-0 z-20 flex items-center justify-between border-b px-4 py-2"
				style={{
					borderColor: 'var(--gl-border)',
					backgroundColor: 'var(--gl-surface)',
				}}
			>
				<div className="flex items-center gap-2 text-xs">
					<FileText className="h-3.5 w-3.5" style={{ color: 'var(--gl-accent)' }} />
					<span className="font-medium">Dashboard / 2026-Q4 個人工作主頁.md</span>
					<span
						className="rounded px-1.5 py-0.5 text-[10px]"
						style={{
							backgroundColor: 'var(--gl-surface-hover)',
							color: 'var(--gl-text-muted)',
						}}
					>
						Native Note Simulator
					</span>
				</div>
				<div className="flex items-center gap-1.5">
					<button
						type="button"
						onClick={() => {
							adapter.seedDemoData(true);
							setResetTick((t) => t + 1);
						}}
						className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-[var(--gl-surface-hover)]"
						style={{ borderColor: 'var(--gl-border)', color: 'var(--gl-text-muted)' }}
					>
						<RotateCcw className="h-3.5 w-3.5" />
						<span>Reset Demo</span>
					</button>
					<button
						type="button"
						onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
						className="inline-flex h-7 w-7 items-center justify-center rounded-md border hover:bg-[var(--gl-surface-hover)]"
						style={{ borderColor: 'var(--gl-border)', color: 'var(--gl-text-muted)' }}
						title="Toggle Light / Dark"
					>
						{theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
					</button>
				</div>
			</div>

			{/* Simulated Native Markdown Document Flow */}
			<main className="mx-auto max-w-[1120px] px-6 py-8">
				<h1 className="mb-2 text-2xl font-bold tracking-tight">2026-Q4 個人工作主頁</h1>
				<p className="mb-6 text-sm" style={{ color: 'var(--gl-text-muted)' }}>
					這是一篇原生 Obsidian Markdown 筆記範例：你可以自由撰寫標題、段落與待辦，並在任意位置嵌入多個{' '}
					<code>```gridline</code> 互動元件。試著拖曳下方四象限中的卡片，底部的表格會即時同步更新！
				</p>

				<h2 className="mb-1 text-base font-semibold">一、今日決策優先級（四象限元件）</h2>
				<InlineNoteBlock
					key={`matrix-${resetTick}`}
					adapter={adapter}
					initialYaml={MATRIX_SNIPPET}
					blockId="demo-matrix"
					theme={theme}
				/>

				<div
					className="my-6 rounded-md border-l-2 px-4 py-3 text-xs"
					style={{
						borderColor: 'var(--gl-accent)',
						backgroundColor: 'var(--gl-surface)',
						color: 'var(--gl-text-muted)',
					}}
				>
					<strong style={{ color: 'var(--gl-text)' }}>原生筆記區塊：</strong>
					這裡是一般 Markdown 內文與 Callout。Gridline 元件僅負責提供互動與渲染能力，不接管你的筆記結構與檔案組織。
				</div>

				<h2 className="mb-1 text-base font-semibold">二、所有專案與任務進度（表格元件）</h2>
				<InlineNoteBlock
					key={`table-${resetTick}`}
					adapter={adapter}
					initialYaml={TABLE_SNIPPET}
					blockId="demo-table"
					theme={theme}
				/>
			</main>
		</div>
	);
};

const rootEl = document.getElementById('root');
if (rootEl) {
	createRoot(rootEl).render(
		<React.StrictMode>
			<NativeNoteSimulator />
		</React.StrictMode>,
	);
}
