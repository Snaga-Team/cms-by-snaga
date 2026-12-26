<script lang="ts" module>
	const toolClass =
		'inline-flex h-8 cursor-pointer items-center gap-2 px-2 font-medium hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-neutral-800';
</script>

<script lang="ts">
	import CropIcon from '@lucide/svelte/icons/crop';
	import Focus from '@lucide/svelte/icons/focus';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import { toast } from 'svelte-sonner';
	import { formatSize } from '../../asset-types.ts';
	import {
		fitRatio,
		fitSize,
		heightFor,
		imageFormats,
		plainEdit,
		sameEdit,
		withCrop,
		type Crop,
		type ImageEdit,
		type ImageFormat,
	} from '../../image-edit.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import type { Uses } from '../../server/assets/uses.ts';
	import { api } from '../api.ts';
	import { impactOf } from './asset-impact.ts';
	import { changes } from '../changes.svelte.ts';
	import { arrowsBy, dragBy } from './crop-stage.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import type { AssetChange } from './AssetUses.svelte';
	import CropFrame from './CropFrame.svelte';
	import { initially } from '../initially.ts';

	interface Props {
		open: boolean;
		asset: AssetRow;
		/** Opens the list of places over this window. */
		review: (change: AssetChange) => void;
	}
	let { open = $bindable(), asset, review }: Props = $props();

	// The dialog is made anew each time it opens. Only pictures with a known size open it.
	const original = initially(() => ({ width: asset.width!, height: asset.height! }));
	const plain = plainEdit(original);
	/** As it was when the person opened the window. */
	const saved = initially(() => asset.edit ?? plain);
	const path = $derived(`assets/${asset.container}/files/${asset.id}` as const);

	let edit = $state.raw<ImageEdit>(saved);
	let mode = $state<'crop' | 'focus'>('crop');
	let busy = $state(false);
	let error = $state('');

	const ratios = [
		{ value: 'free', label: 'Free', ratio: undefined },
		{ value: 'original', label: 'Original', ratio: original.width / original.height },
		{ value: '1:1', label: '1 : 1', ratio: 1 },
		{ value: '4:3', label: '4 : 3', ratio: 4 / 3 },
		{ value: '3:2', label: '3 : 2', ratio: 3 / 2 },
		{ value: '16:9', label: '16 : 9', ratio: 16 / 9 },
		{ value: '4:5', label: '4 : 5', ratio: 4 / 5 },
		{ value: '9:16', label: '9 : 16', ratio: 9 / 16 },
	];
	const ratioOf = ({ width, height }: Crop) =>
		ratios.find(({ ratio }) => ratio && Math.abs(height - width / ratio) <= 1)?.value ?? 'free';
	let ratioName = $state(ratioOf(saved.crop));
	const ratio = $derived(ratios.find(({ value }) => value === ratioName)?.ratio);

	const crop = $derived(edit.crop);
	const largest = $derived(fitSize(crop));
	const height = $derived(heightFor(crop, edit.width));
	const changed = $derived(!sameEdit(edit, saved));

	function setCrop(next: Crop) {
		edit = withCrop(edit, next);
	}
	function chooseRatio(name: string) {
		const next = ratios.find(({ value }) => value === name)?.ratio;
		if (next) setCrop(fitRatio(crop, next, original));
	}
	function reset() {
		edit = plain;
		ratioName = 'original';
	}

	const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
	const setFocus = (x: number, y: number) =>
		(edit = {
			...edit,
			focus: { x: clamp(Math.round(x), 0, 100), y: clamp(Math.round(y), 0, 100) },
		});

	/** Pixels of the original in one of the screen. */
	const scaleOf = (stage: HTMLElement) => original.width / stage.getBoundingClientRect().width;
	function placeFocus(event: PointerEvent, stage: HTMLElement) {
		const box = stage.getBoundingClientRect();
		const scale = scaleOf(stage);
		const x = (((event.clientX - box.left) * scale - crop.x) / crop.width) * 100;
		const y = (((event.clientY - box.top) * scale - crop.y) / crop.height) * 100;
		setFocus(x, y);
		dragBy(event, scale, (dx, dy) =>
			setFocus(x + (dx / crop.width) * 100, y + (dy / crop.height) * 100),
		);
	}

	/** The number being typed: the other fields follow it, but it is not corrected under the hand. */
	let typing = $state.raw<{ name: string; text: string }>();

	/** The result as the site would get it. It belongs to `edit` only while they are the same. */
	let output = $state.raw<{ edit: ImageEdit; src: string; size: number }>();
	let failure = $state('');
	let attempt = $state(0);
	const ready = $derived(output?.edit === edit ? output : undefined);
	$effect(() => {
		void attempt;
		const wanted = edit;
		const request = new AbortController();
		failure = '';
		const timer = setTimeout(async () => {
			try {
				const response = await fetch(`/admin/api/${path}/render`, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ edit: wanted }),
					signal: request.signal,
				});
				if (!response.ok) throw new Error(String(response.status));
				const image = await response.blob();
				if (request.signal.aborted) return;
				output = { edit: wanted, src: URL.createObjectURL(image), size: image.size };
			} catch {
				if (!request.signal.aborted) failure = 'The result could not be made.';
			}
		}, 400);
		return () => {
			clearTimeout(timer);
			request.abort();
		};
	});
	$effect(() => {
		const src = output?.src;
		return () => {
			if (src) URL.revokeObjectURL(src);
		};
	});

	let view = $state.raw<Uses>();
	$effect(() => {
		void changes.assets;
		void api('GET', `${path}/uses`).then((result) => {
			if (result.ok) view = result.data;
		});
	});
	const impact = $derived(impactOf(view?.uses ?? []));

	async function saveCopy() {
		if (busy) return;
		busy = true;
		error = '';
		const result = await api('POST', `${path}/copy`, { edit });
		busy = false;
		if (!result.ok) {
			error = result.message;
			return;
		}
		open = false;
		toast.success(`Saved as ${result.data.name}`, {
			description: `${asset.name} stays as it is.`,
		});
		changes.assets++;
	}

	function apply() {
		if (!ready) return;
		const wanted = edit;
		const { name } = asset;
		review({
			title: `Apply changes to ${name}?`,
			src: ready.src,
			details: [
				`${wanted.width} × ${heightFor(wanted.crop, wanted.width)} px`,
				imageFormats[wanted.format],
				`Focus ${wanted.focus.x}%, ${wanted.focus.y}%`,
			].join(' / '),
			receives: 'the new picture',
			action: 'Apply',
			send: (seen) => api('PUT', `${path}/edit`, { edit: wanted, seen }),
			ondone: () => {
				open = false;
				toast.success(`${name} updated`, {
					description: 'The former look is in Version history.',
				});
			},
		});
	}
</script>

<Dialog
	bind:open={() => open, (next) => !busy && (open = next)}
	title="Edit {asset.name}"
	class="max-w-276"
>
	<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_23rem]">
		<div class="min-w-0 bg-neutral-950">
			<div class="flex flex-wrap items-center gap-1 p-2 text-neutral-50">
				{@render tool('crop', 'Crop', CropIcon)}
				{@render tool('focus', 'Focus', Focus)}
				<button type="button" class={toolClass} onclick={reset}>
					<RotateCcw class="size-4" aria-hidden="true" /> Reset
				</button>
				<p class="ml-auto px-2">
					Original · {original.width} × {original.height} px · {formatSize(asset.size)}
				</p>
			</div>
			<CropFrame
				src="/admin/api/assets/previews/{asset.hash}/web"
				size={original}
				{crop}
				{ratio}
				oncrop={setCrop}
				onpress={mode === 'focus' ? placeFocus : undefined}
			>
				{#snippet children(stage)}
					<!-- A round mark needs a circle: the style has no rounded corners. -->
					<button
						type="button"
						class={[
							'absolute size-6 -translate-1/2 focus-visible:outline-2 focus-visible:outline-ring',
							mode === 'focus' ? 'cursor-move' : 'pointer-events-none',
						]}
						style:left="{edit.focus.x}%"
						style:top="{edit.focus.y}%"
						aria-label="Focus point, {edit.focus.x}%, {edit.focus.y}%. Arrow keys move it."
						onpointerdown={(event) => stage && placeFocus(event, stage)}
						onkeydown={(event) =>
							arrowsBy(event, 1, (dx, dy) => setFocus(edit.focus.x + dx, edit.focus.y + dy))}
					>
						<svg viewBox="0 0 24 24" class="size-full" aria-hidden="true">
							<circle cx="12" cy="12" r="9" class="fill-primary stroke-white" stroke-width="3" />
						</svg>
					</button>
				{/snippet}
			</CropFrame>
		</div>

		<div class="flex flex-col gap-4">
			<Field id="edit-ratio" label="Crop ratio">
				{#snippet children(control)}
					<Select {...control} bind:value={ratioName} options={ratios} onchange={chooseRatio} />
				{/snippet}
			</Field>
			<div class="grid grid-cols-2 gap-x-3 gap-y-4">
				{@render number('width', 'Width · px', edit.width, 1, largest.width, (width) => {
					edit = { ...edit, width };
				})}
				{@render number('height', 'Height · px', height, 1, largest.height, (next) => {
					const width = Math.round((next * crop.width) / crop.height);
					edit = { ...edit, width: clamp(width, 1, largest.width) };
				})}
				{@render number('focus-x', 'Focus X · %', edit.focus.x, 0, 100, (x) =>
					setFocus(x, edit.focus.y),
				)}
				{@render number('focus-y', 'Focus Y · %', edit.focus.y, 0, 100, (y) =>
					setFocus(edit.focus.x, y),
				)}
				<Field id="edit-format" label="Format">
					{#snippet children(control)}
						<Select
							{...control}
							options={Object.entries(imageFormats).map(([value, label]) => ({ value, label }))}
							bind:value={
								() => edit.format, (format) => (edit = { ...edit, format: format as ImageFormat })
							}
						/>
					{/snippet}
				</Field>
				{@render number('quality', 'Quality · %', edit.quality, 1, 100, (quality) => {
					edit = { ...edit, quality };
				})}
			</div>
			{#if asset.type === 'gif' && edit.format === 'avif'}
				<Alert variant="warning">AVIF keeps only the first frame of an animation.</Alert>
			{/if}
			{#if view?.restricted}
				<Alert variant="warning" title="Some uses are restricted">
					You cannot change this file. Save the result as a new asset instead.
				</Alert>
			{:else if view && view.uses.length > 0}
				<Alert variant="warning" title="{count(view.uses.length, 'use')} will change">
					{impact.live.length > 0
						? `Includes ${impact.liveNames} on the live site.`
						: 'Only drafts.'}
					Your original stays available.
				</Alert>
			{/if}
			{#if failure}
				<Alert>
					{failure}
					<button type="button" class="cursor-pointer underline" onclick={() => attempt++}>
						Try again
					</button>
				</Alert>
			{/if}
			{#if error}<Alert>{error}</Alert>{/if}
		</div>
	</div>
	{#snippet footer()}
		<p class="mr-auto self-center text-muted-foreground" role="status">
			Estimated output / {ready ? formatSize(ready.size) : failure ? 'unknown' : '…'}
		</p>
		<Button variant="outline" disabled={busy} onclick={() => (open = false)}>Cancel</Button>
		<Button variant="outline" disabled={busy} onclick={saveCopy}>Save as new asset</Button>
		<Button disabled={busy || !changed || !ready || !view || !!view.restricted} onclick={apply}>
			Review changes
		</Button>
	{/snippet}
</Dialog>

{#snippet tool(value: typeof mode, label: string, Icon: typeof CropIcon)}
	<button
		type="button"
		class={toolClass}
		aria-pressed={mode === value}
		onclick={() => (mode = value)}
	>
		<Icon class="size-4" aria-hidden="true" />
		{label}
	</button>
{/snippet}

{#snippet number(
	name: string,
	label: string,
	value: number,
	min: number,
	max: number,
	set: (value: number) => void,
)}
	<Field id="edit-{name}" {label}>
		{#snippet children(control)}
			<Input
				{...control}
				inputmode="numeric"
				autocomplete="off"
				value={typing?.name === name ? typing.text : String(value)}
				oninput={(event) => {
					const text = event.currentTarget.value;
					typing = { name, text };
					const next = Number(text);
					if (/^\d+$/.test(text) && next >= min && next <= max) set(next);
				}}
				onchange={(event) => {
					const text = event.currentTarget.value;
					if (/^\d+$/.test(text)) set(clamp(Number(text), min, max));
				}}
				onblur={() => (typing = undefined)}
			/>
		{/snippet}
	</Field>
{/snippet}
