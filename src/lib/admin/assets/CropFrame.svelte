<script lang="ts">
	import type { Snippet } from 'svelte';
	import { moveTo, resizeCrop, type Crop, type Size } from '../../image-edit.ts';
	import { arrowsBy, corners, dragBy } from './crop-stage.ts';

	/** A picture with a frame that people move and stretch, with the pointer or with arrows. */
	interface Props {
		src: string;
		/** Of the picture. The frame is in the same pixels. */
		size: Size;
		crop: Crop;
		/** The frame keeps these proportions. */
		ratio?: number | undefined;
		oncrop: (next: Crop) => void;
		/** Takes the press instead of moving the frame, which has no corners then. */
		onpress?: ((event: PointerEvent, stage: HTMLElement) => void) | undefined;
		/** Rem that the picture may take at most. */
		height?: number;
		/** Over the frame. */
		children?: Snippet<[HTMLElement | undefined]>;
	}
	let { src, size, crop, ratio, oncrop, onpress, height = 27.5, children }: Props = $props();

	let stage = $state<HTMLElement>();
	const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;
	/** Pixels of the picture in one of the screen. */
	const scale = () => (stage ? size.width / stage.getBoundingClientRect().width : 1);
	/** About a pixel on the screen. */
	const nudge = $derived(Math.max(1, Math.round(size.width / 600)));

	function press(event: PointerEvent) {
		if (onpress) return stage && onpress(event, stage);
		const start = crop;
		dragBy(event, scale(), (dx, dy) => oncrop(moveTo(start, start.x + dx, start.y + dy, size)));
	}
</script>

<div class="flex justify-center">
	<div
		bind:this={stage}
		class="relative touch-none select-none"
		style:aspect-ratio="{size.width} / {size.height}"
		style:width="min(100%, {(height * size.width) / size.height}rem)"
	>
		<img {src} alt="" draggable="false" class="size-full" />
		<svg
			viewBox="0 0 {size.width} {size.height}"
			preserveAspectRatio="none"
			class="absolute inset-0 size-full"
			aria-hidden="true"
		>
			<path
				fill-rule="evenodd"
				class="fill-overlay"
				d="M0 0H{size.width}V{size.height}H0ZM{crop.x} {crop.y}h{crop.width}v{crop.height}h-{crop.width}Z"
			/>
		</svg>
		<div
			class="absolute"
			style:left={percent(crop.x, size.width)}
			style:top={percent(crop.y, size.height)}
			style:width={percent(crop.width, size.width)}
			style:height={percent(crop.height, size.height)}
		>
			<button
				type="button"
				data-autofocus
				class={[
					'absolute inset-0 border border-white focus-visible:outline-2 focus-visible:outline-ring',
					onpress ? 'cursor-crosshair' : 'cursor-move',
				]}
				aria-label="Crop, {crop.width} × {crop.height} px at {crop.x}, {crop.y}. Arrow keys move it."
				onpointerdown={press}
				onkeydown={(event) =>
					arrowsBy(event, nudge, (dx, dy) => oncrop(moveTo(crop, crop.x + dx, crop.y + dy, size)))}
			>
				<span class="absolute inset-y-0 left-1/3 w-1/3 border-x border-white/60"></span>
				<span class="absolute inset-x-0 top-1/3 h-1/3 border-y border-white/60"></span>
			</button>
			{#if !onpress}
				{#each corners as { corner, label, class: cursor } (label)}
					<button
						type="button"
						class={[
							'absolute flex size-6 -translate-1/2 items-center justify-center focus-visible:outline-2 focus-visible:outline-ring',
							cursor,
						]}
						style:left="{corner[0] * 100}%"
						style:top="{corner[1] * 100}%"
						aria-label="{label}, {crop.width} × {crop.height} px. Arrow keys move it."
						onpointerdown={(event) => {
							const start = crop;
							dragBy(event, scale(), (dx, dy) =>
								oncrop(resizeCrop(start, corner, dx, dy, ratio, size)),
							);
						}}
						onkeydown={(event) =>
							arrowsBy(event, nudge, (dx, dy) =>
								oncrop(resizeCrop(crop, corner, dx, dy, ratio, size)),
							)}
					>
						<span class="size-2.5 bg-white"></span>
					</button>
				{/each}
			{/if}
			{@render children?.(stage)}
		</div>
	</div>
</div>
