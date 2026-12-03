import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Moon, RotateCcw, Sun } from 'lucide-react';
import { createDefaultWorkspaceConfig } from '@core/index';
import { MockDataSourceAdapter } from '@adapters/MockDataSourceAdapter';
import { createWorkspaceStore } from '@ui/store/createWorkspaceStore';
import { GridlineShell } from '@ui/shell/GridlineShell';
import { syncPortalTheme } from '@ui/components/portal';
import '@ui/styles/gridline.css';

const CONFIG_STORAGE_KEY = 'gridline:dev-workspace-config:v1';

function loadDevConfig() {
	try {
		const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
		if (raw) return JSON.parse(raw);
	} catch {
		// Fall back to default
	}
	return createDefaultWorkspaceConfig('gridline-demo', 'Gridline — Command Center');
}

const StandaloneApp: React.FC = () => {
	const [theme, setTheme] = useState<'light' | 'dark'>('light');
	const adapter = useMemo(() => new MockDataSourceAdapter({ persistToStorage: true }), []);
	const store = useMemo(
		() =>
			createWorkspaceStore({
				adapter,
				initialConfig: loadDevConfig(),
				onConfigChange: (next) => {
					try {
						localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next));
					} catch {
						// Ignore storage quota errors
					}
				},
			}),
		[adapter],
	);

	useEffect(() => {
		document.documentElement.classList.toggle('gl-theme-dark', theme === 'dark');
		document.body.style.margin = '0';
		document.body.style.height = '100vh';
		document.body.style.overflow = 'hidden';
		syncPortalTheme(theme);
	}, [theme]);

	useEffect(() => {
		return () => store.getState().dispose();
	}, [store]);

	return (
		<div className="h-screen w-screen overflow-hidden">
			<GridlineShell
				store={store}
				adapter={adapter}
				themeClass={theme === 'dark' ? 'gl-theme-dark' : 'gl-theme-light'}
				headerExtra={
					<div className="flex items-center gap-1.5">
						<span className="hidden text-[11px] sm:inline" style={{ color: 'var(--gl-text-faint)' }}>
							Browser Standalone Mode
						</span>
						<button
							type="button"
							onClick={() => {
								localStorage.removeItem(CONFIG_STORAGE_KEY);
								adapter.seedDemoData(true);
								store.getState().reloadSnapshot();
							}}
							title="Reset mock vault demo data"
							className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-[var(--gl-surface-hover)]"
							style={{ borderColor: 'var(--gl-border)', color: 'var(--gl-text-muted)' }}
						>
							<RotateCcw className="h-3.5 w-3.5" />
							<span>Reset Demo</span>
						</button>
						<button
							type="button"
							onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
							title="Toggle Light / Dark theme"
							className="inline-flex h-7 w-7 items-center justify-center rounded-md border hover:bg-[var(--gl-surface-hover)]"
							style={{ borderColor: 'var(--gl-border)', color: 'var(--gl-text-muted)' }}
						>
							{theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
						</button>
					</div>
				}
			/>
		</div>
	);
};

const rootEl = document.getElementById('root');
if (rootEl) {
	createRoot(rootEl).render(
		<React.StrictMode>
			<StandaloneApp />
		</React.StrictMode>,
	);
}
