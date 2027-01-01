<script lang="ts">
	import type {
		WpEntries,
		WpImportView,
		WpResult,
		WpStatus,
	} from '../../server/import/wordpress/wordpress-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { useFilters } from '../filters.svelte.ts';
	import Badge from '../ui/Badge.svelte';
	import Checkbox from '../ui/Checkbox.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Select from '../ui/Select.svelte';
	import type { Choice } from './wordpress-choice.svelte.ts';
	import ReportFooter from './ReportFooter.svelte';

	interface Props {
		id: string;
		review: NonNullable<WpImportView['review']>;
		/** Undefined: the person can only look. */
		choice: Choice | undefined;
		/** The choice cannot change now. */
		disabled: boolean;
	}
	let { id, review, choice, disabled }: Props = $props();

	const filters = useFilters(['search', 'type', 'status', 'result', 'reason']);
	let result = $state.raw<ApiResult<WpEntries>>();
	let busy = $state(false);
	let latest = 0;

	async function load(query = filters.query) {
		const request = ++latest;
		busy = true;
		const next = await api('GET', `import/wordpress/${id}/entries?${query}`);
		// A slow answer to an earlier filter must not replace a newer one.
		if (request !== latest) return;
		result = next;
		busy = false;
	}
	$effect(() => {
		void load(filters.query);
	});
	const list = $derived(result?.ok ? result.data : undefined);

	const results: Record<WpResult, string> = {
		whole: 'Moves',
		noted: 'Moves with notes',
		left: 'Stays behind',
	};
	const statuses: Record<WpStatus, string> = {
		published: 'Was on the site',
		draft: 'Draft',
		closed: 'Was closed',
		trash: 'In the trash',
	};
	/** Found ones of types that move, also on other pages. */
	const offered = $derived(list?.ids.filter((one) => choice?.isOffered(one)) ?? []);
	const chosen = $derived(offered.filter((one) => choice?.has(one)).length);
	const titles = $derived(new Map(review.types.map(({ name, title }) => [name, title])));
</script>

<ResourceList
	label="Entries of the export"
	things="entries"
	{result}
	{busy}
	onretry={() => void load()}
	shown={list?.rows.length ?? 0}
	search={filters.typed}
	placeholder="Search entries…"
	onsearch={filters.search}
	columns={choice ? 5 : 4}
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
		{#if review.types.length > 1}
			<Select
				class="w-40!"
				aria-label="Type"
				placeholder="All types"
				emptyLabel="All types"
				value={filters.get('type')}
				options={review.types.map(({ name, title }) => ({ value: name, label: title }))}
				onchange={(type) => void filters.show({ type })}
			/>
		{/if}
		<Select
			class="w-44!"
			aria-label="In WordPress"
			placeholder="Any status"
			emptyLabel="Any status"
			value={filters.get('status')}
			options={Object.entries(statuses).map(([value, label]) => ({ value, label }))}
			onchange={(status) => void filters.show({ status })}
		/>
		<Select
			class="w-44!"
			aria-label="Result"
			placeholder="All results"
			emptyLabel="All results"
			value={filters.get('result')}
			options={Object.entries(results).map(([value, label]) => ({ value, label }))}
			onchange={(result) => void filters.show({ result })}
		/>
		{#if review.reasons.length > 0}
			<Select
				class="w-60!"
				aria-label="Reason"
				placeholder="All reasons"
				emptyLabel="All reasons"
				value={filters.get('reason')}
				options={review.reasons.map(({ id, message }) => ({ value: id, label: message }))}
				onchange={(reason) => void filters.show({ reason })}
			/>
		{/if}
		{#if filters.active}
			<Button variant="ghost" onclick={filters.clear}>Clear filters</Button>
		{/if}
	{/snippet}
	{#snippet head()}
		{#if choice}
			<th class="w-8">
				<Checkbox
					aria-label="Move all {offered.length} found entries"
					checked={offered.length > 0 && chosen === offered.length}
					indeterminate={chosen > 0 && chosen < offered.length}
					disabled={disabled || offered.length === 0}
					onCheckedChange={() => choice.set(offered, chosen < offered.length)}
				/>
			</th>
		{/if}
		<th>Entry</th>
		<th>In WordPress</th>
		<th>Result</th>
		<th>Reasons</th>
	{/snippet}
	{#each list?.rows ?? [] as row, index (`${row.id}/${index}`)}
		<tr>
			{#if choice}
				<td>
					<Checkbox
						aria-label="Move {row.title}"
						checked={choice.has(row.id)}
						disabled={disabled || !choice.isOffered(row.id)}
						onCheckedChange={(isChosen) => choice.set([row.id], isChosen)}
					/>
				</td>
			{/if}
			<td class="min-w-48 py-2 break-words !whitespace-normal">
				<span class="font-medium">{row.title}</span>
				<Caption as="p" verbatim class="break-all">{row.address}</Caption>
			</td>
			<td>
				{statuses[row.status]}
				<Caption>{titles.get(row.type)}</Caption>
			</td>
			<td>
				<Badge>{results[row.result]}</Badge>
				{#if choice && row.result !== 'left' && !choice.isOffered(row.id)}
					<Caption as="p">Type not chosen</Caption>
				{/if}
			</td>
			<td class="w-1/3 min-w-48 py-2 break-words !whitespace-normal">
				{#each row.reasons as reason (reason)}
					<p>{reason}</p>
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
