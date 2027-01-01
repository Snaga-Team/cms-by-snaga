<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import type { ImportReport, ImportView } from '../../server/import/import-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { localeName } from '../content/draft-form.svelte.ts';
	import { count, formatDate } from '../format.ts';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TabLinks from '../ui/TabLinks.svelte';
	import TableState from '../ui/TableState.svelte';
	import { choiceLink, collectionsOf } from './import-names.ts';
	import { tableLink } from './import-steps.ts';
	import ImportAgent from './ImportAgent.svelte';
	import ImportEntries from './ImportEntries.svelte';
	import ImportLog from './ImportLog.svelte';
	import ImportOverview from './ImportOverview.svelte';
	import ImportStep from './ImportStep.svelte';
	import ImportStubs from './ImportStubs.svelte';
	import ImportWorking from './ImportWorking.svelte';
	import PublishImported from './PublishImported.svelte';
	import UndoImport from './UndoImport.svelte';
	import UndoneImport from './UndoneImport.svelte';

	/** A finished import: what became of its entries, and what to do with them. */
	interface Props {
		view: ImportView;
		tab: 'overview' | 'entries' | 'log';
		/** Asks for `view` again. */
		onreload: () => Promise<void>;
	}
	let { view, tab, onreload }: Props = $props();

	const link = $derived(`/admin/import/${view.id}`);
	const tabs = $derived([
		{ value: 'overview', label: 'Overview', href: link },
		{ value: 'entries', label: 'Entries', href: `${link}/entries` },
		{ value: 'log', label: 'Log', href: `${link}/log` },
	]);
	let result = $state.raw<ApiResult<ImportReport>>();
	/** The last one that arrived. */
	let report = $state.raw<ImportReport>();
	let publishing = $state(false);
	let deleting = $state(false);
	let undoing = $state(false);
	let busy = $state(false);

	const isWorking = $derived(view.work !== undefined);
	const isUndone = $derived(view.state === 'undone');
	/** Where the same file or a part of the export is chosen once more. */
	const again = $derived(
		view.source === 'csv'
			? tableLink('upload', view.collections[0]?.handle, view.locale)
			: (choiceLink(view) ?? '/admin/import/wordpress'),
	);
	const ready = $derived(report?.states.ready ?? 0);

	async function load() {
		const next = await api('GET', `import/${view.id}/report`);
		result = next;
		if (next.ok) report = next.data;
	}
	// Once at the start, and again when the work is over.
	$effect(() => {
		if (!isWorking) void load();
	});

	/** True when the server has begun. */
	async function act(
		action: 'retry' | 'stop' | 'publish' | 'undo',
		body?: object,
	): Promise<boolean> {
		busy = true;
		const answer = await api('POST', `import/${view.id}/${action}`, body);
		if (!answer.ok) toast.error(answer.message);
		// It can be over before the next look, and then nothing else tells that the numbers changed.
		await Promise.all([onreload(), load()]);
		busy = false;
		return answer.ok;
	}

	async function remove() {
		const answer = await api('DELETE', `import/${view.id}`);
		if (!answer.ok) {
			return void toast.error('The report was not deleted', { description: answer.message });
		}
		toast.success('Report deleted');
		await goto('/admin/import');
	}
</script>

<ImportStep
	source={view.source}
	step="publish"
	title={isUndone ? 'The import is undone' : 'Check the drafts and publish'}
	note="{view.file} · {collectionsOf(view)} · {localeName(view.locale)} · Imported {formatDate(
		view.run?.ended ?? view.checked,
	)}{view.by ? ` by ${view.by}` : ''}{isUndone && view.undo
		? ` · Undone ${formatDate(view.undo.at)}`
		: ''}"
	{actions}
	next={isUndone
		? view.mayManage
			? repeat
			: undefined
		: report && ready > 0 && !isWorking && (report.may.publish || report.may.review)
			? next
			: undefined}
>
	<TabLinks label="Import" {tabs} current={tab} row />

	<ImportWorking {view} {busy} onstop={() => void act('stop')} />

	{#if tab === 'entries'}
		<ImportEntries {view} changed={report} />
	{:else if tab === 'log'}
		<ImportLog {view} changed={report} />
	{:else if report}
		{#if view.undo && !isWorking}<UndoneImport {view} undo={view.undo} />{/if}
		<ImportOverview {view} {report} busy={busy || isWorking} onretry={() => void act('retry')} />
		{#if !isUndone}
			<ImportStubs
				{view}
				{report}
				busy={busy || isWorking}
				onchanged={async () => {
					await onreload();
					await load();
				}}
			/>
		{/if}
		{#if report.agent}
			<ImportAgent text={report.agent} />
		{/if}
	{:else if result?.ok === false}
		<Card padding={0}>
			<TableState title="The report could not be loaded" message={result.message} onretry={load} />
		</Card>
	{:else}
		<Skeleton class="h-60 w-full" />
	{/if}
</ImportStep>

{#snippet actions()}
	{#if view.mayManage && !isWorking}
		<Button variant="outline" class="text-danger-text" onclick={() => (deleting = true)}>
			Delete report
		</Button>
		{#if view.mayUndo}
			<Button
				variant="outline"
				class="text-danger-text"
				disabled={busy}
				onclick={() => (undoing = true)}
			>
				Undo import
			</Button>
		{/if}
	{/if}
{/snippet}
{#snippet repeat()}
	<Button size="lg" href={again}>Import again</Button>
{/snippet}
{#snippet next()}
	<Button size="lg" disabled={busy} onclick={() => (publishing = true)}>
		{report?.may.publish ? 'Publish' : 'Request review for'}
		{count(ready, 'entry', 'entries')}
	</Button>
{/snippet}

{#if report}
	<PublishImported
		bind:open={publishing}
		{view}
		{report}
		onconfirm={(body) => act('publish', body)}
	/>
{/if}
<UndoImport bind:open={undoing} {view} onconfirm={(body) => act('undo', body)} />
<AlertDialog
	bind:open={deleting}
	title="Delete this report?"
	description="The entries, files and redirects stay. Only the report and its log are deleted.{view.mayUndo
		? ' The import cannot be undone after that.'
		: ''}"
	confirm="Delete"
	destructive
	onconfirm={() => void remove()}
/>
