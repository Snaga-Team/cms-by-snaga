<script lang="ts">
	import { shownSize, socialCrop, type PlaceCrop } from '../../image-edit.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';

	/** A picture of the library as social networks get it. The browser cuts it, no file is made. */
	interface Props {
		file: AssetRow;
		crop?: PlaceCrop | undefined;
		/** The small card shows only the middle. */
		isSquare?: boolean;
		class?: string;
	}
	let { file, crop, isSquare = false, class: className }: Props = $props();
	const size = $derived(shownSize(file));
	const part = $derived(size && socialCrop(size, file.edit?.focus, crop));
	const percent = (of: number, whole: number) => `${(of / whole) * 100}%`;
</script>

<div
	class={[
		'relative overflow-hidden bg-secondary',
		isSquare ? 'aspect-square' : 'aspect-1200/630',
		className,
	]}
>
	{#if size && part}
		<div class="absolute inset-y-0 left-1/2 aspect-1200/630 h-full -translate-x-1/2">
			<img
				src="/admin/api/assets/previews/{file.look}/web"
				alt=""
				draggable="false"
				class="absolute max-w-none"
				style:width={percent(size.width, part.width)}
				style:height={percent(size.height, part.height)}
				style:left={percent(-part.x, part.width)}
				style:top={percent(-part.y, part.height)}
			/>
		</div>
	{/if}
</div>
