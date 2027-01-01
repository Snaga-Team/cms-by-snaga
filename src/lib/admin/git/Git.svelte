<script lang="ts">
	import BadgeCheck from '@lucide/svelte/icons/badge-check';
	import { toast } from 'svelte-sonner';
	import type {
		GitCommit,
		GitPush,
		GitReady,
		GitRefresh,
		GitView,
		PushResult,
	} from '../../server/git/git-types.ts';
	import type { FileChange, GitProblem } from '../../server/git/git-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { count, formatAgo, formatMoment } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import { captionClass } from '../ui/Caption.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Checkbox from '../ui/Checkbox.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Label from '../ui/Label.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import Textarea from '../ui/Textarea.svelte';
	import GitFile from './GitFile.svelte';

	let failure = $state<string>();
	let view = $state.raw<GitView>();
	/** What the person chose, by path. A file that is another one by now is not chosen any more. */
	let chosen = $state.raw<Record<string, string>>({});
	let title = $state('');
	let description = $state('');
	let skipCi = $state(false);
	let titleError = $state<string>();
	let problem = $state.raw<{ text: string; paths: string[] }>();
	let busy = $state<'commit' | 'push' | 'refresh'>();
	/** The open dialogs. */
	let file = $state.raw<string>();
	let commit = $state.raw<GitCommit>();

	const ready = $derived(view && view.problem === undefined ? view : undefined);
	const files = $derived(ready?.files ?? []);
	const selected = $derived(files.filter(({ path, seen }) => chosen[path] === seen));
	/** Nothing is being prepared, but commits wait for the remote. */
	const pending = $derived(ready && ready.ahead > 0 && selected.length === 0);

	function show(next: GitView) {
		view = next;
		changes.git++;
	}
	async function load() {
		failure = undefined;
		view = undefined;
		const result = await api('GET', 'git');
		if (result.ok) view = result.data;
		else failure = result.message;
	}
	void load();

	function choose(changed: FileChange[], on: boolean) {
		const next = Object.fromEntries(selected.map(({ path, seen }) => [path, seen]));
		for (const { path, seen } of changed) {
			if (on) next[path] = seen;
			else delete next[path];
		}
		chosen = next;
	}
	function clear() {
		chosen = {};
		title = '';
		description = '';
		skipCi = false;
		titleError = undefined;
		problem = undefined;
	}

	/** A refusal that comes with the current state. */
	function refused(result: ApiResult<unknown> & { ok: false }) {
		const details = result.details as { current?: GitView; paths?: string[] } | undefined;
		if (details?.current) show(details.current);
		problem = { text: result.message, paths: details?.paths ?? [] };
	}

	function report(result: PushResult, sent: number, committed: boolean) {
		if (!ready) return;
		const rest = files.length > 0 ? ` · ${count(files.length, 'changed file')} left` : '';
		if (result === 'sent') {
			toast.success(`${count(sent, 'commit')} sent to ${ready.branch}`);
			return;
		}
		toast.warning(committed ? 'Committed locally · Push failed' : 'Push failed', {
			description: `${ready.ahead} ahead${rest}`,
			action: result === 'failed' ? { label: 'Retry push', onClick: () => void push() } : undefined,
		});
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (busy || !ready) return;
		problem = undefined;
		titleError = title.trim() ? undefined : 'Title is required';
		if (titleError) {
			document.getElementById('commit-title')?.focus();
			return;
		}
		busy = 'commit';
		const { head, ahead } = ready;
		const result = await api('POST', 'git/commit', {
			head,
			files: selected.map(({ path, seen }) => ({ path, seen })),
			title,
			description,
			skipCi,
		});
		busy = undefined;
		if (!result.ok) {
			titleError = result.errors.find(({ handle }) => handle === 'title')?.message;
			if (!titleError) refused(result);
			return;
		}
		clear();
		show(result.data.view);
		report(result.data.result, ahead + 1, true);
	}

	async function push() {
		if (busy || !ready) return;
		problem = undefined;
		busy = 'push';
		const { head, ahead } = ready;
		const result = await api('POST', 'git/push', { head });
		busy = undefined;
		if (!result.ok) return refused(result);
		show(result.data.view);
		report(result.data.result, ahead, false);
	}

	async function refresh() {
		if (busy) return;
		problem = undefined;
		busy = 'refresh';
		const result = await api('POST', 'git/refresh');
		busy = undefined;
		if (!result.ok) return refused(result);
		show(result.data.view);
		if (result.data.view.problem === undefined && !result.data.reached) {
			problem = {
				text: 'The remote did not answer. The list of files is up to date, the branch may not be.',
				paths: [],
			};
		}
	}

	const problems: Record<GitProblem, { title: string; text: string }> = {
		'not-set': {
			title: 'Git is not set up',
			text: 'Ask the person who runs the server to set the branch in GIT_BRANCH.',
		},
		'no-git': {
			title: 'Git is not installed',
			text: 'Ask the person who runs the server to install it.',
		},
		'no-repository': {
			title: 'The site is not in a Git repository',
			text: 'The server cannot read a repository around the site folder. Its log says why.',
		},
		'no-remote': {
			title: 'There is nowhere to push',
			text: 'The repository on the server has no remote called “origin”.',
		},
		'other-branch': {
			title: 'The server is on another branch',
			text: 'The CMS works only with the branch set in GIT_BRANCH. A developer has to switch to it.',
		},
		'no-commits': {
			title: 'The repository is empty',
			text: 'A developer has to make the first commit.',
		},
		busy: {
			title: 'Git is busy',
			text: 'Someone is working with the repository on the server, or a merge is not finished.',
		},
	};
	const states = {
		added: { letter: 'A', label: 'Added', class: 'text-success-text' },
		modified: { letter: 'M', label: 'Modified', class: 'text-warning-text' },
		deleted: { letter: 'D', label: 'Deleted', class: 'text-danger-text' },
	};
	const mono = captionClass({ tracked: true });
	const initials = (name: string) =>
		name
			.split(/\s+/)
			.slice(0, 2)
			.map((word) => word[0]?.toUpperCase())
			.join('');
</script>

<PageHeader title="Git" context="Tools" />

{#if failure !== undefined}
	<Card as="section" padding={0}>
		<TableState title="Unable to load Git" message={failure} onretry={load} />
	</Card>
{:else if !view}
	<Skeleton class="h-60 w-full" />
{:else if view.problem !== undefined}
	<Card as="section" class="flex flex-col items-start gap-4">
		<div>
			<h2 class="text-base font-semibold">{problems[view.problem].title}</h2>
			<p class="mt-1 text-muted-foreground">{problems[view.problem].text}</p>
		</div>
		{#if view.problem !== 'not-set'}
			<Button variant="outline" onclick={load}>Refresh status</Button>
		{/if}
	</Card>
{:else}
	<div class="grid items-start gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
		<div class="flex min-w-0 flex-col gap-6">{@render edits(view)}{@render history(view)}</div>
		{@render panel(view)}
	</div>
{/if}

{#snippet edits({ files, mayCommit }: GitReady)}
	<Card as="section" aria-labelledby="edits">
		<h2 id="edits" class="text-base font-semibold">Edits</h2>
		{#if files.length === 0}
			<p class="mt-2 text-muted-foreground">No changes. Everything you can see is committed.</p>
		{:else}
			<div class={['mt-4 flex items-center gap-3 border-b pb-3', mono]}>
				{#if mayCommit}
					<Checkbox
						aria-label="Select all files"
						checked={selected.length === files.length}
						indeterminate={selected.length > 0 && selected.length < files.length}
						disabled={busy === 'commit'}
						onCheckedChange={() => choose(files, selected.length < files.length)}
					/>
					<span role="status">Changes / {selected.length} of {files.length} selected</span>
				{:else}
					<span>Changes / {files.length}</span>
				{/if}
			</div>
			<ul class="mt-2" aria-label="Changed files">
				{#each files as change (change.path)}
					<li class="flex items-center gap-3 py-1.5">
						{#if mayCommit}
							<Checkbox
								aria-label="Select {change.path}"
								checked={chosen[change.path] === change.seen}
								disabled={busy === 'commit'}
								onCheckedChange={(on) => choose([change], on)}
							/>
						{/if}
						<span
							class={['w-3 shrink-0 font-mono font-semibold', states[change.state].class]}
							title={states[change.state].label}
						>
							<span aria-hidden="true">{states[change.state].letter}</span>
							<span class="sr-only">{states[change.state].label}</span>
						</span>
						<button
							type="button"
							class="min-w-0 cursor-pointer text-left font-medium wrap-anywhere underline-offset-4 hover:underline"
							onclick={() => (file = change.path)}
						>
							{change.path}
						</button>
						{#if change.added !== undefined}
							<span class="flex shrink-0 gap-2">
								<span class="text-success-text">+{change.added}</span>
								<span class="text-danger-text">−{change.removed}</span>
							</span>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</Card>
{/snippet}

{#snippet history({ commits }: GitReady)}
	<Card as="section" aria-labelledby="commits">
		<h2 id="commits" class="text-base font-semibold">Recent commits</h2>
		<ul class="mt-4 flex flex-col gap-2">
			{#each commits as item (item.id)}
				<li class="flex items-center gap-3 border p-2.5">
					<span
						class="flex size-8 shrink-0 items-center justify-center self-start bg-muted text-xs text-muted-foreground"
						aria-hidden="true"
					>
						{initials(item.by)}
					</span>
					<div class="min-w-0 flex-1">
						<div class="flex flex-wrap items-center gap-2">
							<p class="font-medium wrap-anywhere">{item.title}</p>
							<span class="bg-secondary px-2 py-0.5 text-xs">{item.short}</span>
							{#if !item.sent}<Badge>Not sent</Badge>{/if}
						</div>
						{#if item.description}
							<p class="line-clamp-2 text-xs text-muted-foreground">{item.description}</p>
						{/if}
						<p class="mt-1 text-xs text-muted-foreground">
							By {item.by}, {formatAgo(item.at).toLowerCase()}
						</p>
					</div>
					<Button
						variant="outline"
						size="sm"
						aria-label="Review {item.title}"
						onclick={() => (commit = item)}
					>
						Review
					</Button>
				</li>
			{/each}
		</ul>
	</Card>
{/snippet}

{#snippet refreshButton()}
	<Button variant="outline" onclick={refresh} disabled={busy !== undefined}>
		{busy === 'refresh' ? 'Refreshing…' : 'Refresh status'}
	</Button>
{/snippet}

{#snippet panel({ branch, ahead, behind, mayCommit }: GitReady)}
	<Card as="section" class="flex flex-col gap-4" aria-label="Branch">
		<p class={mono}>{branch} / {ahead} ahead / {behind} behind</p>
		{#if problem}
			<Alert variant="warning" title={problem.text}>
				{#if problem.paths.length > 0}
					<p>Look at them and select them again:</p>
					<ul>
						{#each problem.paths as path (path)}<li class="wrap-anywhere">{path}</li>{/each}
					</ul>
				{/if}
			</Alert>
		{/if}
		{#if behind > 0}
			<div>
				<h2 class="font-display text-2xl font-semibold">Remote is ahead</h2>
				<p class="mt-2">
					{branch} has {count(behind, 'commit')} that this server does not have. A developer has to bring
					them here first. Then refresh the status.
				</p>
			</div>
			<div>{@render refreshButton()}</div>
		{:else if pending || !mayCommit}
			<div>
				<h2 class="font-display text-2xl font-semibold">
					{ahead > 0 ? 'Push pending' : 'All commits are sent'}
				</h2>
				{#if ahead > 0 && mayCommit}
					<p class="mt-2">
						{count(ahead, 'commit')} saved on this server only. Push sends {ahead === 1
							? 'it'
							: 'all of them'} to {branch}.
					</p>
				{:else if ahead > 0}
					<p class="mt-2">{count(ahead, 'commit')} saved on this server only.</p>
				{/if}
			</div>
			<div class="flex flex-wrap gap-2">
				{#if ahead > 0 && mayCommit}
					<Button onclick={push} disabled={busy !== undefined}>
						{busy === 'push' ? 'Pushing…' : 'Retry push'}
					</Button>
				{/if}
				{@render refreshButton()}
			</div>
		{:else if files.length === 0}
			<p>All commits are sent.</p>
			<div>{@render refreshButton()}</div>
		{:else}
			<form class="flex flex-col gap-4" onsubmit={save} novalidate>
				<Field id="commit-title" label="Title" error={titleError}>
					{#snippet children(control)}
						<Input {...control} bind:value={title} maxlength={200} required autocomplete="off" />
					{/snippet}
				</Field>
				<Field id="commit-description" label="Description">
					{#snippet children(control)}
						<Textarea {...control} bind:value={description} maxlength={5000} />
					{/snippet}
				</Field>
				<div class="flex items-center gap-3">
					<Checkbox id="commit-skip" bind:checked={skipCi} />
					<Label for="commit-skip">Prefix [skip ci]</Label>
				</div>
				<div class="flex gap-2 border p-2.5" role="status">
					<BadgeCheck class="size-5 shrink-0" aria-hidden="true" />
					<div>
						{#if selected.length === 0}
							<p class="font-medium">No files selected</p>
							<p class="text-muted-foreground">Select files for the next commit.</p>
						{:else}
							<p class="font-medium">{count(ahead + 1, 'commit')} will be sent</p>
							<p class="text-muted-foreground">
								{ahead > 0
									? `${count(ahead, 'pending commit')} plus the new commit.`
									: `${count(selected.length, 'file')} in the new commit.`}
							</p>
						{/if}
					</div>
				</div>
				<div class="flex flex-wrap gap-2">
					<Button type="submit" disabled={busy !== undefined || selected.length === 0}>
						{busy === 'commit' ? 'Sending…' : `Commit & push to ${branch}`}
					</Button>
					<Button variant="outline" onclick={clear} disabled={busy !== undefined}>Cancel</Button>
				</div>
			</form>
		{/if}
	</Card>
{/snippet}

{#if file !== undefined}
	<GitFile
		path={file}
		bind:open={() => file !== undefined, (open) => !open && (file = undefined)}
	/>
{/if}
{#if commit}
	<Dialog
		bind:open={() => commit !== undefined, (open) => !open && (commit = undefined)}
		title={commit.title}
		description="By {commit.by}, {formatMoment(commit.at)}"
	>
		<p class="whitespace-pre-wrap wrap-anywhere">{commit.description || 'No description.'}</p>
		<Caption verbatim class="mt-4 wrap-anywhere">{commit.id}</Caption>
		{#snippet footer()}
			<Button variant="outline" onclick={() => (commit = undefined)}>Close</Button>
		{/snippet}
	</Dialog>
{/if}
