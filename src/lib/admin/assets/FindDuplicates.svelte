<script lang="ts">
	import { tick } from 'svelte';
	import { formatSize } from '../../asset-types.ts';
	import type { DuplicateRow } from '../../server/assets/asset-images-types.ts';
	import type { Container } from '../../server/assets/asset-schemas.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { count } from '../format.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import AssetPreview from './AssetPreview.svelte';
	import AssetUses from './AssetUses.svelte';

	interface Props {
		open: boolean;
		container: Pick<Container, 'handle' | 'title'>;
		folders: string[];
		mayManage: boolean;
		/** The file was deleted. */
		ongone: (id: string) => void;
	}
	let { open = $bindable(), container, folders, mayManage, ongone }: Props = $props();

	let folder = $state('');
	let result = $state.raw<ApiResult<DuplicateRow[][]>>();
	let latest = 0;
	async function scan() {
		const request = ++latest;
		result = undefined;
		const query = new URLSearchParams({ folder });
		const next = await api('GET', `assets/${container.handle}/duplicates?${query}`);
		if (request === latest) result = next;
	}
	$effect(() => {
		void changes.assets;
		void scan();
	});

	const groups = $derived(result?.ok ? result.data : []);
	/** The newest unused one. The last file of a group is never offered. */
	const extra = $derived(groups.flatMap((rows) => rows.filter((row) => row.unused).slice(-1))[0]);

	let reviewed = $state.raw<DuplicateRow>();
	let uses = $state<AssetUses>();
	async function review() {
		reviewed = extra;
		await tick();
		uses?.open('delete');
	}

	const details = (row: DuplicateRow) =>
		[
			row.folder.replaceAll('/', ' / ') || container.title,
			row.uses > 0 ? count(row.uses, 'use') : row.unused ? 'Unused' : 'In use',
			formatSize(row.size),
		].join(' / ');
</script>

<Dialog
	bind:open
	title="Find duplicates"
	description="Nothing changes until you choose what to do."
>
	<div class="flex flex-col gap-4">
		<Select
			aria-label="Where to look"
			bind:value={folder}
			placeholder="{container.title} · All folders"
			emptyLabel="{container.title} · All folders"
			options={folders.map((value) => ({
				value,
				label: `${container.title} · ${value.replaceAll('/', ' / ')}`,
			}))}
		/>
		{#if !result}
			<div role="status" aria-label="Looking for duplicates"><Skeleton class="h-32 w-full" /></div>
		{:else if !result.ok}
			<TableState title="Unable to look for duplicates" message={result.message} onretry={scan} />
		{:else}
			<Caption role="status">
				{groups.length === 0
					? 'No duplicates'
					: count(
							groups.length,
							groups.every((rows) => rows.length === 2) ? 'duplicate pair' : 'group',
						)}
			</Caption>
			{#each groups as rows (rows[0]!.id)}
				<ul class="flex flex-col gap-2">
					{#each rows as row (row.id)}
						<li class="flex items-center gap-3 border p-3">
							<AssetPreview asset={row} variant="thumb" class="size-10 shrink-0" />
							<div class="min-w-0">
								<p class="font-medium wrap-anywhere">{row.name}</p>
								<p class="text-xs text-muted-foreground">{details(row)}</p>
							</div>
						</li>
					{/each}
				</ul>
			{/each}
		{/if}
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Close</Button>
		<Button variant="outline" disabled={!result} onclick={scan}>Scan again</Button>
		{#if mayManage && extra}
			<Button onclick={review}>Review unused copy</Button>
		{/if}
	{/snippet}
</Dialog>
{#if reviewed}
	<AssetUses bind:this={uses} asset={reviewed} {mayManage} ongone={() => ongone(reviewed!.id)} />
{/if}
