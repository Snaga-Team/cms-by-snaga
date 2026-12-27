import { toast } from 'svelte-sonner';
import type { Preferences } from '../../server/utilities/preferences.ts';
import { api } from '../api.ts';
import { isDemo } from '../demo.ts';
import { rememberTheme, showTheme } from './preferences.ts';

let current = $state.raw<Preferences>({ theme: 'system', cursors: true });

/** Of the signed-in person. The menu, the dialog and the open editor share them. */
export const preferences = () => current;
export function setPreferences(next: Preferences) {
	current = next;
	showTheme(next.theme);
}

/** Shows the change at once. Returns what went wrong, and then everything is as before. */
export async function savePreferences(changes: Partial<Preferences>): Promise<string | undefined> {
	const before = current;
	setPreferences({ ...before, ...changes });
	if (isDemo()) {
		if (changes.theme) rememberTheme(changes.theme);
		return undefined;
	}
	const result = await api('PUT', 'profile/preferences', changes);
	if (!result.ok) {
		setPreferences(before);
		return result.message;
	}
	// For the screens before sign-in, which do not know whose they are.
	if (changes.theme) rememberTheme(changes.theme);
	return undefined;
}

/** For a switch that saves by itself. */
export async function chooseTheme(theme: string): Promise<void> {
	const problem = await savePreferences({ theme: theme as Preferences['theme'] });
	if (problem) toast.error('The theme was not saved', { description: problem });
}
