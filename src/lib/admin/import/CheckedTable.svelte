<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import type { ImportView, ProblemLevel } from '../../server/import/import-types.ts';
	import { count, formatDate } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Table from '../ui/Table.svelte';

	/** What the check of a table found, row by row. */
	let { view }: { view: ImportView } = $props();

	const levels: Record<ProblemLevel, string> = {
		error: 'Error',
		skipped: 'Skipped',
		warning: 'Warning',
	};
	const facts = $derived([
		{ name: 'Rows', value: view.counts.rows },
		{ name: 'Ready to import', value: view.counts.ready },
		{ name: 'With errors', value: view.counts.errors },
		{ name: 'Already on the site', value: view.counts.skipped },
	]);
</script>

<div class="flex flex-col gap-4">
	{#if view.counts.errors > 0}
		<Alert
			variant="warning"
			title="{count(view.counts.errors, 'row')} {view.counts.errors === 1 ? 'has' : 'have'} errors"
		>
			<p>Correct them in your table and check the file again. Nothing was written to the site.</p>
		</Alert>
	{:else}
		<Alert variant="success" title="No errors found">
			<p>Nothing was written to the site.</p>
		</Alert>
	{/if}
	<Card as="section">
		<dl class="flex flex-wrap gap-x-10 gap-y-4">
			{#each facts as { name, value } (name)}
				<div>
					<Caption as="dt">{name}</Caption>
					<dd class="mt-1 text-xl font-medium">{value}</dd>
				</div>
			{/each}
		</dl>
		<p class="mt-4 text-muted-foreground">
			Read as {view.encoding}, separated by {view.separator === 'tab'
				? 'tabs'
				: `${view.separator}s`}. The file is deleted on {formatDate(view.expires)}.
		</p>
		{#if view.titles.length > 0}
			<p class="mt-1 break-words text-muted-foreground">
				First titles, to see that the letters are right: {view.titles.join(' · ')}
			</p>
		{/if}
	</Card>
	{#if view.totalProblems > 0}
		<Table label="Problems">
			{#snippet head()}
				<th>Row</th>
				<th>Column</th>
				<th>Kind</th>
				<th>Problem</th>
			{/snippet}
			{#each view.problems as problem, index (index)}
				<tr>
					<td>{problem.row}</td>
					<Caption as="td" verbatim>{problem.column || '—'}</Caption>
					<td>
						<Badge class={problem.level === 'error' ? 'border-destructive text-danger-text' : ''}>
							{levels[problem.level]}
						</Badge>
					</td>
					<td class="w-full min-w-72 py-2 break-words !whitespace-normal">
						{problem.message}
						{#if problem.fix}<p class="text-muted-foreground">{problem.fix}</p>{/if}
					</td>
				</tr>
			{/each}
			{#snippet footer()}
				<Caption>
					{view.problems.length < view.totalProblems
						? `First ${view.problems.length} of ${count(view.totalProblems, 'problem')}`
						: count(view.totalProblems, 'problem')}
				</Caption>
				<Button variant="outline" size="sm" href="/admin/api/import/{view.id}/problems" download>
					<Download aria-hidden="true" />
					Download the list
				</Button>
			{/snippet}
		</Table>
	{/if}
</div>
