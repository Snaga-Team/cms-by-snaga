<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { untrack } from 'svelte';
	import {
		ANY_CONTAINER,
		assetProblem,
		assetTypes,
		formatSize,
		listTypes,
	} from '../../asset-types.ts';
	import type { AssetList, AssetRow } from '../../server/assets/assets-types.ts';
	import type { Field as FieldDefinition } from '../../server/blueprints/blueprint-schema.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Empty from '../ui/Empty.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import { uploads } from './uploads.svelte.ts';
	import AssetPreview from './AssetPreview.svelte';
	import UploadAssets from './UploadAssets.svelte';
	import { initially } from '../initially.ts';

	interface Props {
		open: boolean;
		field: Extract<FieldDefinition, { type: 'assets' }>;
		title: string;
		/** Ids in the field now. */
		chosen: string[];
		files: Record<string, AssetRow>;
		/** Gets the chosen ids in their order, and descriptions of the files seen here. */
		onchoose: (rows: AssetRow[], ids: string[]) => void;
	}
	let { open = $bindable(), field, title, chosen, files, onchoose }: Props = $props();

	const single = $derived(field.max === 1);
	// The dialog is made anew each time it opens.
	let picked = $state<string[]>(initially(() => [...chosen]));
	let folder = $state(initially(() => field.folder));
	/** A field that takes files from anywhere: the person chooses where to look. */
	const isAnywhere = $derived(field.container === ANY_CONTAINER);
	let place = $state(
		initially(() =>
			isAnywhere ? ((chosen[0] && files[chosen[0]]?.container) ?? '') : field.container,
		),
	);
	let typed = $state('');
	let search = $state('');
	let pages = $state(1);

	let result = $state.raw<ApiResult<AssetList>>();
	let rows = $state.raw<AssetRow[]>([]);
	/** Everything shown here, also under an earlier filter. */
	let seen = $state.raw<Record<string, AssetRow>>({});
	let busy = $state(false);
	let notice = $state('');
	let latest = 0;

	const library = $derived(result?.ok ? result.data : undefined);
	const container = $derived(library?.container);
	const types = $derived(
		(field.types ?? container?.types ?? []).filter((type) => container?.types.includes(type)),
	);
	const inField = (path: string) => !field.folder || `${path}/`.startsWith(`${field.folder}/`);
	const folderOptions = $derived(
		(library?.folders ?? [])
			.filter(inField)
			.map((path) => ({ value: path, label: path.replaceAll('/', ' / ') })),
	);
	const containerOptions = $derived(
		(library?.containers ?? [])
			.filter((one) => !field.types || one.types.some((type) => field.types!.includes(type)))
			.map(({ handle, title }) => ({ value: handle, label: title })),
	);
	const nameOf = (id: string) => (seen[id] ?? files[id])?.name;
	const current = $derived(single && picked[0] ? (seen[picked[0]] ?? files[picked[0]]) : undefined);
	const full = $derived(!single && field.max !== undefined && picked.length >= field.max);

	function remember(found: AssetRow[]) {
		seen = { ...seen, ...Object.fromEntries(found.map((row) => [row.id, row])) };
	}

	/** Loads the pages up to `pages`, so nothing is lost or shown twice after an upload. */
	async function load(filters: Record<string, string>, upTo: number) {
		const request = ++latest;
		busy = true;
		const found: AssetRow[] = [];
		let next: ApiResult<AssetList> | undefined;
		for (let page = 1; page <= upTo; page++) {
			const query = new URLSearchParams({ ...filters, page: String(page) });
			next = await api('GET', `assets?${query}`);
			// A slow answer to an earlier filter must not replace a newer one.
			if (request !== latest) return;
			if (!next.ok) break;
			found.push(...next.data.rows);
			if (page >= next.data.pages) break;
		}
		result = next;
		if (next?.ok) {
			rows = found;
			remember(found);
		}
		busy = false;
	}
	const reload = () =>
		load({ container: place, folder, search, type: field.types?.join(',') ?? '' }, pages);
	$effect(() => {
		void changes.assets;
		void reload();
	});

	let typing: ReturnType<typeof setTimeout> | undefined;
	function onsearch(value: string) {
		typed = value;
		clearTimeout(typing);
		typing = setTimeout(() => {
			pages = 1;
			search = value.trim();
		}, 250);
	}
	$effect(() => () => clearTimeout(typing));

	function toggle({ id }: AssetRow) {
		notice = '';
		if (single) picked = [id];
		else if (picked.includes(id)) picked = picked.filter((other) => other !== id);
		else if (!full) picked = [...picked, id];
	}

	/** Uploaded files are chosen at once, if the field takes them. */
	const handled = new Set(untrack(() => uploads.ready.map(({ id }) => id)));
	$effect(() => {
		for (const { id, asset } of uploads.ready) {
			if (!asset || handled.has(id)) continue;
			handled.add(id);
			untrack(() => take({ ...asset }));
		}
	});
	function take(asset: AssetRow) {
		remember([asset]);
		const problem = assetProblem(field, asset);
		if (problem) notice = `${asset.name} was not chosen: it ${problem}.`;
		else if (picked.includes(asset.id)) return;
		else if (full) notice = `${asset.name} was not chosen: the field takes ${field.max} files.`;
		else picked = single ? [asset.id] : [...picked, asset.id];
	}
</script>

<Dialog
	bind:open
	{title}
	description={container && types.length > 0
		? `${container.title} / ${listTypes(types)}`
		: undefined}
	class="max-w-160"
>
	{#if result?.status === 404 && folder === field.folder && !isAnywhere}
		<Empty
			title="The place for these files does not exist"
			text="The blueprint names {[field.container, field.folder].filter(Boolean).join(' / ')}."
		/>
	{:else if library && isAnywhere && field.types && containerOptions.length === 0}
		<Empty
			title="No container takes {listTypes(field.types)}"
			text="Allow this type in a container of Assets, or create one for it. Then come back here."
		/>
	{:else}
		<div class="flex flex-col gap-4">
			<div class="grid gap-3 sm:grid-cols-2">
				<Field id="choose-search" label="Search">
					{#snippet children(control)}
						<Input
							{...control}
							type="search"
							class="w-full"
							data-autofocus
							autocomplete="off"
							bind:value={() => typed, onsearch}
						/>
					{/snippet}
				</Field>
				{#if isAnywhere && containerOptions.length > 1}
					<Field id="choose-container" label="Container">
						{#snippet children(control)}
							<Select
								{...control}
								class="w-full"
								bind:value={
									() => container?.handle ?? '',
									(next) => {
										pages = 1;
										folder = '';
										place = next;
									}
								}
								options={containerOptions}
							/>
						{/snippet}
					</Field>
				{/if}
				<Field id="choose-folder" label="Folder">
					{#snippet children(control)}
						<Select
							{...control}
							class="w-full"
							bind:value={
								() => folder,
								(next) => {
									pages = 1;
									folder = next;
								}
							}
							options={folderOptions}
							placeholder="All folders"
							emptyLabel={field.folder ? undefined : 'All folders'}
						/>
					{/snippet}
				</Field>
			</div>
			{#if notice}<Alert variant="warning">{notice}</Alert>{/if}

			{#if result && !result.ok}
				<TableState title="Unable to load files" message={result.message} onretry={reload} />
			{:else if library && rows.length === 0}
				<div class="border">
					<Empty
						title={search ? 'No matching files' : 'No files here yet'}
						text={search ? 'Try another name or folder.' : 'Upload the first one.'}
					/>
				</div>
			{:else}
				<ul
					aria-label="Files"
					aria-busy={busy}
					class="grid max-h-80 grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-3 overflow-y-auto p-1"
				>
					{#if !library}
						{#each { length: 4 } as _, index (index)}
							<li><Skeleton class="h-32 w-full" /></li>
						{/each}
					{/if}
					{#each rows as row (row.id)}
						{const place = $derived(picked.indexOf(row.id))}
						<li>
							<button
								type="button"
								aria-pressed={place >= 0}
								title={row.name}
								disabled={full && place < 0}
								onclick={() => toggle(row)}
								class="relative flex w-full cursor-pointer flex-col border text-left hover:bg-muted disabled:cursor-default disabled:opacity-50 aria-pressed:border-primary aria-pressed:bg-secondary"
							>
								<AssetPreview asset={row} variant="thumb" class="h-24 w-full" />
								<span class="w-full truncate p-2 text-xs font-medium">{row.name}</span>
								{#if place >= 0}
									<span
										aria-hidden="true"
										class="absolute top-0 right-0 flex h-6 min-w-6 items-center justify-center bg-primary px-1 text-xs font-medium text-primary-foreground"
									>
										{#if single}<Check class="size-4" />{:else}{place + 1}{/if}
									</span>
								{/if}
							</button>
						</li>
					{/each}
				</ul>
				{#if library && rows.length < library.total}
					<Button variant="outline" size="sm" disabled={busy} onclick={() => pages++}>
						Show more
					</Button>
				{/if}
			{/if}

			{#if current}
				<div class="flex items-center gap-3 border p-3">
					<AssetPreview asset={current} variant="thumb" class="size-10 shrink-0" />
					<div class="min-w-0">
						<p class="truncate font-medium">{current.name}</p>
						<p class="text-xs text-muted-foreground">
							Selected / {assetTypes[current.type].label} / {formatSize(current.size)}
						</p>
					</div>
				</div>
			{:else if !single}
				<p class="text-muted-foreground" role="status">
					{count(picked.length, 'file')} selected{field.max ? ` of ${field.max}` : ''}
				</p>
			{/if}
		</div>
	{/if}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		{#if library?.mayManage && container}
			<Button
				variant="outline"
				onclick={() => uploads.open({ ...container, types }, folder)}
				disabled={types.length === 0}
			>
				Upload
			</Button>
		{/if}
		<Button
			disabled={single ? picked.length === 0 : picked.join() === chosen.join()}
			onclick={() => {
				onchoose(Object.values(seen), picked);
				open = false;
			}}
		>
			{single ? `Use ${(picked[0] && nameOf(picked[0])) ?? 'file'}` : 'Use selected'}
		</Button>
	{/snippet}
</Dialog>
{#if library?.mayManage}
	<UploadAssets containers={library.containers} within={field.folder} />
{/if}
