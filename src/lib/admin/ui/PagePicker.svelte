<script lang="ts" module>
	import type { PageChoice, PageChoices } from '../../server/seo/seo-types.ts';
</script>

<script lang="ts">
	import { SvelteMap } from 'svelte/reactivity';
	import { apiAs } from '../api.ts';
	import { showAddress } from '../format.ts';
	import SearchSelect, { type SearchResult } from './SearchSelect.svelte';
	import { initially } from '../initially.ts';

	/** Finds a page that is on the site. The value is its address. */
	interface Props {
		value: string;
		/** Name of the page that is chosen at the start. */
		title?: string | undefined;
		placeholder?: string;
		/** Path of the API that finds the pages. */
		source?: string;
		/** With what the source says about the page besides its address. */
		onchoose?: (page: PageChoice) => void;
		id: string;
		'aria-describedby'?: string | undefined;
		'aria-invalid'?: true | undefined;
	}
	let {
		value = $bindable(),
		title,
		placeholder = 'Search pages…',
		source = 'addresses',
		onchoose,
		...control
	}: Props = $props();

	const nameOf = ({ title, address }: PageChoice) => `${title} · ${showAddress(address)}`;
	/** Names of the pages that were chosen here. The value can also change from outside. */
	const names = new SvelteMap(
		initially(() => (value && title ? [[value, nameOf({ title, address: value })]] : [])),
	);
	let pages: PageChoice[] = [];

	async function find(search: string): Promise<SearchResult> {
		const query = `${source.includes('?') ? '&' : '?'}${new URLSearchParams({ search })}`;
		const result = await apiAs<PageChoices>('GET', source + query);
		if (!result.ok) return { failure: result.message };
		pages = result.data.pages;
		return {
			options: pages.map((page) => ({
				value: page.address,
				label: nameOf(page),
				title: page.title,
				note: showAddress(page.address),
			})),
			more: result.data.more,
		};
	}
	function choose(address: string) {
		const page = pages.find((one) => one.address === address);
		if (!page) return;
		value = address;
		names.set(address, nameOf(page));
		onchoose?.(page);
	}
</script>

<SearchSelect
	{...control}
	{value}
	label={value ? (names.get(value) ?? showAddress(value)) : ''}
	{placeholder}
	{find}
	onchoose={choose}
	onclear={() => (value = '')}
	clearLabel="Clear the page"
	empty="No published page matches"
/>
