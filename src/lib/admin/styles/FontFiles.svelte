<!-- Files of a font of the site, each with its weight and style, and what stands in for them. -->
<script lang="ts">
	import FileX from '@lucide/svelte/icons/file-x';
	import X from '@lucide/svelte/icons/x';
	import { tick } from 'svelte';
	import { ANY_CONTAINER, assetTypeNames, fontWeight, isFont } from '../../asset-types.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import { fontFallbacks, isFontWeight, type FontFile, type FontValue } from '../../theme.ts';
	import type { FieldError } from '../api.ts';
	import AssetPreview from '../assets/AssetPreview.svelte';
	import ChooseAssets from '../assets/ChooseAssets.svelte';
	import Button from '../ui/Button.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';

	interface Props {
		font: FontValue;
		/** Descriptions by id. A file that is not here is gone from the library. */
		files: Record<string, AssetRow>;
		seesLibrary: boolean;
		readonly: boolean;
		errors: FieldError[];
		onfiles: (rows: AssetRow[]) => void;
		onset: (font: FontValue) => void;
	}
	let { font, files, seesLibrary, readonly, errors, onfiles, onset }: Props = $props();

	const field = {
		type: 'assets',
		handle: 'font',
		label: 'Files',
		required: false,
		localizable: false,
		container: ANY_CONTAINER,
		folder: '',
		types: assetTypeNames.filter(isFont),
	} as const;
	let choosing = $state(false);
	let group: HTMLElement;

	const problem = $derived(
		errors.find(({ handle }) => handle === 'font' || handle.endsWith('.asset'))?.message,
	);
	/** A weight that is only half typed is not sent. */
	let typed = $state<Record<string, string>>({});

	const ownWeight = ({ asset }: FontFile) => {
		const facts = files[asset]?.font;
		return facts ? fontWeight(facts) : '400';
	};
	function change(asset: string, changes: Partial<FontFile>) {
		onset({
			...font,
			files: font.files.map((one) => {
				if (one.asset !== asset) return one;
				const { weight, style } = { ...one, ...changes };
				// What the file says itself is not written down: another file may take its place.
				return {
					asset,
					...(weight && weight !== ownWeight(one) && { weight }),
					...(style && style !== (files[asset]?.font?.style ?? 'normal') && { style }),
				};
			}),
		});
	}
	/** People write a range as `100–900` too. */
	const readWeight = (text: string) => text.trim().replace(/\s*[–-]\s*|\s+/g, ' ');
	function setWeight(one: FontFile, text: string) {
		typed = { ...typed, [one.asset]: text };
		const weight = readWeight(text);
		if (isFontWeight(weight)) change(one.asset, { weight });
	}
	const weightOf = (one: FontFile) => typed[one.asset] ?? one.weight ?? ownWeight(one);
	const isWrong = (text: string) => !isFontWeight(readWeight(text));
	async function remove(asset: string) {
		onset({ ...font, files: font.files.filter((one) => one.asset !== asset) });
		await tick();
		// The pressed button is gone.
		group.focus();
	}
	function choose(rows: AssetRow[], ids: string[]) {
		onfiles(rows);
		onset({
			...font,
			files: ids.map((id) => font.files.find(({ asset }) => asset === id) ?? { asset: id }),
		});
	}
</script>

<div bind:this={group} role="group" aria-label="Files" tabindex="-1" class="flex flex-col gap-2">
	<p class="font-medium" aria-hidden="true">Files</p>
	{#if font.files.length > 0}
		<ul class="flex flex-col gap-2">
			{#each font.files as one (one.asset)}
				{const file = $derived(files[one.asset])}
				{const name = $derived(file?.name ?? 'Missing file')}
				<li class="border p-3">
					<div class="flex items-center gap-3">
						{#if file}
							<AssetPreview asset={file} variant="thumb" class="size-10 shrink-0" />
						{:else}
							<div
								class="flex size-10 shrink-0 items-center justify-center bg-secondary text-danger-text"
							>
								<FileX class="size-5" aria-hidden="true" />
							</div>
						{/if}
						<p
							class={['min-w-0 flex-1 truncate font-medium', !file && 'text-danger-text']}
							title={name}
						>
							{name}
						</p>
						{#if !readonly}
							<Button
								variant="ghost"
								size="icon-sm"
								aria-label="Remove {name}"
								onclick={() => void remove(one.asset)}
							>
								<X aria-hidden="true" />
							</Button>
						{/if}
					</div>
					{#if file}
						<div class="mt-3 grid grid-cols-2 gap-3">
							<Field
								id="font-weight-{one.asset}"
								label="Weight"
								error={isWrong(weightOf(one)) ? 'Use 400, or 100 900' : undefined}
							>
								{#snippet children(control)}
									<Input
										{...control}
										{readonly}
										autocomplete="off"
										bind:value={() => weightOf(one), (next) => setWeight(one, String(next))}
									/>
								{/snippet}
							</Field>
							<Field id="font-style-{one.asset}" label="Style">
								{#snippet children(control)}
									<Select
										{...control}
										class="w-full"
										disabled={readonly}
										value={one.style ?? file.font?.style ?? 'normal'}
										options={[
											{ value: 'normal', label: 'Regular' },
											{ value: 'italic', label: 'Italic' },
										]}
										onchange={(style) => change(one.asset, { style: style as FontFile['style'] })}
									/>
								{/snippet}
							</Field>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
	{#if problem}<p class="text-danger-text" role="alert">{problem}</p>{/if}
	{#if !readonly && seesLibrary}
		<Button variant="outline" size="sm" class="self-start" onclick={() => (choosing = true)}>
			{font.files.length > 0 ? 'Edit files' : 'Choose files'}
		</Button>
	{:else if !readonly}
		<p class="text-muted-foreground">Your role does not see Assets, so it cannot choose files.</p>
	{/if}
</div>
<Field id="font-fallback" label="Fallback" hint="Shown until the font has come.">
	{#snippet children(control)}
		<Select
			{...control}
			disabled={readonly}
			value={font.fallback}
			options={fontFallbacks.map((value) => ({ value, label: value }))}
			onchange={(fallback) => onset({ ...font, fallback: fallback as FontValue['fallback'] })}
		/>
	{/snippet}
</Field>
{#if choosing}
	<ChooseAssets
		bind:open={choosing}
		field={{ ...field, types: [...field.types] }}
		title="Choose font files"
		chosen={font.files.map(({ asset }) => asset)}
		{files}
		onchoose={choose}
	/>
{/if}
