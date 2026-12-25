<script lang="ts">
	import type { AssetList } from '../../server/assets/assets-types.ts';
	import type { AssetsList } from './assets-list.svelte.ts';
	import RowLink from '../ui/RowLink.svelte';

	let {
		row,
		list,
		class: className,
	}: { row: AssetList['rows'][number]; list: AssetsList; class: string } = $props();
</script>

<!-- Covers the whole card or row. -->
<RowLink
	href={list.link({ file: row.id })}
	title={row.name}
	aria-current={row.id === list.library?.selected?.id ? 'true' : undefined}
	data-sveltekit-reset={false}
	class={className}
>
	{row.name}
</RowLink>
