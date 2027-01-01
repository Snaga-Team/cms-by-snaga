<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import type { ImportReport, ImportView, ReportGroup } from '../../server/import/import-types.ts';
	import { count, formatDate } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import RowLink from '../ui/RowLink.svelte';
	import Table from '../ui/Table.svelte';

	import { entryLink } from './import-names.ts';

	interface Props {
		view: ImportView;
		report: ImportReport;
		/** Nothing can be started now. */
		busy: boolean;
		onretry: () => void;
	}
	let { view, report, busy, onretry }: Props = $props();

	const states = $derived(report.states);
	/** What the import made is gone, so the report only tells how it was. */
	const isUndone = $derived(view.state === 'undone');
	const outcome = $derived(isUndone ? undefined : report.outcome);
	const link = $derived(`/admin/import/${view.id}`);
	const entries = (amount: number) => count(amount, 'entry', 'entries');
	const facts = $derived(
		[
			{
				name: 'Imported',
				value: isUndone ? report.total + report.deleted : report.total,
				always: true,
			},
			{ name: 'Published', value: states.published, always: false },
			{ name: 'Ready', value: states.ready, always: !isUndone },
			{ name: 'Held back', value: states.held, always: false },
			{ name: 'Need attention', value: states.attention, always: !isUndone },
			{ name: 'In review', value: states.review, always: false },
			{ name: 'Deleted since', value: report.deleted, always: false },
			{
				name: view.source === 'csv' ? 'Rows left out' : 'Left out',
				value: report.leftOut,
				always: false,
			},
		].filter(({ value, always }) => always || value > 0),
	);
	const rest = $derived(
		[
			states.ready > 0 && `${states.ready} ready to publish`,
			states.held > 0 && `${states.held} held back`,
			states.attention > 0 &&
				`${states.attention} ${states.attention === 1 ? 'needs' : 'need'} attention`,
			states.review > 0 && `${states.review} in review`,
		].filter((part) => part !== false),
	);

	function adviceOf({ blocks, isFile, isStub, isParent }: ReportGroup): string {
		if (!blocks) return 'The entry can be published. Create the redirect in SEO.';
		if (isStub) return 'See the blocks below: remove them here, or replace them in the entry.';
		if (isFile) return 'Try again, or add the file by hand and save.';
		if (isParent) return 'Publish the page above first. This one is ready after that.';
		return 'Open the entry and correct it.';
	}
</script>

<div class="flex flex-col gap-8">
	<div class="flex flex-col gap-4">
		{#if outcome && (outcome.failed.length > 0 || outcome.reason)}
			<Alert
				variant="warning"
				title="{outcome.done} of {entries(outcome.total)} {outcome.kind === 'publish'
					? 'published'
					: 'sent for review'}"
			>
				<p>
					{outcome.reason ?? ''}
					The others stay drafts. Correct them and try again.
				</p>
			</Alert>
			{#if outcome.failed.length > 0}
				<Table label="Not published">
					{#snippet head()}
						<th>Entry</th>
						<th>Reason</th>
					{/snippet}
					{#each outcome.failed as { entry, title, message } (entry)}
						<tr class="relative hover:bg-secondary">
							<td class="w-1/2 break-words !whitespace-normal">
								<RowLink href={entryLink(entry, view)}>{title}</RowLink>
							</td>
							<td class="break-words !whitespace-normal text-muted-foreground">{message}</td>
						</tr>
					{/each}
					{#snippet footer()}
						<Caption>{entries(outcome.failed.length)}</Caption>
					{/snippet}
				</Table>
			{/if}
		{:else if isUndone}
			<!-- The end of the undo stands above. -->
		{:else if states.published > 0}
			<Alert
				variant="success"
				title="{entries(states.published)} {states.published === 1 ? 'is' : 'are'} live"
			>
				<p>{rest.length > 0 ? `Of the others: ${rest.join(', ')}.` : 'Nothing is left to do.'}</p>
			</Alert>
		{:else}
			<Alert
				variant={states.attention > 0 ? 'warning' : 'success'}
				title="{entries(report.total)} imported as {report.total === 1 ? 'a draft' : 'drafts'}"
			>
				<p>
					{rest.length > 0 ? `${rest.join(', ')}. ` : ''}The live site has not changed.
				</p>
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
				{#if report.structure > 0}
					{count(report.structure, 'new collection or taxonomy', 'new collections and taxonomies')} created.
				{/if}
				{#if report.assets > 0}{count(report.assets, 'file')} added to Assets.{/if}
				{#if report.terms > 0}{count(report.terms, 'term')} added to taxonomies.{/if}
				{#if report.redirects > 0}
					{count(report.redirects, 'redirect')} created. A redirect starts to work when its entry is published.
				{/if}
				{#if report.menus.length > 0}
					{count(report.menus.length, 'menu')} made as {report.menus.length === 1
						? 'a draft'
						: 'drafts'}.
					{#if !isUndone}
						Publish {report.menus.length === 1 ? 'it' : 'them'} in Navigation after the pages.
					{/if}
				{/if}
				{view.source === 'csv' ? 'The uploaded table is deleted, this' : 'This'} report is kept until
				{formatDate(view.expires)}.
			</p>
			{#if states.held > 0}
				<p class="mt-1 text-muted-foreground">
					{entries(states.held)}
					{states.held === 1 ? 'was a draft or was' : 'were drafts or were'} not public on the old site.
					Publish {states.held === 1 ? 'it' : 'them'} by hand when you are sure.
				</p>
			{/if}
			<div class="mt-4 flex flex-wrap gap-2">
				{#each view.collections as { handle, title } (handle)}
					<Button variant="outline" href="/admin/collections/{handle}">
						Open {title}
					</Button>
				{/each}
				{#each isUndone ? [] : report.menus as handle (handle)}
					<Button variant="outline" href="/admin/navigation/{handle}">
						Open menu {handle}
					</Button>
				{/each}
				{#if states.held > 0}
					<Button variant="outline" href="{link}/entries?state=held">Show held back</Button>
				{/if}
				{#if view.totalProblems > 0}
					<Button variant="outline" href="/admin/api/import/{view.id}/problems" download>
						<Download aria-hidden="true" />
						Notes of the check
					</Button>
				{/if}
			</div>
		</Card>
	</div>

	{#if report.issues.length > 0}
		<section aria-labelledby="import-issues">
			<div class="mb-3 flex flex-wrap items-end justify-between gap-2">
				<div>
					<h2 id="import-issues" class="font-medium">Needs attention</h2>
					<p class="mt-1 text-muted-foreground">Open an issue to see its entries.</p>
				</div>
				{#if report.missingFiles > 0 && report.may.retry}
					<Button variant="outline" disabled={busy} onclick={onretry}>
						Retry {count(report.missingFiles, 'missing file')}
					</Button>
				{/if}
			</div>
			<Table label="Needs attention">
				{#snippet head()}
					<th>Issue</th>
					<th>Entries</th>
					<th>What to do</th>
				{/snippet}
				{#each report.issues as issue (issue.id)}
					<tr class="relative hover:bg-secondary">
						<td class="w-1/2 min-w-48 py-2 break-words !whitespace-normal">
							<RowLink href="{link}/entries?{new URLSearchParams({ issue: issue.id })}">
								{issue.message}
							</RowLink>
							{#if issue.column}<Caption as="p" verbatim>{issue.column}</Caption>{/if}
						</td>
						<td>{issue.entries}</td>
						<td class="min-w-48 !whitespace-normal text-muted-foreground">{adviceOf(issue)}</td>
					</tr>
				{/each}
				{#snippet footer()}
					<Caption>{count(report.issues.length, 'issue')}</Caption>
				{/snippet}
			</Table>
		</section>
	{/if}
</div>
