<script lang="ts">
	import FileText from '@lucide/svelte/icons/file-text';
	import { isFont, isImage } from '../../asset-types.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import FontSample from './FontSample.svelte';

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
	{:else if isFont(asset.type)}
		{#if variant === 'web'}
			<FontSample
				{asset}
				text="The quick brown fox jumps over the lazy dog 0123456789"
				class="px-4 text-center text-2xl wrap-anywhere"
				fallback={icon}
			/>
		{:else}
			<FontSample {asset} text="Aa" class="text-xl" fallback={icon} />
		{/if}
	{:else}
		{@render icon()}
	{/if}
</div>

{#snippet icon()}<FileText class="size-8" aria-hidden="true" />{/snippet}
