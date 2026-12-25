<script lang="ts">
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import type { AssetSelection } from './asset-selection.svelte.ts';
	import Checkbox from '../ui/Checkbox.svelte';

	let { row, selection }: { row: AssetRow; selection: AssetSelection } = $props();
</script>

<!-- Above the link that covers the card. The padding makes it easier to hit. -->
<label class="relative z-10 -m-2 inline-flex cursor-pointer p-2">
	<Checkbox
		aria-label="Select {row.name}"
		bind:checked={() => selection.checked.has(row.id), (on) => selection.check(row, on === true)}
	/>
</label>
