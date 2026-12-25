import type { Preferences } from '../../server/utilities/preferences.ts';

/** Read by the server in `handle.ts`, so the first paint is already right. */
function remember(name: string, value: string | undefined) {
	const age = value === undefined ? 0 : 60 * 60 * 24 * 365;
	document.cookie = `${name}=${value ?? ''}; path=/admin; max-age=${age}; samesite=lax`;
}

type Theme = Preferences['theme'];

export const rememberTheme = (theme: Theme) =>
	remember('snaga-theme', theme === 'system' ? undefined : theme);
export function showTheme(theme: Theme) {
	if (theme === 'system') delete document.documentElement.dataset.theme;
	else document.documentElement.dataset.theme = theme;
}

export function setSidebarCollapsed(collapsed: boolean) {
	remember('snaga-sidebar', collapsed ? 'collapsed' : undefined);
}

const VIEW = 'snaga-editor-view';
const views = ['form', 'split', 'visual'] as const;
export type ViewMode = (typeof views)[number];
/** The server does not need it: the editor opens after its data has come. */
export const getEditorView = (): ViewMode =>
	views.find((view) => view === localStorage.getItem(VIEW)) ?? 'form';
export const setEditorView = (view: ViewMode) => localStorage.setItem(VIEW, view);
