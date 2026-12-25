<script lang="ts">
	import type { EntryName } from '../../server/content/related-types.ts';
	import { api } from '../api.ts';
	import SearchSelect, { type SearchResult } from '../ui/SearchSelect.svelte';

	/** Finds an entry by its title. The value is its id. */
	interface Props {
		value: string;
		/** Name of the chosen one. */
		label: string;
		locale: string;
		/** Handles of the collections to look in. */
		collections?: readonly string[] | undefined;
		/** Instead of `collections`: all with addresses that have pages, other entries, or both. */
		links?: readonly ('page' | 'entry')[] | undefined;
		/** Ids that are not offered. */
		without?: readonly string[];
		/** The name of an option says its collection. */
		showCollection?: boolean;
		placeholder?: string;
		/** With `clearLabel` the choice can be taken back. */
		onclear?: () => void;
		clearLabel?: string;
		onchoose: (entry: EntryName) => void;
		id: string;
		'aria-label'?: string | undefined;
		'aria-describedby'?: string | undefined;
		'aria-invalid'?: true | undefined;
	}
	let {
		value,
		label,
		locale,
		collections = [],
		links = [],
		without = [],
		showCollection = false,
		onchoose,
		...control
	}: Props = $props();

	let offers: EntryName[] = [];

	const nameOf = ({ title, collection }: EntryName) =>
		showCollection ? `${title} · ${collection}` : title!;

	async function find(search: string): Promise<SearchResult> {
		const query = new URLSearchParams([
			['locale', locale],
			['search', search],
			...collections.map((handle) => ['collection', handle]),
			...links.map((kind) => ['link', kind]),
		]);
		const result = await api('GET', `entries/choices?${query}`);
		if (!result.ok) return { failure: result.message };
		offers = result.data.entries.filter(({ id }) => !without.includes(id));
		return {
			options: offers.map((one) => ({ value: one.id, label: nameOf(one), title: nameOf(one) })),
			more: result.data.more,
		};
	}
	function choose(id: string) {
		const entry = offers.find((one) => one.id === id);
		if (entry) onchoose(entry);
	}
</script>

<SearchSelect {...control} {value} {label} {find} onchoose={choose} empty="No entry matches" />
