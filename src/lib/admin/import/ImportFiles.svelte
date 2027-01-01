<script lang="ts">
	import type { ImportList, ImportRow } from '../../server/import/import-types.ts';
	import type { ApiResult } from '../api.ts';
	import { count, formatAgo } from '../format.ts';
	import Badge from '../ui/Badge.svelte';
	import Caption from '../ui/Caption.svelte';
	import Empty from '../ui/Empty.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import RowLink from '../ui/RowLink.svelte';

	import { collectionsOf } from './import-names.ts';

	/** The imports of the last days, from all sources. */
	interface Props {
		result: ApiResult<ImportList> | undefined;
		onretry: () => void;
	}
	let { result, onretry }: Props = $props();

	let search = $state('');

	const states: Record<ImportRow['state'], string> = {
		checked: 'Not imported yet',
		running: 'Running',
		stopped: 'Stopped',
		done: 'Imported',
		undone: 'Undone',
	};

	const list = $derived(result?.ok ? result.data : undefined);
	const shows = (row: ImportRow) =>
		`${row.file}\n${collectionsOf(row)}`.toLowerCase().includes(search.trim().toLowerCase());
	const rows = $derived(list?.rows.filter(shows) ?? []);
	const locales = $derived(new Set(list?.rows.map(({ locale }) => locale)));
</script>

<ResourceList
	label="Checks and imports"
	things="imports"
	{result}
	{onretry}
	shown={rows.length}
	{search}
	placeholder="Search imports…"
	onsearch={(value) => (search = value)}
	columns={6}
	narrowed={{ active: !!search, clear: () => (search = '') }}
	total={list ? count(rows.length, 'import') : undefined}
>
	{#snippet head()}
		<th>File</th>
		<th>Collection</th>
		<th>Status</th>
		<th>Ready</th>
		<th>With errors</th>
		<th>Checked</th>
	{/snippet}
	{#each rows as row (row.id)}
		<tr class="relative hover:bg-secondary">
			<td class="w-1/3 max-w-80 truncate">
				<RowLink href="/admin/import/{row.id}" class="font-medium">{row.file}</RowLink>
				<Caption>
					{row.source === 'csv' ? 'CSV' : 'WordPress'}{row.by ? ` · ${row.by}` : ''}
				</Caption>
			</td>
			<td>
				{collectionsOf(row)}
				{#if locales.size > 1}<Caption as="span">{row.locale}</Caption>{/if}
			</td>
			<td><Badge>{states[row.state]}</Badge></td>
			<td>{row.counts.ready} of {row.counts.rows}</td>
			<td>{row.counts.errors || '—'}</td>
			<Caption as="td">{formatAgo(row.checked)}</Caption>
		</tr>
	{/each}
	{#snippet empty()}
		<Empty title="No imports yet" text="Checked files stay here for a week, imports for a month." />
	{/snippet}
</ResourceList>
