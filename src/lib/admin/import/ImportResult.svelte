<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import type { ImportView } from '../../server/import/import-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { localeName } from '../content/draft-form.svelte.ts';
	import { count } from '../format.ts';
	import NotFound from '../NotFound.svelte';
	import Alert from '../ui/Alert.svelte';
	import CheckedExport from './CheckedExport.svelte';
	import CheckedTable from './CheckedTable.svelte';
	import { choiceLink, collectionsOf } from './import-names.ts';
	import { tableLink } from './import-steps.ts';
	import ImportStep from './ImportStep.svelte';
	import ImportProgress from './ImportProgress.svelte';
	import ImportReport from './ImportReport.svelte';
	import ImportWorking from './ImportWorking.svelte';
	import UndoImport from './UndoImport.svelte';
	import UndoneImport from './UndoneImport.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';

	let { id, tab = 'overview' }: { id: string; tab?: 'overview' | 'entries' | 'log' } = $props();

	let result = $state.raw<ApiResult<ImportView>>();
	let deleting = $state(false);
	let starting = $state(false);
	let stopping = $state(false);
	let undoing = $state(false);
	let working = $state(false);

	const view = $derived(result?.ok ? result.data : undefined);
	const run = $derived(view?.run);
	/** It stopped before it wrote anything, so the result of the check is still what matters. */
	const isBefore = $derived(!run || (run.state === 'stopped' && run.steps.length === 0));
	const thing = $derived<[string, string]>(
		view?.source === 'wordpress' ? ['entry', 'entries'] : ['row', 'rows'],
	);
	const names = $derived(view && collectionsOf(view));
	const change = $derived(view && choiceLink(view));
	const again = $derived(
		tableLink('upload', view?.collections[0]?.handle, view?.collections[0] && view.locale),
	);
	const back = $derived(
		!view || !isBefore
			? undefined
			: view.source === 'csv'
				? { href: again, label: 'Check another file' }
				: change
					? { href: change, label: 'Change the choice' }
					: undefined,
	);
	const entries = $derived(run?.steps.find(({ name }) => name === 'entries'));
	const imported = $derived(
		entries ? `${entries.done} of ${count(entries.total, 'entry', 'entries')}` : '',
	);

	async function load() {
		result = await api('GET', `import/${id}`);
	}
	void load();

	$effect(() => {
		if (run?.state !== 'running' && !view?.work) return;
		const timer = setInterval(async () => {
			const next = await api('GET', `import/${id}`);
			// The server can be out of reach for a moment. The import does not need this page.
			if (next.ok || next.status === 404) result = next;
		}, 1000);
		return () => clearInterval(timer);
	});

	async function start() {
		working = true;
		const answer = await api('POST', `import/${id}/start`);
		if (!answer.ok) toast.error('The import did not start', { description: answer.message });
		await load();
		working = false;
	}

	async function stop() {
		working = true;
		const answer = await api('POST', `import/${id}/stop`);
		if (!answer.ok) toast.error('The import was not stopped', { description: answer.message });
		await load();
		working = false;
	}

	async function undo(body: { edited: boolean; seen: string }) {
		working = true;
		const answer = await api('POST', `import/${id}/undo`, body);
		if (!answer.ok) toast.error('The import was not undone', { description: answer.message });
		await load();
		working = false;
	}

	async function remove() {
		const answer = await api('DELETE', `import/${id}`);
		if (!answer.ok) return void toast.error('Nothing was deleted', { description: answer.message });
		toast.success(view?.source === 'wordpress' ? 'Check deleted' : 'File deleted');
		await goto('/admin/import');
	}
</script>

{#if result?.ok === false && result.status === 404}
	<NotFound thing="Checked file" />
{:else if view && (run?.state === 'done' || run?.state === 'undone')}
	<ImportReport {view} {tab} onreload={load} />
{:else}
	<ImportStep
		source={view?.source ?? 'wordpress'}
		step={isBefore ? 'check' : 'import'}
		links={!view || !isBefore
			? {}
			: view.source === 'csv'
				? { upload: again }
				: { review: view.from && `/admin/import/wordpress/${view.from}`, choose: change }}
		title={isBefore
			? 'Check before the import'
			: run?.state === 'running'
				? 'Importing'
				: 'The import has stopped'}
		note={view && `${view.file} · ${names} · ${localeName(view.locale)}`}
		{actions}
		{back}
		next={view?.mayManage && run?.state !== 'running' && (isBefore || view.continueUntil)
			? next
			: undefined}
	>
		{#if view?.run && !isBefore}
			{#if run?.state === 'stopped'}
				<ImportWorking {view} busy={working} onstop={() => void stop()} />
				{#if view.undo && !view.work}<UndoneImport {view} undo={view.undo} />{/if}
			{/if}
			<ImportProgress {view} run={view.run} {imported} />
		{:else if view}
			{#if view.run?.reason}
				<div class="mb-4">
					<Alert variant="warning" title="The import did not start"><p>{view.run.reason}</p></Alert>
				</div>
			{/if}
			{#if view.source === 'csv'}<CheckedTable {view} />{:else}<CheckedExport {view} />{/if}
		{:else if result?.ok === false}
			<Card padding={0}>
				<TableState
					title="The result could not be loaded"
					message={result.message}
					onretry={load}
				/>
			</Card>
		{:else}
			<Skeleton class="h-60 w-full" />
		{/if}
	</ImportStep>
{/if}

{#snippet actions()}
	{#if view?.mayManage}
		{#if run?.state === 'running'}
			<Button variant="outline" disabled={working} onclick={() => (stopping = true)}>
				Stop import
			</Button>
		{:else if !view.work}
			<Button variant="outline" onclick={() => (deleting = true)}>Delete</Button>
			{#if view.mayUndo}
				<Button
					variant="outline"
					class="text-danger-text"
					disabled={working}
					onclick={() => (undoing = true)}
				>
					Undo import
				</Button>
			{/if}
		{/if}
	{/if}
{/snippet}
{#snippet next()}
	{#if !isBefore}
		<Button size="lg" disabled={working} onclick={start}>Continue import</Button>
	{:else if view && view.counts.ready > 0}
		<Button size="lg" variant="outline" href="/admin/import/{id}/preview">Preview entries</Button>
		<Button size="lg" disabled={working} onclick={() => (starting = true)}>
			Import {count(view.counts.ready, 'entry', 'entries')}{view.counts.errors > 0
				? `, leave out ${view.counts.errors}`
				: ''}
		</Button>
	{/if}
{/snippet}

{#if view}<UndoImport bind:open={undoing} {view} onconfirm={undo} />{/if}
<AlertDialog
	bind:open={deleting}
	title={view?.source === 'wordpress' ? 'Delete this check?' : 'Delete this file?'}
	description={!isBefore
		? 'The import cannot be continued or undone then. The drafts that it created stay, and can be published.'
		: view?.source === 'wordpress'
			? 'Only the result of the check is deleted. The export stays, and the site does not change.'
			: 'The uploaded file and the result of its check are deleted. The site does not change.'}
	confirm="Delete"
	destructive
	onconfirm={() => void remove()}
/>
<AlertDialog
	bind:open={starting}
	title="Import {count(view?.counts.ready ?? 0, 'entry', 'entries')}?"
	description="They become drafts in {names}. Nothing appears on the site until you publish it.{view &&
	view.counts.errors > 0
		? ` ${count(view.counts.errors, ...thing)} with errors ${view.counts.errors === 1 ? 'is' : 'are'} left out.`
		: ''}"
	confirm="Import"
	onconfirm={() => void start()}
/>
<AlertDialog
	bind:open={stopping}
	title="Stop import?"
	description="{imported
		? `${imported} are already imported. `
		: ''}They stay as drafts. The entry in progress is finished first. You can continue later from the same place."
	confirm="Stop import"
	cancel="Keep running"
	onconfirm={() => void stop()}
/>
