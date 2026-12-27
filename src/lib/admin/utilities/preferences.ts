import type { Preferences } from '../../server/utilities/preferences.ts';
import { isDemo } from '../demo.ts';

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
	views.find((view) => view === localStorage.getItem(VIEW)) ?? (isDemo() ? 'visual' : 'form');
export const setEditorView = (view: ViewMode) => localStorage.setItem(VIEW, view);

const THEME_PREVIEW = 'snaga-theme-preview';
/** Whether the page of the site stands next to the variables in Theme. */
export const getThemePreview = () => localStorage.getItem(THEME_PREVIEW) !== 'hidden';
export function setThemePreview(isShown: boolean) {
	if (isShown) localStorage.removeItem(THEME_PREVIEW);
	else localStorage.setItem(THEME_PREVIEW, 'hidden');
}
