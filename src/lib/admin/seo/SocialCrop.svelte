<script lang="ts">
	import {
		placeCrop,
		shownSize,
		SOCIAL_RATIO,
		SOCIAL_SIZE,
		socialCrop,
		type PlaceCrop,
	} from '../../image-edit.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import CropFrame from '../assets/CropFrame.svelte';
	import { initially } from '../initially.ts';

	/** The part of a picture for one place. The file and its other places stay as they are. */
	interface Props {
		open: boolean;
		/** One with a known size. */
		file: AssetRow;
		crop: PlaceCrop | undefined;
		onapply: (crop: PlaceCrop | undefined) => void;
	}
	let { open = $bindable(), file, crop, onapply }: Props = $props();
	const id = $props.id();

	// The dialog is made anew each time it opens.
	const size = initially(() => shownSize(file)!);
	const focus = initially(() => file.edit?.focus ?? { x: 50, y: 50 });
	let place = $state.raw(initially(() => crop));
	const frame = $derived(socialCrop(size, focus, place));
	/** Kept so that the choice can go there and back. */
	let former = initially(() => crop);
	function set(next: PlaceCrop | undefined) {
		if (place) former = place;
		place = next;
	}
</script>

<Dialog
	bind:open
	title="Adjust crop"
	description="Only for this place. {file.name} and its other uses stay as they are."
	class="max-w-160"
>
	<div class="flex flex-col gap-4">
		<div class="bg-neutral-950">
			<CropFrame
				src="/admin/api/assets/previews/{file.look}/web"
				{size}
				crop={frame}
				ratio={SOCIAL_RATIO}
				oncrop={(next) => set(placeCrop(next, size))}
				height={22}
			/>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<Badge>{SOCIAL_SIZE.width} × {SOCIAL_SIZE.height} · 1.91:1</Badge>
			{#if frame.width < SOCIAL_SIZE.width}
				<p class="text-warning-text" role="status">
					Only {frame.width} × {frame.height} px. The image may look soft.
				</p>
			{/if}
		</div>
		<Field id="{id}-focus" label="Focus">
			{#snippet children(control)}
				<Select
					{...control}
					options={[
						{ value: 'file', label: `From Assets · ${focus.x}%, ${focus.y}%` },
						{ value: 'own', label: 'Custom' },
					]}
					bind:value={
						() => (place ? 'own' : 'file'),
						(next) => set(next === 'own' ? (former ?? placeCrop(frame, size)) : undefined)
					}
				/>
			{/snippet}
		</Field>
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button variant="outline" disabled={!place} onclick={() => set(undefined)}>Reset</Button>
		<Button
			onclick={() => {
				onapply(place);
				open = false;
			}}
		>
			Apply crop
		</Button>
	{/snippet}
</Dialog>
