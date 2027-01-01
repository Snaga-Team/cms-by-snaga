<script lang="ts">
	import type { ImportView, ReportEntries, ReportState } from '../../server/import/import-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { useFilters } from '../filters.svelte.ts';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import RowLink from '../ui/RowLink.svelte';
	import Select from '../ui/Select.svelte';
	import { entryLink } from './import-names.ts';
	import ReportFooter from './ReportFooter.svelte';

	/** `changed`: another value means that the entries may be different now. */
	let { view, changed }: { view: ImportView; changed: unknown } = $props();

	const filters = useFilters(['search', 'state', 'issue']);
	let result = $state.raw<ApiResult<ReportEntries>>();
	let busy = $state(false);
	let latest = 0;

	async function load(query = filters.query) {
		const request = ++latest;
		busy = true;
		const next = await api('GET', `import/${view.id}/entries?${query}`);
		// A slow answer to an earlier filter must not replace a newer one.
		if (request !== latest) return;
		result = next;
		busy = false;
	}
	$effect(() => {
		void changed;
		void load(filters.query);
	});
	const list = $derived(result?.ok ? result.data : undefined);

	const names: Record<ReportState, string> = {
		ready: 'Ready',
		held: 'Held back',
		attention: 'Needs attention',
		review: 'In review',
		published: 'Published',
	};
	const states = Object.entries(names).map(([value, label]) => ({ value, label }));
</script>

<ResourceList
	label="Imported entries"
	things="entries"
	{result}
	{busy}
	onretry={() => void load()}
	shown={list?.rows.length ?? 0}
	search={filters.typed}
	placeholder="Search entries…"
	onsearch={filters.search}
	columns={3}
	loading={5}
	narrowed={{
		active: filters.active,
		by: 'filters',
		text: 'Try other words or clear the filters.',
		clear: filters.clear,
	}}
	footer={list ? footer : undefined}
>
	{#snippet toolbar()}
		<Select
			class="w-40!"
			aria-label="Result"
			placeholder="All results"
			emptyLabel="All results"
			value={filters.get('state')}
			options={states}
			onchange={(state) => void filters.show({ state })}
		/>
		{#if list && (list.issues.length > 0 || filters.get('issue'))}
			<Select
				class="w-60!"
				aria-label="Issue"
				placeholder="All issues"
				emptyLabel="All issues"
				value={filters.get('issue')}
				options={list.issues.map(({ id, message, column }) => ({
					value: id,
					label: column ? `${message} · ${column}` : message,
				}))}
				onchange={(issue) => void filters.show({ issue })}
			/>
		{/if}
		{#if filters.active}
			<Button variant="ghost" onclick={filters.clear}>Clear filters</Button>
		{/if}
	{/snippet}
	{#snippet head()}
		<th>Entry</th>
		<th>Result</th>
		<th>Issue</th>
	{/snippet}
	{#each list?.rows ?? [] as row (row.entry)}
		<tr class="relative hover:bg-secondary">
			<td class="min-w-48 py-2 break-words !whitespace-normal">
				<RowLink href={entryLink(row.entry, view)} class="font-medium">
					{row.title}
				</RowLink>
				{#if row.address}<Caption as="p" verbatim class="break-all">{row.address}</Caption>{/if}
			</td>
			<td>
				<Badge>{names[row.state]}</Badge>
				{#if row.state === 'held'}
					<Caption as="p">{row.held === 'draft' ? 'Was a draft' : 'Was not public'}</Caption>
				{/if}
			</td>
			<td class="w-1/2 min-w-48 py-2 break-words !whitespace-normal">
				{#each row.issues as issue, index (index)}
					<p>
						{issue.message}{issue.column ? ` · ${issue.column}` : ''}
					</p>
					{#if issue.url}<p class="break-all text-muted-foreground">{issue.url}</p>{/if}
				{:else}
					<span class="text-muted-foreground">—</span>
				{/each}
			</td>
		</tr>
	{/each}
</ResourceList>

{#snippet footer()}
	{#if list}<ReportFooter {list} noun={['entry', 'entries']} link={filters.link} />{/if}
{/snippet}
