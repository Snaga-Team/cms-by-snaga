<script lang="ts">
	import type { PlaceCrop } from '../../image-edit.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import Caption from '../ui/Caption.svelte';
	import SocialPicture from './SocialPicture.svelte';

	/** How a social network can show a link to the page. It decides by itself in the end. */
	interface Props {
		label: string;
		title: string;
		description: string;
		image: { file: AssetRow; crop?: PlaceCrop | undefined } | undefined;
		/** A small picture next to the text. */
		isSmall?: boolean;
		isMobile?: boolean;
	}
	let { label, title, description, image, isSmall = false, isMobile = false }: Props = $props();
</script>

<div
	role="group"
	aria-label={label}
	class={[
		'flex bg-secondary p-2 wrap-anywhere',
		isSmall ? 'items-center gap-3' : 'flex-col gap-2',
		isMobile && 'max-w-75',
	]}
>
	{#if image}
		<SocialPicture
			file={image.file}
			crop={image.crop}
			isSquare={isSmall}
			class={isSmall ? 'w-24 shrink-0' : 'w-full'}
		/>
	{:else if !isSmall}
		<p class="flex aspect-1200/630 items-center justify-center border text-muted-foreground">
			No image
		</p>
	{/if}
	<div class="flex min-w-0 flex-col gap-1">
		<Caption class="truncate">{location.hostname}</Caption>
		<p class="line-clamp-2 text-base font-semibold">{title}</p>
		{#if description}<p class="line-clamp-2">{description}</p>{/if}
	</div>
</div>
