<script lang="ts">
	import { FileText } from '@lucide/svelte';
	import { isImage } from '../../asset-types.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';

	interface Props {
		asset: AssetRow;
		variant: 'thumb' | 'web';
		class?: string;
	}
	let { asset, variant, class: className }: Props = $props();

	let broken = $state('');
	const src = $derived(`/admin/api/assets/previews/${asset.look}/${variant}`);
</script>

<!-- The name of the file is always next to it. -->
<div class={['flex items-center justify-center bg-secondary text-muted-foreground', className]}>
	{#if isImage(asset.type) && broken !== src}
		<img
			{src}
			alt=""
			loading="lazy"
			class="size-full object-cover"
			onerror={() => (broken = src)}
		/>
	{:else}
		<FileText class="size-8" aria-hidden="true" />
	{/if}
</div>
