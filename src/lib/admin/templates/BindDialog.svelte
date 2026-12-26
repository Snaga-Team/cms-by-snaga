<script lang="ts">
	import File from '@lucide/svelte/icons/file';
	import Lock from '@lucide/svelte/icons/lock';
	import Type from '@lucide/svelte/icons/type';
	import type { Component } from 'svelte';
	import { ANY_CONTAINER } from '../../asset-types.ts';
	import type { FileText, Source } from '../../bindings.ts';
	import { infoOf } from '../../field-types.ts';
	import { same } from '../../merge.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import type { Field } from '../../server/blueprints/blueprint-schema.ts';
	import { iconOf } from '../blueprints/field-icons.ts';
	import { textNames, type CardPlace, type Choice, type Sources } from './sources.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Input from '../ui/Input.svelte';
	import ChooseAssets from '../assets/ChooseAssets.svelte';

	/** The parent makes a new one for every property. */
	interface Props {
		open: boolean;
		prop: Field;
		current: Source | undefined;
		sources: Sources;
		card: CardPlace;
		files: Record<string, AssetRow>;
		seesLibrary: boolean;
		onfiles: (rows: AssetRow[]) => void;
		/** Undefined: its own value. */
		onchoose: (source: Source | undefined) => void;
	}
	let {
		open = $bindable(),
		prop,
		current,
		sources,
		card,
		files,
		seesLibrary,
		onfiles,
		onchoose,
	}: Props = $props();

	let query = $state('');
	const wanted = $derived(query.trim().toLowerCase());
	const matching = (choices: Choice[], set = '') =>
		choices.filter(({ label }) => `${set} ${label}`.toLowerCase().includes(wanted));
	const list = $derived(sources.itemChoices(prop, card));
	const items = $derived(list ? matching(list.choices, list.title) : []);
	const entry = $derived(matching(sources.entryChoices(prop)));
	const globals = $derived(
		sources
			.globalChoices(prop)
			.map((set) => ({ ...set, choices: matching(set.choices, set.title) }))
			.filter(({ choices }) => choices.length > 0),
	);
	/** `text` undefined: the file itself. */
	const assets = $derived(
		(seesLibrary ? sources.fileChoices(prop) : [])
			.map((text) => ({ text, label: text ? `${textNames[text]} of a file` : 'A file' }))
			.filter(({ label }) => label.toLowerCase().includes(wanted)),
	);
	let choosing = $state.raw<{ text: FileText | undefined }>();

	function choose(source: Source | undefined) {
		onchoose(source);
		open = false;
	}
	const rowClass =
		'flex min-h-9 w-full cursor-pointer items-center gap-3 px-2 py-1 text-left hover:bg-muted aria-pressed:bg-muted disabled:cursor-default disabled:text-muted-foreground disabled:hover:bg-transparent';
</script>

{#snippet row({ source, label, type, refused }: Choice)}
	{const Icon = $derived(refused ? Lock : iconOf(type))}
	<li>
		<button
			type="button"
			class={rowClass}
			disabled={refused !== undefined}
			aria-pressed={same(current, source)}
			onclick={() => choose(source)}
		>
			<Icon class="size-4 shrink-0" aria-hidden="true" />
			<span class="min-w-0">
				{label} · {infoOf(type)?.label ?? type}
				{#if refused}<span class="block text-xs">{refused}</span>{/if}
			</span>
		</button>
	</li>
{/snippet}
{#snippet plain(label: string, Icon: Component, isPressed: boolean, onclick: () => void)}
	<li>
		<button type="button" class={rowClass} aria-pressed={isPressed} {onclick}>
			<Icon class="size-4 shrink-0" aria-hidden="true" />
			{label}
		</button>
	</li>
{/snippet}

<Dialog bind:open title="Bind to data" description="Where {prop.label} takes its value from">
	<div class="flex flex-col gap-4">
		<Input
			type="search"
			class="w-full"
			aria-label="Search fields"
			placeholder="Search fields"
			data-autofocus
			bind:value={query}
		/>
		<div class="flex max-h-96 flex-col gap-4 overflow-y-auto">
			{#if items.length > 0}
				<section aria-labelledby="bind-item">
					<Caption as="h3" tracked id="bind-item" class="px-2">Each entry of {list!.title}</Caption>
					<ul class="mt-1">
						{#each items as choice (JSON.stringify(choice.source))}{@render row(choice)}{/each}
					</ul>
				</section>
			{/if}
			{#if entry.length > 0}
				<section aria-labelledby="bind-entry">
					<Caption as="h3" tracked id="bind-entry" class="px-2">
						{card ? 'This page' : 'Current entry'}
					</Caption>
					<ul class="mt-1">
						{#each entry as choice (JSON.stringify(choice.source))}{@render row(choice)}{/each}
					</ul>
				</section>
			{/if}
			{#each globals as { handle, title, choices } (handle)}
				<section aria-labelledby="bind-{handle}">
					<Caption as="h3" tracked id="bind-{handle}" class="px-2">Globals / {title}</Caption>
					<ul class="mt-1">
						{#each choices as choice (JSON.stringify(choice.source))}{@render row(choice)}{/each}
					</ul>
				</section>
			{/each}
			{#if assets.length > 0}
				<section aria-labelledby="bind-assets">
					<Caption as="h3" tracked id="bind-assets" class="px-2">Assets</Caption>
					<ul class="mt-1">
						{#each assets as { text, label } (label)}
							{const isPressed = $derived(
								current !== undefined && 'file' in current && current.text === text,
							)}
							{@render plain(label, File, isPressed, () => (choosing = { text }))}
						{/each}
					</ul>
				</section>
			{/if}
			{#if !wanted}
				<section aria-labelledby="bind-own">
					<Caption as="h3" tracked id="bind-own" class="px-2">Own value</Caption>
					<ul class="mt-1">
						{@render plain('Static value', Type, current === undefined, () => choose(undefined))}
					</ul>
				</section>
			{:else if items.length + entry.length + globals.length + assets.length === 0}
				<p class="px-2 text-muted-foreground" role="status">No sources match.</p>
			{/if}
		</div>
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
	{/snippet}
</Dialog>

{#if choosing}
	{const { text } = $derived(choosing)}
	<ChooseAssets
		bind:open={() => true, (next) => !next && (choosing = undefined)}
		field={{
			handle: 'source',
			label: 'File',
			type: 'assets',
			container: ANY_CONTAINER,
			folder: '',
			max: 1,
			required: false,
			localizable: true,
		}}
		title="Choose file"
		chosen={current && 'file' in current ? [current.file[0].asset] : []}
		{files}
		onchoose={(rows, ids) => {
			onfiles(rows);
			const [asset] = ids;
			if (asset) choose({ file: [{ asset }], ...(text && { text }) });
		}}
	/>
{/if}
