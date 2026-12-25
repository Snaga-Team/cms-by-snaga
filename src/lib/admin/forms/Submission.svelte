<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import type { DeliveryState, SubmissionView } from '../../server/forms/submissions-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { count, formatMoment } from '../format.ts';
	import { changeSubmissions, CsvExport, opened } from './submissions.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import EraseData from './EraseData.svelte';
	import ExportStatus from './ExportStatus.svelte';
	import NotFound from '../NotFound.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import MenuSeparator from '../ui/MenuSeparator.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import { initially } from '../initially.ts';

	/** The parent makes a new one for another submission. */
	let { handle, id }: { handle: string; id: string } = $props();

	let result = $state.raw<ApiResult<SubmissionView>>();
	let deleting = $state(false);
	let erasing = $state<EraseData>();
	let retrying = $state(false);
	let dismissed = $state(false);
	const csv = new CsvExport();
	$effect(() => () => csv.cancel());

	async function load() {
		result = await api('GET', `forms/${handle}/submissions/${id}`);
	}
	opened.id = initially(() => id);
	void load();

	/** The list as it was: the address has its filters and its page. */
	const back = $derived(`/admin/forms/${handle}/submissions${page.url.search}`);
	const wide = new Set(['textarea', 'consent', 'toggle', 'checkboxes']);
	const answers = $derived(
		result?.ok ? result.data.answers.filter(({ id }) => id !== aboutOf(result)) : [],
	);
	function aboutOf(result: ApiResult<SubmissionView> | undefined) {
		return result?.ok && result.data.subject !== undefined ? result.data.about : undefined;
	}

	async function copyLink() {
		try {
			await navigator.clipboard.writeText(page.url.origin + page.url.pathname);
			toast.success('Link copied');
		} catch {
			// The clipboard needs HTTPS.
			toast.error('The link was not copied', { description: 'Copy it from the address bar.' });
		}
	}
	async function retry() {
		retrying = true;
		const path = `forms/${handle}/submissions/${id}/retry` as const;
		const answer = await api('POST', path, {});
		await load();
		retrying = false;
		if (!answer.ok) toast.error('Nothing was sent', { description: answer.message });
		else if (answer.data.delivery === 'sent') toast.success('Email sent');
		else toast.error('The email was not sent', { description: 'Try again later.' });
		document.getElementById('main')?.focus();
	}
	const people = (addresses: string[] | undefined, total: number) =>
		addresses?.join(', ') ?? count(total, 'recipient');
	function letterText({ delivery, letters }: SubmissionView): string {
		if (delivery === 'none') return 'No email';
		const { sent, failed, sentTo, failedFor } = letters;
		const texts = [
			...(sent > 0 ? [`Sent to ${people(sentTo, sent)}`] : []),
			...(failed > 0 ? [`Failed for ${people(failedFor, failed)}`] : []),
			...(delivery === 'waiting' ? ['Sending'] : []),
		];
		return texts.join('. ');
	}
	async function remove() {
		if (await changeSubmissions(handle, 'delete', [id], () => {})) await goto(back);
	}
</script>

{#if !result}
	<div class="flex flex-col gap-6" role="status" aria-label="Loading the submission">
		<Skeleton class="h-10 w-60" />
		<Skeleton class="h-80 w-full" />
	</div>
{:else if result.ok}
	{const view = $derived(result.data)}
	{const isSpam = $derived(view.status === 'spam')}
	<PageHeader
		title={view.name}
		context="Submissions"
		{back}
		note="{view.form.title} · Submission {view.number}"
	>
		<ActionsMenu label="Submission actions" variant="outline">
			<MenuItem onSelect={() => void copyLink()}>Copy link</MenuItem>
			{#if view.mayExport}
				<MenuItem onSelect={() => void csv.start(handle, { ids: [id] }, 1)}>Export as CSV</MenuItem>
			{/if}
			{#if view.mayModerate}
				{#if !view.erased}
					<MenuItem onSelect={() => erasing?.ask(id)}>Erase personal data</MenuItem>
				{/if}
				<MenuSeparator flush />
				<MenuItem danger onSelect={() => (deleting = true)}>Delete</MenuItem>
			{/if}
		</ActionsMenu>
		{#if view.mayModerate}
			<Button
				variant="outline"
				onclick={() =>
					void changeSubmissions(handle, isSpam ? 'restore' : 'spam', [id], () => void load())}
			>
				{isSpam ? 'Restore to inbox' : 'Mark as spam'}
			</Button>
		{/if}
		{#if view.email && !isSpam}
			<Button
				href="mailto:{encodeURIComponent(view.email)}?subject={encodeURIComponent(
					`Re: ${view.subject ?? view.form.title}`,
				)}"
			>
				Reply by email
			</Button>
		{/if}
	</PageHeader>
	<ExportStatus {csv} />
	{#if view.delivery === 'failed' && !isSpam && !dismissed}
		<Card padding={6} class="mb-4">
			<Alert variant="warning" title="Submission saved">
				Delivery failed for {people(view.letters.failedFor, view.letters.failed)}.
			</Alert>
			<div class="mt-4 flex gap-2">
				{#if view.mayModerate}
					<Button disabled={retrying} onclick={() => void retry()}>
						{retrying ? 'Sending…' : 'Retry delivery'}
					</Button>
				{/if}
				<Button
					variant="outline"
					onclick={() => {
						dismissed = true;
						document.getElementById('main')?.focus();
					}}
				>
					Dismiss
				</Button>
			</div>
		</Card>
	{/if}
	<Card as="section" padding={6} aria-labelledby="submission-subject">
		<div class="flex flex-wrap items-start justify-between gap-4">
			<h2 id="submission-subject" class="font-display text-2xl font-semibold wrap-anywhere">
				{view.subject ?? 'Answers'}
			</h2>
			<Badge>{isSpam ? 'Spam' : 'Received'}</Badge>
		</div>
		<p class="mt-3 text-muted-foreground">
			{[formatMoment(view.submitted), view.page, view.locale.toUpperCase()]
				.filter(Boolean)
				.join(' · ')}
		</p>
		{#if isSpam}
			<p class="mt-3 text-muted-foreground">
				Hidden from the inbox. Restoring this submission will not send another email.
			</p>
		{/if}
		{#if view.erased}
			<p class="mt-4 border-t pt-5">
				Personal data was erased. Only the date, the form and the language are left.
			</p>
		{:else if answers.length > 0}
			<dl class="mt-4 grid gap-x-6 gap-y-4 border-t pt-5 sm:grid-cols-2">
				{#each answers as { id, type, label, text, removed } (id)}
					<div class={['min-w-0', wide.has(type) && 'sm:col-span-2']}>
						<dt class="text-muted-foreground">
							{label}{#if removed}{' '}· No longer in the form{/if}
						</dt>
						<dd class="mt-1 font-medium wrap-anywhere whitespace-pre-wrap">{text}</dd>
					</div>
				{/each}
			</dl>
		{/if}
		<dl class="mt-5 border-t pt-5">
			<dt class="text-muted-foreground">Notification</dt>
			<dd class="mt-1 font-medium wrap-anywhere">{letterText(view)}</dd>
		</dl>
	</Card>
{:else if result.status === 404}
	<NotFound thing="Submission" />
{:else}
	<TableState title="Unable to load the submission" message={result.message} onretry={load} />
{/if}

<EraseData bind:this={erasing} {handle} onerased={() => void load()} />
<AlertDialog
	bind:open={deleting}
	destructive
	title="Delete this submission?"
	description="The answers are deleted for good. This cannot be undone."
	confirm="Delete"
	onconfirm={() => void remove()}
/>
