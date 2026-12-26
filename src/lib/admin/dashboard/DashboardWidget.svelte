<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import Settings2 from '@lucide/svelte/icons/settings-2';
	import X from '@lucide/svelte/icons/x';
	import { untrack } from 'svelte';
	import type {
		ActionsData,
		CountsData,
		EntriesData,
		LiveData,
		StatData,
		SubmissionsData,
		UpdatesData,
	} from '../../server/dashboard/dashboard-types.ts';
	import type { GitView } from '../../server/git/git-types.ts';
	import { isConfigurable, widgets, type Widget } from '../../widgets.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import Button from '../ui/Button.svelte';
	import { captionClass } from '../ui/Caption.svelte';
	import Corners from '../ui/Corners.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import CountLinks from './CountLinks.svelte';
	import WidgetActions from './WidgetActions.svelte';
	import WidgetEntries from './WidgetEntries.svelte';
	import WidgetGit from './WidgetGit.svelte';
	import WidgetStat from './WidgetStat.svelte';
	import WidgetSubmissions from './WidgetSubmissions.svelte';

	interface Props {
		widget: Widget;
		editing: boolean;
		/** The person holds it with the mouse. */
		lifted: boolean;
		onhold: (event: PointerEvent) => void;
		onkey: (event: KeyboardEvent) => void;
		onconfigure: () => void;
		onremove: () => void;
	}
	let { widget, editing, lifted, onhold, onkey, onconfigure, onremove }: Props = $props();

	const { type } = $derived(widget);
	const { title } = $derived(widgets[type]);
	const id = $props.id();

	/** All or Mine, until the page is left. The layout says what it starts with. */
	let mineHere = $state<boolean>();
	const mine = $derived(mineHere ?? widget.mine ?? false);
	$effect(() => {
		void widget.mine;
		mineHere = undefined;
	});

	const path = $derived.by(() => {
		if (type === 'git') return 'git';
		const query = new URLSearchParams();
		if (type === 'recent' && widget.collection) query.set('collection', widget.collection);
		if (type === 'recent' && mine) query.set('mine', '1');
		if (type === 'submissions' && widget.form) query.set('form', widget.form);
		return `dashboard/widgets/${type}?${query}`;
	});

	type Data =
		| { type: 'entries' | 'published' | 'assets' | 'outdated' | 'drafts'; data: StatData }
		| { type: 'attention' | 'seo' | 'breakdown'; data: CountsData }
		| { type: 'recent' | 'unfinished'; data: EntriesData }
		| { type: 'live'; data: LiveData }
		| { type: 'submissions'; data: SubmissionsData }
		| { type: 'actions'; data: ActionsData }
		| { type: 'git'; data: GitView }
		| { type: 'updates'; data: UpdatesData };

	let result = $state.raw<ApiResult<unknown>>();
	const shown = $derived(result?.ok ? ({ type, data: result.data } as Data) : undefined);
	let latest = 0;
	async function load() {
		const request = ++latest;
		const next = await api('GET', path);
		if (request === latest) result = next;
	}
	$effect(() => {
		void [path, changes.entries, changes.git];
		untrack(() => void load());
	});
	$effect(() => {
		if (type !== 'live') return;
		// Nobody tells when people come and go.
		const timer = setInterval(() => void load(), 60_000);
		return () => clearInterval(timer);
	});
	function retry() {
		result = undefined;
		void load();
	}

	let details = $state(false);
	const hasDetails = $derived(
		shown !== undefined &&
			'groups' in shown.data &&
			shown.data.groups.some(({ rows }) => rows.length > 0),
	);
	const hasCorners = $derived(type === 'recent' || type === 'attention');
	const footer = $derived(
		type === 'git'
			? { label: 'Review changes', href: '/admin/git' }
			: type === 'updates'
				? { label: 'Open Utilities', href: '/admin/utilities' }
				: undefined,
	);
	const allHref = $derived.by(() => {
		const query = new URLSearchParams();
		if (widget.collection) query.set('collection', widget.collection);
		if (mine) query.set('author', 'me');
		return `/admin/entries${query.size > 0 ? `?${query}` : ''}`;
	});
	const linkClass = 'text-xs font-medium text-primary-text hover:underline';
	const mono = captionClass({ tracked: true });
</script>

<section
	aria-labelledby={id}
	class={[
		'relative flex h-full flex-col border bg-card text-card-foreground',
		lifted && 'border-foreground',
	]}
>
	<div class="flex min-w-0 flex-1 flex-col gap-4 p-5">
		<div class="flex h-6 shrink-0 items-center gap-2">
			{#if editing}
				<button
					type="button"
					data-handle={type}
					aria-label="Move {title}"
					aria-describedby="dashboard-hint"
					onpointerdown={onhold}
					onkeydown={onkey}
					class="-ml-1 inline-flex size-6 shrink-0 cursor-grab touch-none items-center justify-center hover:bg-muted"
				>
					<GripVertical class="size-4" aria-hidden="true" />
				</button>
			{/if}
			<h2 {id} class={['min-w-0 flex-1 truncate', mono]}>{title}</h2>
			{#if editing}
				{#if isConfigurable(type)}
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label="Set up {title}"
						data-configure={type}
						onclick={onconfigure}
					>
						<Settings2 aria-hidden="true" />
					</Button>
				{/if}
				<Button variant="ghost" size="icon-sm" aria-label="Remove {title}" onclick={onremove}>
					<X aria-hidden="true" />
				</Button>
			{:else if type === 'recent'}
				<div class="flex" role="group" aria-label="Whose entries">
					{#each [false, true] as value (value)}
						<button
							type="button"
							aria-pressed={mine === value}
							onclick={() => (mineHere = value)}
							class="h-6 cursor-pointer px-2.5 text-xs font-medium hover:bg-muted aria-pressed:bg-secondary"
						>
							{value ? 'Mine' : 'All'}
						</button>
					{/each}
				</div>
				<a href={allHref} class={linkClass}>View all</a>
			{:else if type === 'unfinished'}
				<a href="/admin/entries?status=draft&author=me" class={linkClass}>My drafts</a>
			{:else if type === 'submissions'}
				<span class={mono}>7 days</span>
			{:else if shown?.type === 'git' && shown.data.problem === undefined}
				<span class={[mono, 'max-w-32 truncate']}>{shown.data.branch}</span>
			{:else if hasDetails}
				<Button
					variant="ghost"
					size="icon-sm"
					aria-label="{title}: details"
					onclick={() => (details = true)}
				>
					<Maximize2 aria-hidden="true" />
				</Button>
			{/if}
		</div>
		<!-- While the layout is edited, a widget is only a thing to move. -->
		<div class="min-w-0 flex-1" inert={editing} aria-busy={result === undefined}>
			{#if result === undefined}
				<p class="sr-only">Loading…</p>
				<Skeleton class="w-2/3" />
				<Skeleton class="mt-3 w-1/2" />
			{:else if !result.ok}
				{#if result.status === 404}
					<p>This is no longer available. Choose something else in Edit layout.</p>
				{:else}
					<p role="alert">Could not load this widget</p>
					<button
						type="button"
						aria-label="Retry {title}"
						class={['mt-2 cursor-pointer', linkClass]}
						onclick={retry}
					>
						Retry
					</button>
				{/if}
			{:else if shown}
				<svelte:boundary>
					{@render body(shown)}
					{#snippet failed(_, reset)}
						<p role="alert">Could not show this widget</p>
						<button
							type="button"
							aria-label="Retry {title}"
							class={['mt-2 cursor-pointer', linkClass]}
							onclick={() => {
								retry();
								reset();
							}}
						>
							Retry
						</button>
					{/snippet}
				</svelte:boundary>
			{/if}
		</div>
	</div>
	{#if footer}
		<div class="border-t bg-secondary px-5 py-3" inert={editing}>
			<Button variant="outline" size="sm" href={footer.href}>{footer.label}</Button>
		</div>
	{/if}
	{#if hasCorners}<Corners />{/if}
</section>

{#snippet body(shown: Data)}
	{#if shown.type === 'attention' || shown.type === 'seo' || shown.type === 'breakdown'}
		{#if shown.data.rows.length > 0}
			<CountLinks rows={shown.data.rows} label={title} />
		{:else}
			<p>{shown.type === 'breakdown' ? 'No entries yet' : 'All caught up'}</p>
		{/if}
	{:else if shown.type === 'recent' || shown.type === 'unfinished'}
		{#if shown.data.rows.length > 0}
			<WidgetEntries
				rows={shown.data.rows}
				label={title}
				brief={shown.type === 'unfinished' || widget.width === 1}
			/>
		{:else}
			<p>
				{shown.type === 'unfinished'
					? 'Nothing is waiting for you'
					: mine
						? 'You have no entries yet'
						: 'No entries yet'}
			</p>
		{/if}
	{:else if shown.type === 'live'}
		{#if shown.data.rows.length > 0}
			<ul aria-label={title}>
				{#each shown.data.rows as row (row.id)}
					<li class="border-b">
						<a href={row.href} class="flex h-10 items-center gap-2 font-medium hover:bg-secondary">
							<span class="min-w-0 flex-1 truncate">{row.name} · {row.title}</span>
							<span class={mono}>{row.view}</span>
							<ArrowRight class="mr-1 size-4 shrink-0" aria-hidden="true" />
						</a>
					</li>
				{/each}
			</ul>
		{:else}
			<p>Nobody else is editing now</p>
		{/if}
	{:else if shown.type === 'submissions'}
		{#if shown.data.forms.length > 0}
			<WidgetSubmissions data={shown.data} />
		{:else}
			<p>No forms yet</p>
		{/if}
	{:else if shown.type === 'actions'}
		<WidgetActions data={shown.data} />
	{:else if shown.type === 'git'}
		<WidgetGit data={shown.data} />
	{:else if shown.type === 'updates'}
		{const { version, latest, isNewer, state } = $derived(shown.data)}
		<p class="font-medium">Snaga CMS {isNewer ? latest : version}</p>
		<p class={['mt-1', mono]}>
			{#if isNewer}
				New version · Current {version}
			{:else if state === 'unreleased'}
				Not released yet
			{:else if state === 'unknown'}
				Could not check for updates
			{:else}
				Up to date
			{/if}
		</p>
	{:else if 'groups' in shown.data}
		<WidgetStat {title} data={shown.data} bind:open={details} />
	{/if}
{/snippet}
