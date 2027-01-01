<script lang="ts">
	import { goto } from '$app/navigation';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import type {
		WpCheck,
		WpChoiceView,
		WpImportView,
	} from '../../server/import/wordpress/wordpress-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { localeName } from '../content/draft-form.svelte.ts';
	import { count, formatDate } from '../format.ts';
	import NotFound from '../NotFound.svelte';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import TabLinks from '../ui/TabLinks.svelte';
	import type { ImportStepId } from './import-steps.ts';
	import ImportStep from './ImportStep.svelte';
	import { forgetChoice, keepChoice, keptChoice } from './kept-choice.ts';
	import { Choice } from './wordpress-choice.svelte.ts';
	import WordPressChoose from './WordPressChoose.svelte';
	import WordPressEntries from './WordPressEntries.svelte';
	import WordPressOverview from './WordPressOverview.svelte';

	/** What was found in an export of WordPress. */
	let { id, tab }: { id: string; tab: 'overview' | 'choose' | 'entries' } = $props();

	let result = $state.raw<ApiResult<WpImportView>>();
	let deleting = $state(false);
	let answer = $state.raw<ApiResult<WpChoiceView>>();
	/** Made once: an answer that comes later must not undo what the person changed. */
	let choice = $state.raw<Choice>();
	let check = $state.raw<WpCheck>();
	let sending = $state(false);

	const view = $derived(result?.ok ? result.data : undefined);
	const review = $derived(view?.review);
	const link = $derived(`/admin/import/wordpress/${id}`);
	const isChecking = $derived(check?.state === 'running');
	/** Whoever cannot choose looks at the entries as a part of the review. */
	const step = $derived<ImportStepId>(
		isChecking && tab !== 'overview'
			? 'check'
			: tab === 'choose' || (tab === 'entries' && choice)
				? 'choose'
				: 'review',
	);
	const links = $derived({
		upload: '/admin/import/wordpress/upload',
		review: link,
		choose: choice ? `${link}/choose` : undefined,
		check: check?.state === 'done' ? `/admin/import/${check.import}` : undefined,
	});
	const titles: Partial<Record<ImportStepId, string>> = {
		review: 'What is in the export',
		choose: 'Choose what to move',
		check: 'Check before the import',
	};
	const tabs = $derived([
		choice
			? { value: 'choose', label: 'Types and fields', href: `${link}/choose` }
			: { value: 'overview', label: 'Overview', href: link },
		{ value: 'entries', label: 'Entries', href: `${link}/entries` },
	]);
	const name = $derived(
		view && (view.files.length > 1 ? count(view.files.length, 'file') : view.files[0]),
	);

	async function load() {
		result = await api('GET', `import/wordpress/${id}`);
	}
	void load();
	$effect(() => {
		if (view?.state !== 'reading') return;
		const timer = setInterval(async () => {
			const next = await api('GET', `import/wordpress/${id}`);
			// The server can be out of reach for a moment. It reads on without this page.
			if (next.ok || next.status === 404) result = next;
		}, 1000);
		return () => clearInterval(timer);
	});

	/** Undefined while nobody knows. */
	const mayChoose = $derived(
		answer && (answer.ok ? answer.data.mayCheck : answer.status === 403 ? false : undefined),
	);
	async function loadChoice() {
		const next = await api('GET', `import/wordpress/${id}/choice`);
		answer = next;
		if (!next.ok) return;
		check = next.data.check;
		// What was chosen and not checked yet is still in this tab of the browser.
		if (next.data.mayCheck) {
			choice ??= new Choice({ ...next.data, choice: keptChoice(id) ?? next.data.choice });
		}
	}
	$effect(() => {
		if (choice && !isChecking) keepChoice(id, choice.value);
	});
	const isRead = $derived(review !== undefined);
	$effect(() => {
		// Another tab brings the same id once more, which is no reason to ask again.
		if (isRead) untrack(() => void loadChoice());
	});
	$effect(() => {
		if (check?.state !== 'running') return;
		const timer = setInterval(async () => {
			const next = await api('GET', `import/wordpress/${id}/choice`);
			if (!next.ok || check?.state !== 'running') return;
			check = next.data.check;
			// Whoever waits here wants to see it.
			if (check?.state === 'done') await goto(`/admin/import/${check.import}`);
		}, 1000);
		return () => clearInterval(timer);
	});

	async function send() {
		if (!choice || sending) return;
		sending = true;
		const sent = await api('POST', `import/wordpress/${id}/check`, choice.value);
		if (sent.ok) {
			check = { state: 'running' };
			// The server has it now.
			forgetChoice(id);
			if (tab !== 'choose') await goto(`${link}/choose`);
		} else {
			toast.error('The entries were not checked', { description: sent.message });
		}
		sending = false;
	}

	async function remove() {
		const answer = await api('DELETE', `import/wordpress/${id}`);
		if (!answer.ok) {
			return void toast.error('The export was not deleted', { description: answer.message });
		}
		forgetChoice(id);
		toast.success('Export deleted');
		await goto('/admin/import');
	}
</script>

{#if result?.ok === false && result.status === 404}
	<NotFound thing="Checked file" />
{:else}
	<ImportStep
		source="wordpress"
		{step}
		{links}
		title={titles[step]!}
		note={view &&
			`${review?.site.title ? `${review.site.title} · ` : ''}${name} · ${localeName(view.locale)} · Kept until ${formatDate(view.expires)}`}
		{actions}
		back={step === 'review'
			? { href: '/admin/import/wordpress/upload', label: 'Upload another export' }
			: step === 'choose'
				? { href: link, label: 'Back' }
				: undefined}
		next={view && view.state !== 'reading' && choice && !isChecking ? next : undefined}
	>
		{#if view && review}
			{#if step === 'check'}
				<div role="status">
					<Alert variant="info" title="The entries are being checked">
						<p>You can close this page, the work goes on. Nothing is written to the site.</p>
					</Alert>
				</div>
			{:else if tab === 'overview'}
				<WordPressOverview {review} {link} {mayChoose} />
			{:else}
				{#if choice || tab === 'entries'}
					<TabLinks label="Export" {tabs} current={tab} row />
				{/if}
				{#if tab === 'entries'}
					<WordPressEntries {id} {review} {choice} disabled={sending} />
				{:else if choice}
					<WordPressChoose {choice} {check} {link} />
				{:else if mayChoose === false}
					<Alert variant="info" title="You can’t move these entries">
						<p>Only the person who uploaded the export can do it.</p>
					</Alert>
				{:else if answer?.ok === false}
					<Card padding={0}>
						<TableState
							title="The choice could not be loaded"
							message={answer.message}
							onretry={loadChoice}
						/>
					</Card>
				{:else}
					<Skeleton class="h-60 w-full" />
				{/if}
			{/if}
		{:else if view?.state === 'refused'}
			<Alert title="The export was not accepted"><p>{view.refusal}</p></Alert>
		{:else if view}
			<div role="status">
				<Alert variant="info" title="The export is being read">
					<p>A large site takes a few minutes. You can close this page, the work goes on.</p>
				</Alert>
			</div>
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
	{#if view && view.state !== 'reading' && !isChecking}
		<Button variant="outline" class="text-danger-text" onclick={() => (deleting = true)}>
			Delete export
		</Button>
	{/if}
{/snippet}
{#snippet next()}
	{#if step === 'review'}
		<Button size="lg" href="{link}/choose">Choose what to move</Button>
	{:else if choice}
		<Button size="lg" disabled={sending || choice.total === 0 || !choice.isReady} onclick={send}>
			Check {count(choice.total, 'entry', 'entries')}
		</Button>
	{/if}
{/snippet}

<AlertDialog
	bind:open={deleting}
	title="Delete this export?"
	description="The uploaded files and what was found in them are deleted. The site does not change."
	confirm="Delete"
	destructive
	onconfirm={() => void remove()}
/>
