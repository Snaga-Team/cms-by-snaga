<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import type { CanvasView } from './canvas-view.svelte.ts';
	import { showZoom, WIDTHS, ZOOMS } from './canvas.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Input from '../ui/Input.svelte';
	import PopoverPanel from '../ui/PopoverPanel.svelte';

	/** The window of the site and how large it is shown. */
	let { view, label, text }: { view: CanvasView; label: string; text: string } = $props();
	const percent = $derived(Math.round(view.scale * 100));
	/** A half-typed number is not a width yet, so it counts when the person is done. */
	const typed = (event: Event, use: (value: number) => void, now: number) => {
		const input = event.currentTarget as HTMLInputElement;
		if (Number.isFinite(input.valueAsNumber)) use(input.valueAsNumber);
		else input.value = String(now);
	};
</script>

<PopoverPanel title="Viewport" hasClose>
	{#snippet trigger(props)}
		<Button {...props} variant="ghost" class="font-mono text-xs!" aria-label={label}>
			{text}
			<ChevronDown aria-hidden="true" />
		</Button>
	{/snippet}
	<div class="flex flex-col gap-3 p-4">
		<Caption tracked>
			{view.breakpoint.label}
		</Caption>
		<label class="flex items-center justify-between gap-4 text-muted-foreground">
			Width, px
			<Input
				type="number"
				class="w-45 text-foreground"
				min={WIDTHS[0]}
				max={WIDTHS[1]}
				value={view.width}
				onchange={(event) => typed(event, view.resize, view.width)}
			/>
		</label>
		<label class="flex items-center justify-between gap-4 text-muted-foreground">
			Zoom, %
			<Input
				type="number"
				class="w-45 text-foreground"
				min={ZOOMS[0]! * 100}
				max={ZOOMS.at(-1)! * 100}
				value={percent}
				onchange={(event) => typed(event, (zoom) => view.zoomTo(zoom / 100), percent)}
			/>
		</label>
		<input
			type="range"
			aria-label="Zoom"
			class="w-full accent-primary"
			min={ZOOMS[0]! * 100}
			max={ZOOMS.at(-1)! * 100}
			value={percent}
			oninput={(event) => view.zoomTo(event.currentTarget.valueAsNumber / 100)}
		/>
		<div class="flex gap-1" role="group" aria-label="Zoom levels">
			{#each ZOOMS as zoom (zoom)}
				<Button
					variant="outline"
					size="sm"
					class="flex-1 px-0! aria-pressed:bg-muted"
					aria-pressed={!view.isFit && view.scale === zoom}
					onclick={() => view.zoomTo(zoom)}
				>
					{showZoom(zoom)}
				</Button>
			{/each}
		</div>
		<Button
			variant="outline"
			class="aria-pressed:bg-muted"
			aria-pressed={view.isFit}
			onclick={() => view.zoomTo(undefined)}
		>
			Fit to width
		</Button>
	</div>
</PopoverPanel>
