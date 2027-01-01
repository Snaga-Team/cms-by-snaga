<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { adminPath, PAGES, thingOf, thingsOf } from '../../admin-path.ts';
	import type {
		DeletedList as DeletedAnswer,
		DeletedRow,
	} from '../../server/content/deleted-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import Caption from '../ui/Caption.svelte';
	import Select from '../ui/Select.svelte';
	import DeletedList from './DeletedList.svelte';
	import NotFound from '../NotFound.svelte';
	import NotSetUp from './NotSetUp.svelte';
	import RestoreEntry from './RestoreEntry.svelte';

	let { collection }: { collection: string } = $props();

	const things = $derived(thingsOf(collection));
	let result = $state.raw<ApiResult<DeletedAnswer>>();
	let search = $state('');
	let by = $state('');
	let dialog: RestoreEntry;

	const list = $derived(result?.ok ? result.data : undefined);
	const people = $derived([...new Set(list?.rows.map((row) => row.by))].sort());
	const rows = $derived.by(() => {
		const text = search.trim().toLowerCase();
		return (list?.rows ?? []).filter(
			(row) =>
				(!by || row.by === by) &&
				[row.title, row.address && decodeURI(row.address)].some((value) =>
					value?.toLowerCase().includes(text),
				),
		);
	});

	async function load() {
		result = await api('GET', `collections/${collection}/deleted`);
	}
	void load();

	/** The row with the focused button is gone. */
	async function reload() {
		await load();
		document.getElementById('main')?.focus();
	}

	async function erase({ key, title }: DeletedRow) {
		const answer = await api('DELETE', `collections/${collection}/deleted/${key}`);
		if (answer.ok) toast.success(`“${title}” deleted permanently`);
		else toast.error(`The ${thingOf(collection)} was not deleted`, { description: answer.message });
		await reload();
	}
	const clear = () => (search = by = '');
</script>

{#if result?.status === 404}
	{#if collection === PAGES}<NotSetUp />{:else}<NotFound thing="Collection" />{/if}
{:else}
	<DeletedList
		thing={thingOf(collection)}
		{things}
		context={list?.title ?? collection}
		back="/admin/{adminPath(collection)}"
		{result}
		onretry={load}
		{rows}
		total={list?.rows.length}
		keyOf={(row) => row.key}
		nameOf={(row) => row.title}
		mayAct={(row) => row.mayRestore}
		{search}
		onsearch={(value) => (search = value)}
		narrowed={{ active: !!(search || by), by: 'filters', clear }}
		leading={list?.hasCategories ? 2 : 1}
		width="w-24"
		onrestore={(row) => void dialog.restore(row)}
		onerase={(row) => void erase(row)}
		eraseTitle={(row) => `Delete “${row?.title}” permanently?`}
		eraseDescription="All its translations are removed from the site folder. This cannot be undone."
	>
		{#snippet toolbar()}
			<Select
				class="w-44!"
				aria-label="Deleted by"
				placeholder="Deleted by"
				emptyLabel="Anyone"
				bind:value={by}
				options={people.map((name) => ({ value: name, label: name }))}
			/>
		{/snippet}
		{#snippet head()}
			<th>Title</th>
			{#if list?.hasCategories}<th>Category</th>{/if}
		{/snippet}
		{#snippet cells(row)}
			<td class="w-2/5 max-w-0 min-w-60">
				<p class="truncate font-medium">{row.title}</p>
				{#if list?.hasAddresses}
					<Caption verbatim class="truncate">
						{row.address ? decodeURI(row.address) : 'No address yet'}
					</Caption>
				{/if}
			</td>
			{#if list?.hasCategories}
				<td class="text-muted-foreground">{row.category ?? '—'}</td>
			{/if}
		{/snippet}
	</DeletedList>
{/if}
<RestoreEntry bind:this={dialog} {collection} onrestored={() => void reload()} />
