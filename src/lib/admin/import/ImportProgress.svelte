<script lang="ts">
	import type { ImportRun, ImportStep, ImportView } from '../../server/import/import-types.ts';
	import { count, formatDate } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Caption from '../ui/Caption.svelte';
	import Table from '../ui/Table.svelte';

	/** The transfer into drafts until its end: how far it is and what did not work. */
	interface Props {
		view: ImportView;
		run: ImportRun;
		/** How many entries of how many. */
		imported: string;
	}
	let { view, run, imported }: Props = $props();

	const names: Record<ImportStep['name'], string> = {
		structure: 'Collections and taxonomies',
		terms: 'Terms',
		files: 'Files',
		entries: 'Entries',
		redirects: 'Redirects',
	};
	const isTable = $derived(view.source === 'csv');
	const isOver = ({ done, failed, total }: ImportStep) => done + failed >= total;
	/** The first one with something left to do. */
	const current = $derived(run.steps.findIndex((one) => !isOver(one)));

	function statusOf(step: ImportStep): string {
		if (isOver(step)) {
			return step.failed > 0 ? `Done, ${step.failed} failed` : 'Done';
		}
		return run.state === 'running' ? 'Waiting' : 'Not started';
	}
</script>

<div class="flex flex-col gap-4">
	<div>
		{#if run.state === 'running'}
			<Alert variant="info" title="Import is running">
				<p>
					You can close this page, the import goes on. Its drafts can be published when it ends.
				</p>
			</Alert>
		{:else if run.state === 'stopped'}
			<Alert variant="warning" title="Import stopped at {imported}">
				<p>
					{#if run.reason}{run.reason}{/if}
					{#if view.continueUntil}
						Imported entries stay as drafts and can be published when the import is finished.
						Continue starts from the next entry and creates no duplicates.
					{:else if !view.undo}
						The uploaded file is deleted, so the import cannot go on. Its drafts can be published.
					{/if}
				</p>
			</Alert>
		{/if}
	</div>
	{#if run.steps.length === 0}
		<p class="text-muted-foreground" role="status">Checking the entries once more.</p>
	{:else}
		<Table label="Steps">
			{#snippet head()}
				<th>Step</th>
				<th>Done</th>
				<th>Status</th>
			{/snippet}
			{#each run.steps as step, index (step.name)}
				<tr>
					<td class="w-1/2">{names[step.name]}</td>
					<td>{step.done} of {step.total}</td>
					<td>
						{#if index === current}
							<Badge>{run.state === 'running' ? 'Running' : 'Stopped'}</Badge>
						{:else if isOver(step)}
							<Badge>
								<span
									class={['size-1.5', step.failed > 0 ? 'bg-warning' : 'bg-success']}
									aria-hidden="true"
								></span>
								<span class={[step.failed === 0 && 'text-success-text']}>{statusOf(step)}</span>
							</Badge>
						{:else}
							<span class="text-muted-foreground">{statusOf(step)}</span>
						{/if}
					</td>
				</tr>
			{/each}
			{#snippet footer()}
				<Caption>
					Started {formatDate(run.started)}{view.by
						? ` by ${view.by}`
						: ''}.{#if isTable && view.continueUntil}
						{' '}The file is deleted on {formatDate(view.continueUntil)}.{/if}
				</Caption>
			{/snippet}
		</Table>
	{/if}
	{#if view.totalFailures > 0}
		<Table label="Problems">
			{#snippet head()}
				<th>{isTable ? 'Row' : 'Entry'}</th>
				<th>{isTable ? 'Column' : 'Found in'}</th>
				<th>Problem</th>
			{/snippet}
			{#each view.failures as failure, index (index)}
				<tr>
					<td class="max-w-80 truncate">
						{isTable ? failure.row : (failure.title ?? failure.row)}
					</td>
					<Caption as="td" verbatim>{failure.column || '—'}</Caption>
					<td class="w-full min-w-72 py-2 break-words !whitespace-normal">
						{failure.message}
						{#if failure.url}<p class="break-all text-muted-foreground">{failure.url}</p>{/if}
					</td>
				</tr>
			{/each}
			{#snippet footer()}
				<Caption>
					{view.failures.length < view.totalFailures
						? `First ${view.failures.length} of ${count(view.totalFailures, 'problem')}`
						: count(view.totalFailures, 'problem')}
				</Caption>
			{/snippet}
		</Table>
	{/if}
</div>
