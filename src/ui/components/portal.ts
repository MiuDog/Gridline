let portalEl: HTMLDivElement | null = null;

export function getGridlinePortalContainer(): HTMLElement {
	if (typeof document === 'undefined') {
		throw new Error('Portal container requires DOM environment');
	}
	if (!portalEl || !document.body.contains(portalEl)) {
		portalEl = document.createElement('div');
		portalEl.className = 'gl-root gl-portal-root';
		document.body.appendChild(portalEl);
	}
	syncPortalTheme();
	return portalEl;
}

export function syncPortalTheme(explicitTheme?: 'light' | 'dark'): void {
	if (!portalEl || typeof document === 'undefined') return;
	const isDark =
		explicitTheme !== undefined
			? explicitTheme === 'dark'
			: document.body.classList.contains('theme-dark') ||
				document.documentElement.classList.contains('gl-theme-dark');
	portalEl.classList.toggle('gl-theme-dark', isDark);
	portalEl.classList.toggle('gl-theme-light', !isDark);
}
