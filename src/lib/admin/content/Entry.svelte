<script lang="ts">
	import { PAGES } from '../../admin-path.ts';
	import type { EntryView } from '../../server/content/content-types.ts';
	import type { SignedInData } from '../../server/handle.ts';
	import { api, type ApiResult } from '../api.ts';
	import Shell from '../Shell.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import type { DeletedRow } from '../../server/content/deleted-types.ts';
	import DeletedEntry from './DeletedEntry.svelte';
	import EntryForm from './EntryForm.svelte';
	import NotFound from '../NotFound.svelte';

	interface Props {
		data: SignedInData;
		collection: string;
		entry: string;
		locale: string | null;
	}
	let { data, collection, entry, locale }: Props = $props();

	const path = $derived(`collections/${collection}/entries/${entry}` as const);
	let result = $state.raw<ApiResult<EntryView>>();

	let deleted = $state.raw<DeletedRow>();

	async function load() {
		result = undefined;
		deleted = undefined;
		const next = await api(
			'GET',
			locale === null ? path : `${path}?${new URLSearchParams({ locale })}`,
		);
		if (next.status === 404) {
			const found = await api('GET', `collections/${collection}/deleted/${entry}`);
			if (found.ok) deleted = found.data;
		}
		result = next;
	}
	void load();
</script>

{#if !result}
	<div class="h-(--screen) bg-page pt-22" role="status" aria-label="Loading the entry">
		<div class="mx-auto flex max-w-250 flex-col gap-6 bg-card p-8">
			<Skeleton class="w-80" />
			{#each { length: 4 } as _, index (index)}<Skeleton class="h-10 w-full" />{/each}
		</div>
	</div>
{:else if result.ok}
	<EntryForm view={result.data} {path} onreload={load} />
{:else}
	<Shell {data}>
		{#if deleted}
			<DeletedEntry {collection} row={deleted} onrestored={() => void load()} />
		{:else if result.status === 404}
			<NotFound thing={collection === PAGES ? 'Page' : 'Entry'} />
		{:else}
			<TableState title="Unable to load the entry" message={result.message} onretry={load} />
		{/if}
	</Shell>
{/if}
