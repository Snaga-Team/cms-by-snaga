<script lang="ts">
	import type { Snippet } from 'svelte';
	import SearchInput from './SearchInput.svelte';

	interface Props {
		search: string;
		placeholder: string;
		onsearch: (value: string) => void;
		/** Filters. */
		children?: Snippet;
	}

	let { search, placeholder, onsearch, children }: Props = $props();
</script>

<div class="mb-4 flex flex-wrap items-center gap-2">
	<SearchInput
		class="w-full sm:mr-1 sm:w-80"
		value={search}
		{placeholder}
		aria-label={placeholder}
		oninput={(event) => onsearch(event.currentTarget.value)}
	/>
	{@render children?.()}
</div>
