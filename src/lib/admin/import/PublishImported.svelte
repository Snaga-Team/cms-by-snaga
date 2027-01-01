<script lang="ts">
	import type { Reviewer } from '../../server/content/review-types.ts';
	import type { ImportReport, ImportView } from '../../server/import/import-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';

	import { collectionsOf } from './import-names.ts';

	/** Publishes the ready entries, or asks somebody who can. */
	interface Props {
		open: boolean;
		view: ImportView;
		report: ImportReport;
		onconfirm: (body: { entries: number; reviewer?: string }) => Promise<boolean>;
	}
	let { open = $bindable(), view, report, onconfirm }: Props = $props();

	let reviewers = $state.raw<ApiResult<Reviewer[]>>();
	let reviewer = $state('');
	let error = $state('');
	let busy = $state(false);

	const publishes = $derived(report.may.publish);
	const ready = $derived(report.states.ready);
	const entries = $derived(count(ready, 'entry', 'entries'));
	const others = $derived(report.states.attention + report.states.review + report.states.held);

	async function load() {
		reviewers = undefined;
		reviewer = '';
		error = '';
		reviewers = await api('GET', `import/${view.id}/reviewers`);
		if (reviewers.ok && reviewers.data.length === 1) reviewer = reviewers.data[0]!.id;
	}
	$effect(() => {
		if (open && !publishes) void load();
	});

	async function send() {
		if (busy) return;
		if (!publishes && !reviewer) {
			error = 'Choose a reviewer';
			document.getElementById('import-reviewer')?.focus();
			return;
		}
		busy = true;
		await onconfirm({ entries: ready, ...(!publishes && { reviewer }) });
		busy = false;
		// Also after a refusal: the numbers in the report are new then.
		open = false;
	}
</script>

<Dialog
	bind:open
	title={publishes ? `Publish ${entries}?` : `Request review for ${entries}?`}
	description={publishes
		? `They will appear on the live site, in ${collectionsOf(view)}.`
		: `You can’t publish in ${collectionsOf(view)}. A reviewer will get one request for all of them.`}
>
	<div class="flex flex-col gap-4">
		{#if !publishes}
			{#if !reviewers}
				<p class="sr-only" role="status">Loading reviewers</p>
				<Skeleton class="h-8 w-full" />
			{:else if !reviewers.ok}
				<Alert title="Unable to load reviewers">
					<p>{reviewers.message}</p>
					<Button variant="outline" size="sm" class="mt-2" onclick={load}>Try again</Button>
				</Alert>
			{:else if reviewers.data.length === 0}
				<Alert variant="info">
					Nobody else can publish these entries. Ask an administrator to give someone the right.
				</Alert>
			{:else}
				<Field id="import-reviewer" label="Reviewer" error={error || undefined}>
					{#snippet children(control)}
						<Select
							{...control}
							options={(reviewers?.ok ? reviewers.data : []).map(({ id, label }) => ({
								value: id,
								label,
							}))}
							placeholder="Choose a reviewer"
							bind:value={reviewer}
							onchange={() => (error = '')}
						/>
					{/snippet}
				</Field>
			{/if}
		{/if}
		<p class="text-muted-foreground">
			{#if others > 0}
				{count(others, 'other entry', 'other entries')}
				{others === 1 ? 'stays a draft' : 'stay drafts'}.
			{/if}
			{#if report.redirects > 0}Redirects from the old addresses turn on with the entries.{/if}
			{#if publishes}Entries that are open in the editor are left out.{/if}
		</p>
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button
			disabled={busy || (!publishes && (!reviewers?.ok || reviewers.data.length === 0))}
			onclick={send}
		>
			{publishes ? `Publish ${entries}` : 'Request review'}
		</Button>
	{/snippet}
</Dialog>
