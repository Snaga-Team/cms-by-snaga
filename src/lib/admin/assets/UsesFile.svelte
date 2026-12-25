<!-- A file in one line, with what matters about it now. -->
<script lang="ts">
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import AssetPreview from './AssetPreview.svelte';

	let { row, note }: { row: AssetRow; note: string } = $props();
</script>

<div class="flex items-center gap-3 border p-3">
	<AssetPreview asset={row} variant="thumb" class="size-10 shrink-0" />
	<div class="min-w-0">
		<p class="truncate font-medium" title={row.name}>{row.name}</p>
		<p class="truncate text-xs text-muted-foreground">{note}</p>
	</div>
</div>
