import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FileText, Moon, RotateCcw, Sun } from 'lucide-react';
import { parseGridlineCodeBlock } from '@core/index';
import { PluginNodeStore, type PluginStorageLike } from '@adapters/PluginNodeStore';
import { createWorkspaceStore } from '@ui/store/createWorkspaceStore';
import { GridlineShell } from '@ui/shell/GridlineShell';
import { syncPortalTheme } from '@ui/components/portal';
import '@ui/styles/gridline.css';

const STORAGE_PREFIX = 'gridline:dev-plugin-fs:';

function createLocalStorageFs(): PluginStorageLike {
	return {
		exists: async (p) => localStorage.getItem(STORAGE_PREFIX + p) !== null,
		read: async (p) => localStorage.getItem(STORAGE_PREFIX + p) ?? '',
		write: async (p, data) => {
			localStorage.setItem(STORAGE_PREFIX + p, data);
		},
		mkdir: async () => undefined,
	};
}

const SEED_NODES = [
	{
		title: 'Finalize [[Gridline Architecture]]',
		x: 64,
		y: 72,
		urgent: true,
		important: true,
		status: 'doing',
		priority: 'high',
		due: '2026-12-03',
	},
	{
		title: 'Connect Google Calendar .ics feed',
		x: -42,
		y: 66,
		urgent: false,
		important: true,
		status: 'todo',
		priority: 'high',
		due: '2026-12-05',
	},
	{
		title: 'Review [[MicroStereo Theme]] flat controls',
		x: 52,
		y: -36,
		urgent: true,
		important: false,
		status: 'todo',
		priority: 'medium',
		due: '2026-12-07',
	},
	{
		title: 'Archive Q4 backlog notes',
		x: -58,
		y: -52,
		urgent: false,
		important: false,
		status: 'done',
		priority: 'low',
		due: '2026-12-12',
	},
];

const SharedWidgetBlock: React.FC<{
	nodeStore: PluginNodeStore;
	yamlSpec: string;
	widgetId: string;
	theme: 'light' | 'dark';
}> = ({ nodeStore, yamlSpec, widgetId, theme }) => {
	const parsed = useMemo(() => parseGridlineCodeBlock(yamlSpec, widgetId), [yamlSpec, widgetId]);
	const store = useMemo(
		() =>
			createWorkspaceStore({
				adapter: nodeStore,
				initialConfig: parsed.config,
			}),
		[nodeStore, parsed],
	);

	useEffect(() => {
		return () => store.getState().dispose();
	}, [store]);

	return (
		<div className="my-3">
			<GridlineShell
				store={store}
				adapter={nodeStore}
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
	const [ready, setReady] = useState(false);
	const [resetTick, setResetTick] = useState(0);

	const nodeStore = useMemo(() => new PluginNodeStore(createLocalStorageFs(), 'gridline'), [resetTick]);

	useEffect(() => {
		let mounted = true;
		void (async () => {
			await nodeStore.load();
			if (nodeStore.getSnapshot({ folders: [] }).length === 0) {
				await nodeStore.importLegacyItems(SEED_NODES);
			}
			if (mounted) setReady(true);
		})();
		return () => {
			mounted = false;
			nodeStore.dispose();
		};
	}, [nodeStore]);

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
					<span className="text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
						(Shared PluginNodeStore: nodes.json)
					</span>
				</div>
				<div className="flex items-center gap-1">
					<div
						role="button"
						tabIndex={0}
						onClick={() => {
							localStorage.removeItem(`${STORAGE_PREFIX}gridline/nodes.json`);
							setReady(false);
							setResetTick((t) => t + 1);
						}}
						className="gl-flat"
					>
						<RotateCcw className="h-3.5 w-3.5" />
						<span>Reset Nodes</span>
					</div>
					<div
						role="button"
						tabIndex={0}
						onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
						className="gl-flat-icon"
					>
						{theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
					</div>
				</div>
			</div>

			<main className="mx-auto max-w-[980px] px-6 py-8">
				<h1 className="mb-2 text-2xl font-bold tracking-tight">2026-12 跨元件共享節點範例</h1>
				<p className="mb-6 text-sm" style={{ color: 'var(--gl-text-muted)' }}>
					下方三個元件（四象限、月曆、表格）共用同一份外掛專屬 <code>nodes.json</code> 資料節點庫，與 Vault 原生檔案完全解耦。在任一元件新增、改期或拖曳定位，其餘兩個元件會即時同步！
				</p>

				{ready && (
					<>
						<h2 className="mb-1 text-base font-semibold">一、數學座標四象限</h2>
						<SharedWidgetBlock
							nodeStore={nodeStore}
							yamlSpec="type: matrix\npreset: eisenhower\ntitle: Priority Plane\n"
							widgetId="matrix-demo"
							theme={theme}
						/>

						<h2 className="mb-1 mt-8 text-base font-semibold">二、月曆排程</h2>
						<SharedWidgetBlock
							nodeStore={nodeStore}
							yamlSpec="type: calendar\ntitle: Schedule\n"
							widgetId="cal-demo"
							theme={theme}
						/>

						<h2 className="mb-1 mt-8 text-base font-semibold">三、任務總表</h2>
						<SharedWidgetBlock
							nodeStore={nodeStore}
							yamlSpec="type: table\ntitle: All Tasks\n"
							widgetId="table-demo"
							theme={theme}
						/>
					</>
				)}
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
