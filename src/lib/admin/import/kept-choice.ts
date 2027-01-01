import type { WpChoice } from '../../server/import/wordpress/wordpress-types.ts';

/** A choice that is not checked yet. It has names and ids only, and lives as long as the tab. */
const keyOf = (id: string) => `snaga:import-choice:${id}`;

export function keptChoice(id: string): WpChoice | undefined {
	try {
		const kept = JSON.parse(sessionStorage.getItem(keyOf(id)) ?? 'null') as WpChoice | null;
		return kept?.types && Array.isArray(kept.without) ? kept : undefined;
	} catch {
		return undefined;
	}
}

export function keepChoice(id: string, choice: WpChoice): void {
	try {
		sessionStorage.setItem(keyOf(id), JSON.stringify(choice));
	} catch {
		// A full or forbidden storage: the choice just does not survive a refresh.
	}
}

export function forgetChoice(id: string): void {
	try {
		sessionStorage.removeItem(keyOf(id));
	} catch {
		// Nothing was kept.
	}
}
