<script lang="ts">
	import ImageOff from '@lucide/svelte/icons/image-off';
	import {
		ANY_CONTAINER,
		assetTypeNames,
		assetUses,
		isImage,
		type AssetUse,
	} from '../../asset-types.ts';
	import { shownSize, SOCIAL_SIZE, socialCrop, type PlaceCrop } from '../../image-edit.ts';
	import { same } from '../../merge.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import ChooseAssets from '../assets/ChooseAssets.svelte';
	import SocialCrop from './SocialCrop.svelte';
	import SocialPicture from './SocialPicture.svelte';

	/**
	 * A picture for social networks. While the place has none of its own, it shows the one that stands
	 * behind it. Its crop belongs to this place only.
	 */
	interface Props {
		label: string;
		value: unknown;
		behind: { file: AssetRow; crop?: PlaceCrop | undefined } | undefined;
		files: Record<string, AssetRow>;
		seesLibrary: boolean;
		readonly: boolean;
		onfiles: (rows: AssetRow[]) => void;
		control: { id: string; 'aria-describedby': string | undefined };
	}
	let {
		label,
		value = $bindable(),
		behind,
		files,
		seesLibrary,
		readonly,
		onfiles,
		control,
	}: Props = $props();

	const field = $derived({
		type: 'assets' as const,
		handle: control.id,
		label,
		required: false,
		localizable: false,
		container: ANY_CONTAINER,
		folder: '',
		max: 1,
		types: assetTypeNames.filter(isImage),
	});
	const own = $derived(assetUses(value)[0]);
	const shown = $derived.by(() => {
		if (!own) return behind;
		const file = files[own.asset];
		return file && { file, crop: own.crop };
	});
	const size = $derived(shown && shownSize(shown.file));
	const part = $derived(size && socialCrop(size, shown!.file.edit?.focus, shown!.crop));
	/** The person has seen the advice about this picture. */
	let kept = $state('');
	const isSoft = $derived(
		!readonly && own !== undefined && part && part.width < SOCIAL_SIZE.width && kept !== own.asset,
	);

	let choosing = $state(false);
	let cropping = $state(false);
	let group: HTMLElement;
	const set = (next: AssetUse[]) => (value = next.length > 0 ? next : undefined);
	function reset() {
		set([]);
		// The button is gone.
		group.focus();
	}
	function crop(next: PlaceCrop | undefined) {
		// The same picture with the same part needs no value of its own.
		if (!shown || same(next, shown.crop)) return;
		const use = own ?? { asset: shown.file.id };
		const { crop: _, ...rest } = use;
		onfiles([shown.file]);
		set([{ ...rest, ...(next && { crop: next }) }]);
	}
</script>

<div
	{...control}
	bind:this={group}
	role="group"
	aria-label={label}
	tabindex="-1"
	class="flex flex-col gap-3"
>
	{#if shown}
		<div class="flex flex-wrap items-center gap-3">
			<SocialPicture file={shown.file} crop={shown.crop} class="w-40 shrink-0" />
			<div class="min-w-32 flex-1">
				<p class="truncate font-medium" title={shown.file.name}>{shown.file.name}</p>
				{#if part}
					<p class="text-xs text-muted-foreground">
						{part.width} × {part.height} px{shown.crop ? ' · Own crop' : ''}
					</p>
				{/if}
			</div>
		</div>
	{:else if own}
		<div class="flex items-center gap-2 text-warning-text">
			<ImageOff class="size-5" aria-hidden="true" />
			<p>Missing file. The site uses the next image.</p>
		</div>
	{:else}
		<p class="text-muted-foreground">No image</p>
	{/if}
	{#if isSoft && part}
		<Alert variant="warning" title="Image may look soft">
			<p>{part.width} × {part.height} px. A larger source is recommended.</p>
			<Button
				variant="outline"
				size="sm"
				class="mt-2"
				onclick={() => {
					kept = own!.asset;
					group.focus();
				}}
			>
				Keep image
			</Button>
		</Alert>
	{/if}
	{#if !readonly}
		<div class="flex flex-wrap items-center gap-2">
			{#if shown && part}
				<Button size="sm" aria-label="Adjust crop of {label}" onclick={() => (cropping = true)}>
					Adjust crop
				</Button>
			{/if}
			{#if seesLibrary}
				<Button
					variant="outline"
					size="sm"
					aria-label="{shown ? 'Replace' : 'Choose'} {label}"
					onclick={() => (choosing = true)}
				>
					{shown ? 'Replace' : 'Choose image'}
				</Button>
			{:else}
				<p class="text-muted-foreground">Your role does not open the library.</p>
			{/if}
			{#if own}
				<Button variant="outline" size="sm" aria-label="Reset {label}" onclick={reset}>
					Reset
				</Button>
			{/if}
		</div>
	{/if}
</div>

{#if choosing}
	<ChooseAssets
		bind:open={choosing}
		{field}
		title="Choose {label.charAt(0) + label.slice(1).toLowerCase()}"
		chosen={own ? [own.asset] : []}
		{files}
		onchoose={(rows, ids) => {
			onfiles(rows);
			set(ids.map((asset) => (asset === own?.asset ? own : { asset })));
		}}
	/>
{/if}
{#if cropping && shown}
	<SocialCrop bind:open={cropping} file={shown.file} crop={shown.crop} onapply={crop} />
{/if}
