import { goto } from '$app/navigation';
import { page as current } from '$app/state';
import { assetTypes, formatSize } from '../../asset-types.ts';
import type { AssetList } from '../../server/assets/assets-types.ts';
import { api, type ApiResult } from '../api.ts';
import { changes } from '../changes.svelte.ts';

/**
 * The files that the library shows. The address of the page is the only copy of the folder, the
 * filters and the chosen file. Made while a component starts: its effects belong to it.
 */
export class AssetsList {
	params = $derived(current.url.searchParams);
	folder = $derived.by(() => this.filter('folder'));
	asList = $derived.by(() => this.filter('view') === 'list');
	missingAlt = $derived.by(() => this.filter('missing') === 'alt');

	result = $state.raw<ApiResult<AssetList>>();
	/** The last good answer: keeps the page in place after an error. */
	library = $state.raw<AssetList>();
	busy = $state(false);
	/** The text of the search field, ahead of the address while the person types. */
	typed = $state(current.url.searchParams.get('search') ?? '');
	#latest = 0;
	#typing: ReturnType<typeof setTimeout> | undefined;

	container = $derived.by(() => this.library?.container);
	folderName = $derived.by(
		() => this.folder.split('/').pop() || (this.container?.title ?? 'files'),
	);
	nextHref = $derived.by(() => {
		if (!this.missingAlt || !this.library?.selected) return undefined;
		const { rows, selected, page, pages } = this.library;
		const at = rows.findIndex(({ id }) => id === selected.id);
		const next = rows[at + 1];
		if (next) return this.link({ file: next.id });
		if (page < pages) return this.link({ page: String(page + 1), file: '' });
		return rows[0] && rows[0].id !== selected.id ? this.link({ file: rows[0].id }) : undefined;
	});
	/** Another view shows the same list. */
	#query = $derived.by(() => {
		const next = new URLSearchParams(this.params.toString());
		next.delete('view');
		return next.toString();
	});

	constructor() {
		$effect(() => {
			void changes.assets;
			void this.#load(this.#query);
		});
		// Back and Clear change the address without typing.
		$effect(() => {
			const value = this.filter('search');
			if (this.#typing === undefined && value !== this.typed.trim()) this.typed = value;
		});
		$effect(() => () => clearTimeout(this.#typing));
	}

	filter(name: string) {
		return this.params.get(name) ?? '';
	}

	placeOf(path: string) {
		return [this.container?.title, ...path.split('/')].filter(Boolean).join(' / ');
	}

	describe(row: AssetList['rows'][number]) {
		return `${assetTypes[row.type].label} / ${formatSize(row.size)}`;
	}

	async #load(query: string) {
		const request = ++this.#latest;
		this.busy = true;
		const next = await api('GET', `assets?${query}`);
		// A slow answer to an earlier filter must not replace a newer one.
		if (request !== this.#latest) return;
		this.result = next;
		if (next.ok) this.library = next.data;
		this.busy = false;
	}

	retry() {
		this.result = undefined;
		void this.#load(this.#query);
	}

	link(changes: Record<string, string>) {
		const next = new URLSearchParams(this.params.toString());
		// Another filter starts from the first page. A chosen file or view stays on it.
		if (!('file' in changes || 'view' in changes)) next.delete('page');
		for (const [name, value] of Object.entries(changes)) {
			if (value) next.set(name, value);
			else next.delete(name);
		}
		return `${current.url.pathname}?${next}`;
	}

	show(changes: Record<string, string>, replace = false) {
		return goto(this.link(changes), { reset: false, replace });
	}

	openFolder(path: string) {
		return this.link({ folder: path, file: '' });
	}

	search(value: string) {
		this.typed = value;
		clearTimeout(this.#typing);
		this.#typing = setTimeout(() => {
			this.#typing = undefined;
			void this.show({ search: value.trim() }, this.filter('search') !== '');
		}, 250);
	}

	/** Changes the address and forgets the search that is still being typed. */
	clear(changes: Record<string, string>) {
		clearTimeout(this.#typing);
		this.#typing = undefined;
		void this.show(changes);
	}
}
