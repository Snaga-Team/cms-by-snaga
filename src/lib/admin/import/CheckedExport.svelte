<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import type { ImportIssue, ImportPlan, ImportView } from '../../server/import/import-types.ts';
	import { count, formatDate } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Table from '../ui/Table.svelte';

	/** What the check of the chosen entries found: the same problem of many entries is one row. */
	let { view }: { view: ImportView } = $props();

	const counts = $derived(view.counts);
	const noted = $derived(view.issues.filter(({ level }) => level === 'warning'));
	const left = $derived(view.issues.filter(({ level }) => level !== 'warning'));
	const entries = (amount: number) => count(amount, 'entry', 'entries');
	const things: Record<ImportPlan['thing'], string> = {
		entry: 'Drafts',
		term: 'New terms',
		file: 'Files from the old site',
		menu: 'Items of the menu',
		redirect: 'Turn on when entries go live',
	};
	const nameOf = ({ thing, isNew }: ImportPlan) => {
		if (!isNew) return things[thing];
		return thing === 'entry' ? 'Collection, blueprint and drafts' : 'Taxonomy and its terms';
	};
</script>

{#snippet issues(label: string, rows: ImportIssue[])}
	<Table {label}>
		{#snippet head()}
			<th>Issue</th>
			<th>Found in</th>
			<th>Entries</th>
			<th>What to do</th>
		{/snippet}
		{#each rows as issue, index (index)}
			<tr>
				<td class="w-2/5 min-w-48 py-2 break-words !whitespace-normal">
					{issue.message}
					<Caption as="p" verbatim>
						{issue.examples.join(' · ')}{issue.entries > issue.examples.length ? ' …' : ''}
					</Caption>
				</td>
				<td class="text-muted-foreground">{issue.column || '—'}</td>
				<td>{issue.entries}</td>
				<td class="min-w-48 py-2 !whitespace-normal text-muted-foreground">{issue.fix ?? '—'}</td>
			</tr>
		{/each}
		{#snippet footer()}
			<Caption>{count(rows.length, 'issue')}</Caption>
			<Button variant="outline" size="sm" href="/admin/api/import/{view.id}/problems" download>
				<Download aria-hidden="true" />
				Download the list
			</Button>
		{/snippet}
	</Table>
{/snippet}

<Alert
	variant={counts.ready > 0 ? 'success' : 'warning'}
	title={counts.ready > 0
		? `${entries(counts.ready)} can be imported${counts.warnings > 0 ? `, ${counts.warnings} with notes` : ''}`
		: 'No entry can be imported'}
>
	<p>
		Nothing was written to the site. All entries arrive as drafts, so the live site stays the same.
		This check is kept until {formatDate(view.expires)}.
	</p>
</Alert>

<div class="mt-8 flex flex-wrap items-start gap-8">
	{#if view.issues.length > 0}
		<div class="flex min-w-0 flex-[3_1_36rem] flex-col gap-8">
			{#if noted.length > 0}
				<section aria-labelledby="check-noted">
					<h2 id="check-noted" class="font-medium">Needs attention</h2>
					<p class="mt-1 mb-3 text-muted-foreground">These entries are imported too.</p>
					{@render issues('Needs attention', noted)}
				</section>
			{/if}
			{#if left.length > 0}
				<section aria-labelledby="check-left">
					<h2 id="check-left" class="font-medium">Won’t be imported</h2>
					<p class="mt-1 mb-3 text-muted-foreground">These entries stay in your export.</p>
					{@render issues('Won’t be imported', left)}
				</section>
			{/if}
		</div>
	{/if}
	{#if view.plan.length > 0}
		<section aria-labelledby="check-plan" class="min-w-0 flex-[1_1_16rem]">
			<h2 id="check-plan" class="font-medium">Will be created</h2>
			<p class="mt-1 mb-3 text-muted-foreground">What is on the site already stays as it is.</p>
			<Table label="Will be created">
				{#snippet head()}
					<th>Where</th>
					<th>Items</th>
				{/snippet}
				{#each view.plan as row, index (index)}
					<tr>
						<td class="w-full py-2 break-words !whitespace-normal">
							{row.place}
							{#if row.isNew}<Badge class="ml-1">New</Badge>{/if}
							<Caption as="p">{nameOf(row)}</Caption>
						</td>
						<td>{row.amount}</td>
					</tr>
				{/each}
				{#snippet footer()}
					<Caption>{entries(counts.ready)}</Caption>
				{/snippet}
			</Table>
		</section>
	{/if}
</div>
