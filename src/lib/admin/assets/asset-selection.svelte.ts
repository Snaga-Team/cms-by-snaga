import { untrack } from 'svelte';
import type { AssetRow } from '../../server/assets/assets-types.ts';
import type { AssetsList } from './assets-list.svelte.ts';

/**
 * Files for a move, also from other pages of the same list. Made while a component starts: its
 * effects belong to it.
 */
export class AssetSelection {
	checked = $state.raw<ReadonlyMap<string, AssetRow>>(new Map());
	/** The files of the open move window. */
	moving = $state.raw<AssetRow[]>();

	constructor(list: AssetsList) {
		const listed = $derived(
			JSON.stringify(
				['container', 'folder', 'search', 'type', 'missing'].map((name) => list.filter(name)),
			),
		);
		$effect(() => {
			void listed;
			this.clear();
		});
		// Someone else may have moved a checked file.
		$effect(() => {
			const rows = list.library?.rows ?? [];
			untrack(() => {
				const known = rows.filter(({ id }) => this.checked.has(id));
				if (known.length > 0)
					this.checked = new Map([...this.checked, ...known.map((r) => [r.id, r] as const)]);
			});
		});
	}

	check(row: AssetRow, on: boolean) {
		const next = new Map(this.checked);
		if (on) next.set(row.id, row);
		else next.delete(row.id);
		this.checked = next;
	}

	clear() {
		this.checked = new Map();
	}
}
