import { untrack } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import type { Names } from '../../merge.ts';
import type { EntryName } from '../../server/content/related-types.ts';
import { api } from '../api.ts';

interface Options {
	/** Of the chosen entries. */
	ids: () => string[];
	names: () => Names;
	locale: () => string;
	onentries: ((entries: EntryName[]) => void) | undefined;
}

/**
 * Asks for the titles of chosen entries that the form has not met: they can come with an edit of
 * another person. Made while a component starts, because it has an effect.
 */
export class EntryLookup {
	readonly #asked = new Set<string>();
	readonly #waiting = new SvelteSet<string>();

	constructor({ ids, names, locale, onentries }: Options) {
		$effect(() => {
			const known = names();
			const unknown = ids().filter((id) => !known[id] && !this.#asked.has(id));
			if (unknown.length > 0 && onentries)
				untrack(() => void this.#ask(unknown, locale(), onentries));
		});
	}

	isWaiting = (id: string) => this.#waiting.has(id);

	async #ask(ids: string[], locale: string, onentries: (entries: EntryName[]) => void) {
		for (const id of ids) {
			this.#asked.add(id);
			this.#waiting.add(id);
		}
		// An address has a limit of length.
		for (let from = 0; from < ids.length; from += 100) {
			const some = ids.slice(from, from + 100);
			const query = new URLSearchParams([['locale', locale], ...some.map((id) => ['id', id])]);
			const result = await api('GET', `entries/choices?${query}`);
			if (result.ok) onentries(result.data.entries);
			// Asked again after the next change.
			else for (const id of some) this.#asked.delete(id);
			for (const id of some) this.#waiting.delete(id);
		}
	}
}
