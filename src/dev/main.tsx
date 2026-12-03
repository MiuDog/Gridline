import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Code2, FileText, Moon, RotateCcw, Sun } from 'lucide-react';
import {
	parseGridlineCodeBlock,
	serializeGridlineCodeBlock,
	type WorkspaceConfig,
} from '@core/index';
import { InlineItemsAdapter } from '@adapters/InlineItemsAdapter';
import { createWorkspaceStore } from '@ui/store/createWorkspaceStore';
import { GridlineShell } from '@ui/shell/GridlineShell';
import { syncPortalTheme } from '@ui/components/portal';
import '@ui/styles/gridline.css';

const MATRIX_SNIPPET = `type: matrix
preset: eisenhower
title: Priority Coordinate Plane
items:
  - title: "Finalize [[Gridline Architecture]]"
    x: 62
    y: 70
    status: doing
  - title: "Design Calendar drag-reschedule"
    x: -45
    y: 65
    status: todo
  - title: "Reply to QA feedback"
    x: 55
    y: -38
    status: todo
  - title: "Archive old screenshots"
    x: -60
    y: -55
    status: done
`;

const CALENDAR_SNIPPET = `type: calendar
title: December Schedule
items:
  - title: "Ship [[Gridline 0.2.0]]"
    due: 2026-12-03
    status: doing
  - title: "Review [[MicroStereo Theme]] tokens"
    due: 2026-12-06
    status: todo
  - title: "Q4 Retrospective"
    due: 2026-12-12
    status: todo
`;

const TABLE_SNIPPET = `type: table
title: Sprint Checklist
items:
  - title: "Flat controls immune to theme 3D buttons"
    status: done
    priority: high
    due: 2026-12-03
  - title: "Plain-text inline items + native [[Wikilink]]"
    status: doing
    priority: high
    due: 2026-12-04
  - title: "Hover-only outer border alignment"
    status: done
    priority: medium
    due: 2026-12-03
`;

const InlineDemoBlock: React.FC<{
	initialYaml: string;
	blockId: string;
	theme: 'light' | 'dark';
}> = ({ initialYaml, blockId, theme }) => {
	const parsed = useMemo(() => parseGridlineCodeBlock(initialYaml, blockId), [initialYaml, blockId]);
	const [liveYaml, setLiveYaml] = useState(() =>
		serializeGridlineCodeBlock(parsed.config, parsed.options, undefined, parsed.config.items),
	);
	const [showSource, setShowSource] = useState(false);

	const { adapter, store } = useMemo(() => {
		let storeRef: ReturnType<typeof createWorkspaceStore> | null = null;
		const adp = new InlineItemsAdapter(parsed.config.items ?? [], (nextItems) => {
			if (!storeRef) return;
			setLiveYaml(
				serializeGridlineCodeBlock(
					storeRef.getState().config,
					parsed.options,
					storeRef.getState().activeViewId,
					nextItems,
				),
			);
		});
		const st = createWorkspaceStore({
			adapter: adp,
			initialConfig: parsed.config,
			onConfigChange: (nextConfig: WorkspaceConfig) => {
				setLiveYaml(
					serializeGridlineCodeBlock(
						nextConfig,
						parsed.options,
						st.getState().activeViewId,
						adp.exportItems(),
					),
				);
			},
		});
		storeRef = st;
		return { adapter: adp, store: st };
	}, [parsed]);

	useEffect(() => {
		return () => store.getState().dispose();
	}, [store]);

	return (
		<div className="my-4">
			<div className="mb-1 flex justify-end">
				<div
					role="button"
					tabIndex={0}
					onClick={() => setShowSource((v) => !v)}
					className="gl-flat text-[11px]"
				>
					<Code2 className="h-3 w-3" />
					<span>{showSource ? 'Hide YAML' : 'Inspect YAML'}</span>
				</div>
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
	const [theme, setTheme] = useState<'light' | 'dark'>('dark');
	const [resetTick, setResetTick] = useState(0);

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
			<div
				className="sticky top-0 z-20 flex items-center justify-between border-b px-4 py-2"
				style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
			>
				<div className="flex items-center gap-2 text-xs">
					<FileText className="h-3.5 w-3.5" style={{ color: 'var(--gl-accent)' }} />
					<span className="font-medium">2026-12 Weekly Note.md</span>
				</div>
				<div className="flex items-center gap-1">
					<div
						role="button"
						tabIndex={0}
						onClick={() => setResetTick((t) => t + 1)}
						className="gl-flat"
					>
						<RotateCcw className="h-3.5 w-3.5" />
						<span>Reset</span>
					</div>
					<div
						role="button"
						tabIndex={0}
						onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
						className="gl-flat-icon"
						title="Toggle theme"
					>
						{theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
					</div>
				</div>
			</div>

			<main className="mx-auto max-w-[980px] px-6 py-8">
				<h1 className="mb-2 text-2xl font-bold tracking-tight">2026-12 個人生產力筆記</h1>
				<p className="mb-6 text-sm" style={{ color: 'var(--gl-text-muted)' }}>
					所有元件預設皆為純文字行內項目（不列出 Vault 檔案），僅在輸入 <code>[[筆記名]]</code> 時渲染為 Obsidian 原生連結；滑鼠移入元件時才浮現外框。
				</p>

				<h2 className="mb-1 text-base font-semibold">一、數學座標四象限（雙擊網格新增、自由拖曳定位）</h2>
				<InlineDemoBlock key={`m-${resetTick}`} initialYaml={MATRIX_SNIPPET} blockId="m1" theme={theme} />

				<h2 className="mb-1 mt-8 text-base font-semibold">二、月曆排程（拖曳事件改期、點擊日期 + 新增）</h2>
				<InlineDemoBlock key={`c-${resetTick}`} initialYaml={CALENDAR_SNIPPET} blockId="c1" theme={theme} />

				<h2 className="mb-1 mt-8 text-base font-semibold">三、平面表格（純平面儲存格、雙擊直接改名）</h2>
				<InlineDemoBlock key={`t-${resetTick}`} initialYaml={TABLE_SNIPPET} blockId="t1" theme={theme} />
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
