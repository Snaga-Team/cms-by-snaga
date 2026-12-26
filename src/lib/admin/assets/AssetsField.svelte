<script lang="ts">
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ImageOff from '@lucide/svelte/icons/image-off';
	import X from '@lucide/svelte/icons/x';
	import { tick } from 'svelte';
	import {
		assetProblem,
		assetTypes,
		assetUses,
		defaultAlt,
		formatSize,
		isImage,
		type AssetUse,
	} from '../../asset-types.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import type { Field as FieldDefinition } from '../../server/blueprints/blueprint-schema.ts';
	import { count } from '../format.ts';
	import { same } from '../../merge.ts';
	import Button from '../ui/Button.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import AssetPreview from './AssetPreview.svelte';
	import ChooseAssets from './ChooseAssets.svelte';

	interface Props {
		field: Extract<FieldDefinition, { type: 'assets' }>;
		value: unknown;
		/** What is in the file now. */
		saved: unknown;
		/** Descriptions by id. A file that is not here is gone from the library. */
		files: Record<string, AssetRow>;
		locale: string;
		originLocale: string;
		/** The person sees the library. Others can only arrange and remove. */
		seesLibrary: boolean;
		readonly: boolean;
		/** False where nobody reads a description of the image. */
		hasAlt?: boolean;
		/** Tells about files that were chosen. */
		onfiles: (rows: AssetRow[]) => void;
		/** Attributes that link the field to its messages. */
		control: { id: string; 'aria-describedby': string | undefined };
	}
	let {
		field,
		value = $bindable(),
		saved,
		files,
		locale,
		originLocale,
		seesLibrary,
		readonly,
		hasAlt = true,
		onfiles,
		control,
	}: Props = $props();

	const uses = $derived(assetUses(value));
	const single = $derived(field.max === 1);
	const thing = $derived(field.types && !field.types.some(isImage) ? 'file' : 'image');
	const chooseLabel = $derived(
		single
			? `${uses.length > 0 ? 'Change' : 'Choose'} ${thing}`
			: `${uses.length > 0 ? 'Edit' : 'Choose'} ${thing}s`,
	);
	const limits = $derived(
		single
			? ''
			: [field.min && `at least ${field.min}`, field.max && `at most ${field.max}`]
					.filter(Boolean)
					.join(', '),
	);

	let choosing = $state(false);
	let group: HTMLElement;

	function set(next: AssetUse[]) {
		value = next.length > 0 ? next : undefined;
	}
	function setAlt(index: number, alt: string) {
		set(uses.map((use, at) => (at !== index ? use : { asset: use.asset, ...(alt && { alt }) })));
	}
	function move(index: number, by: 1 | -1) {
		const next = [...uses];
		next.splice(index + by, 0, ...next.splice(index, 1));
		set(next);
		void focusMove(index + by, by);
	}
	/** The focus follows the moved file, so the button can be pressed again. */
	async function focusMove(index: number, by: 1 | -1) {
		await tick();
		const atEnd = index === (by === 1 ? uses.length - 1 : 0);
		document.getElementById(`${control.id}-move-${index}-${atEnd ? -by : by}`)?.focus();
	}
	function remove(index: number) {
		set(uses.toSpliced(index, 1));
		// The pressed button is gone.
		group.focus();
	}
	/** Files that stay keep their text. */
	function choose(rows: AssetRow[], ids: string[]) {
		onfiles(rows);
		set(ids.map((id) => uses.find(({ asset }) => asset === id) ?? { asset: id }));
	}

	/** `Replaces studio.jpg`, while the change is not saved. */
	const replaced = $derived.by(() => {
		const [before] = assetUses(saved);
		if (!single || !before || !uses[0] || before.asset === uses[0].asset) return undefined;
		return `Replaces ${files[before.asset]?.name ?? 'a missing file'}`;
	});
</script>

<div
	{...control}
	bind:this={group}
	role="group"
	aria-label={field.label}
	tabindex="-1"
	class="flex flex-col gap-3"
>
	{#if uses.length > 0}
		<ul class="flex flex-col gap-3">
			{#each uses as use, index (index)}
				{const file = $derived(files[use.asset])}
				{const name = $derived(file?.name ?? 'missing file')}
				<li class="border">
					<div class="flex flex-wrap items-center gap-3 p-3">
						{#if file}
							<AssetPreview asset={file} variant="thumb" class="size-10 shrink-0" />
						{:else}
							<div
								class="flex size-10 shrink-0 items-center justify-center bg-warning-subtle text-warning-subtle-foreground"
							>
								<ImageOff class="size-5" aria-hidden="true" />
							</div>
						{/if}
						<div class="min-w-32 flex-1">
							{#if file}
								{const problem = $derived(assetProblem(field, file))}
								<p class="truncate font-medium" title={file.name}>{file.name}</p>
								<p class="text-xs text-muted-foreground">
									{assetTypes[file.type].label} · {formatSize(file.size)}{replaced
										? ` · ${replaced}`
										: ''}
								</p>
								{#if problem}
									<p class="text-xs text-warning-text">This file {problem}</p>
								{/if}
							{:else}
								<p class="font-medium">Missing file</p>
								<p class="text-xs text-muted-foreground">
									It is no longer in the library, and the site leaves it out.
								</p>
							{/if}
						</div>
						{#if !readonly}
							<div class="flex gap-1">
								{#if uses.length > 1}
									<Button
										variant="ghost"
										size="icon-sm"
										id="{control.id}-move-{index}--1"
										aria-label="Move {name} up"
										disabled={index === 0}
										onclick={() => move(index, -1)}
									>
										<ArrowUp aria-hidden="true" />
									</Button>
									<Button
										variant="ghost"
										size="icon-sm"
										id="{control.id}-move-{index}-1"
										aria-label="Move {name} down"
										disabled={index === uses.length - 1}
										onclick={() => move(index, 1)}
									>
										<ArrowDown aria-hidden="true" />
									</Button>
								{/if}
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label="Remove {name}"
									onclick={() => remove(index)}
								>
									<X aria-hidden="true" />
								</Button>
							</div>
						{/if}
					</div>
					{#if hasAlt && file && isImage(file.type)}
						{const fallback = $derived(defaultAlt(file, locale, originLocale))}
						<div class="border-t p-3">
							<Field
								id="{control.id}-alt-{index}"
								label="Alt · This entry only"
								hint={fallback ? `File default: ${fallback}` : 'The file has no text of its own'}
							>
								{#snippet children(alt)}
									<Input
										{...alt}
										bind:value={() => use.alt ?? '', (next) => setAlt(index, next)}
										placeholder={fallback}
										{readonly}
										autocomplete="off"
									/>
								{/snippet}
							</Field>
							{#if use.alt && fallback && !readonly}
								<Button
									variant="outline"
									size="sm"
									class="mt-2"
									onclick={() => {
										setAlt(index, '');
										document.getElementById(`${control.id}-alt-${index}`)?.focus();
									}}
								>
									Reset alt to default
								</Button>
							{/if}
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{:else if readonly}
		<p class="text-muted-foreground">Empty</p>
	{/if}

	{#if !readonly}
		<div class="flex flex-wrap items-center gap-2">
			{#if seesLibrary}
				<Button variant="outline" size="sm" onclick={() => (choosing = true)}>
					{chooseLabel}
				</Button>
			{:else}
				<p class="text-muted-foreground">Your role does not open the library.</p>
			{/if}
			{#if !same(value, saved)}
				<Button
					variant="ghost"
					size="sm"
					aria-label="Undo changes to {field.label}"
					onclick={() => {
						value = saved;
						group.focus();
					}}
				>
					Undo
				</Button>
			{/if}
			{#if !single && (uses.length > 0 || limits)}
				<p class="text-xs text-muted-foreground">
					{[uses.length > 0 && count(uses.length, 'file'), limits].filter(Boolean).join(' · ')}
				</p>
			{/if}
		</div>
	{/if}
</div>

{#if choosing}
	<ChooseAssets
		bind:open={choosing}
		{field}
		title="{single ? 'Choose' : 'Edit'} {field.label.toLowerCase()}"
		chosen={uses.map(({ asset }) => asset)}
		{files}
		onchoose={choose}
	/>
{/if}
