<script lang="ts" module>
	import { SvelteSet } from 'svelte/reactivity';

	/** Closed branches. They stay closed after a visit to a page. */
	const collapsed = new SvelteSet<string>();
</script>

<script lang="ts">
	import House from '@lucide/svelte/icons/house';
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { PAGES } from '../../admin-path.ts';
	import type { PageRow, PageTree } from '../../server/content/content-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { useFilters } from '../filters.svelte.ts';
	import { formatAgo } from '../format.ts';
	import { TreeDrag } from '../tree-drag.svelte.ts';
	import { branchOf, openRows, type Target } from '../tree-drag.ts';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Checkbox from '../ui/Checkbox.svelte';
	import Empty from '../ui/Empty.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import StatusBadge from '../ui/StatusBadge.svelte';
	import Table from '../ui/Table.svelte';
	import TableState from '../ui/TableState.svelte';
	import TableToolbar from '../ui/TableToolbar.svelte';
	import RowLink from '../ui/RowLink.svelte';
	import ChangeEntries from './ChangeEntries.svelte';
	import DeleteEntry from './DeleteEntry.svelte';
	import EntriesHeader from './EntriesHeader.svelte';
	import EntryLocales from './EntryLocales.svelte';
	import EntryMenu from './EntryMenu.svelte';
	import RedirectOption from '../seo/RedirectOption.svelte';
	import NotSetUp from './NotSetUp.svelte';
	import PageViews from './PageViews.svelte';
	import SelectionBar from '../SelectionBar.svelte';
	import TreeArea from '../TreeArea.svelte';
	import TreeCell from '../TreeCell.svelte';
	import TreeHandle from '../TreeHandle.svelte';
	import TreeMark from '../TreeMark.svelte';

	const filters = useFilters(['search']);
	const searching = $derived(filters.get('search') !== '');

	let result = $state.raw<ApiResult<PageTree>>();
	/** The last good answer. */
	let tree = $state.raw<PageTree>();
	let busy = $state(false);
	let latest = 0;

	async function load(search: string) {
		const request = ++latest;
		busy = true;
		const next = await api('GET', `collections/pages/tree?${new URLSearchParams({ search })}`);
		if (request !== latest) return;
		result = next;
		if (next.ok) tree = next.data;
		busy = false;
	}
	const reload = () => load(filters.get('search'));
	$effect(() => {
		void changes.entries;
		void load(filters.get('search'));
	});

	const all = $derived(result?.ok ? result.data.rows : []);
	const rows = $derived(searching ? all : openRows(all, (key) => collapsed.has(key)));

	let checked = $state.raw<string[]>([]);
	/** A page hidden by the search or gone is not selected any more. */
	const selected = $derived(all.filter(({ key }) => checked.includes(key)));
	const check = (key: string, on: boolean) =>
		(checked = on ? [...checked, key] : checked.filter((k) => k !== key));

	let header = $state<EntriesHeader>();
	let deletion = $state<DeleteEntry>();
	let change = $state<ChangeEntries>();

	let asking = $state.raw<{ row: PageRow; target: Target; live: number }>();
	let confirming = $state(false);
	let redirect = $state(true);
	let saving = $state(false);
	const drag = new TreeDrag<PageRow>({
		rows: () => rows,
		// Right after a search the screen still shows a part of the tree.
		mayStart: () => !saving && !busy && !searching,
		ondrop: move,
	});
	const titleOf = (key: string | undefined) => all.find((row) => row.key === key)?.title;

	function move(row: PageRow, target: Target, isSameParent: boolean) {
		const live = branchOf(all, row.key).filter(({ locales }) =>
			locales.some(({ status }) => status && status !== 'draft'),
		).length;
		if (isSameParent || live === 0) {
			void send(row, target, true);
			return;
		}
		asking = { row, target, live };
		redirect = true;
		confirming = true;
	}

	async function send({ key, title }: PageRow, { parent, before }: Target, redirect: boolean) {
		if (saving) return;
		saving = true;
		const answer = await api('POST', `collections/pages/entries/${key}/move`, {
			parent,
			before,
			seen: tree?.version,
			redirect,
		});
		if (answer.ok) {
			if (parent) collapsed.delete(parent);
			toast.success(`“${title}” moved`);
		} else {
			toast.error('The page was not moved', { description: answer.message });
		}
		await reload();
		saving = false;
		await tick();
		document.getElementById(`move-${key}`)?.focus();
	}
</script>

{#if result?.status === 404}
	<NotSetUp />
{:else}
	<EntriesHeader
		bind:this={header}
		collection={PAGES}
		title={tree?.title ?? 'Pages'}
		createIn={tree?.createIn}
		route="/{'{slug}'}"
		mayManage={tree?.mayManage ?? false}
		seesBlueprint={tree?.seesBlueprint ?? false}
	/>

	{#if selected.length > 0}
		<SelectionBar
			count={selected.length}
			mayPublish={!!tree?.publishIn.length}
			mayDelete={selected.some(({ mayDelete }) => mayDelete)}
			onaction={(action) => change?.ask(action, selected)}
			onclear={() => (checked = [])}
		>
			<PageViews view="tree" />
		</SelectionBar>
	{:else}
		<TableToolbar search={filters.typed} placeholder="Search pages…" onsearch={filters.search}>
			<PageViews view="tree" />
		</TableToolbar>
	{/if}

	<TreeArea {drag}>
		<Table
			label="Page tree"
			{busy}
			state={result && (!result.ok || rows.length === 0) ? state : undefined}
		>
			{#snippet head()}
				<th class="w-8">
					<Checkbox
						aria-label="Select all pages"
						checked={rows.length > 0 && selected.length === all.length}
						indeterminate={selected.length > 0 && selected.length < all.length}
						disabled={rows.length === 0}
						onCheckedChange={(on) => (checked = on ? all.map(({ key }) => key) : [])}
					/>
				</th>
				<th class="pl-7!">Title</th>
				<th>Status</th>
				<th>Locales</th>
				<th>Author</th>
				<th>Updated</th>
				<th><span class="sr-only">Actions</span></th>
			{/snippet}
			{#if !result}
				{#each { length: 5 } as _, index (index)}
					<tr>
						{#each { length: 7 } as _, cell (cell)}
							<td><Skeleton class={cell === 0 ? 'w-4' : cell === 1 ? 'w-60' : 'w-24'} /></td>
						{/each}
					</tr>
				{/each}
			{/if}
			{#each rows as row (row.key)}
				{const { depth, nested } = $derived(row.place)}
				{const isOpen = $derived(searching || !collapsed.has(row.key))}
				<tr
					data-key={row.key}
					class={[
						'group relative',
						checked.includes(row.key) ? 'bg-accent' : 'hover:bg-secondary',
						drag.classOf(row.key),
					]}
				>
					<td class="relative z-1">
						<Checkbox
							aria-label="Select {row.title}"
							checked={checked.includes(row.key)}
							onCheckedChange={(on) => check(row.key, on)}
						/>
					</td>
					<td class="relative w-2/5 max-w-0 min-w-60">
						<TreeCell
							{depth}
							nested={nested > 0}
							{isOpen}
							label="Pages in {row.title}"
							disabled={searching}
							ontoggle={() =>
								collapsed.has(row.key) ? collapsed.delete(row.key) : collapsed.add(row.key)}
						>
							{#snippet icon()}
								{#if row.isHome}
									<House class="size-4 text-muted-foreground" aria-label="Home page" />
								{/if}
							{/snippet}
							<div class="min-w-0">
								<RowLink
									href="/admin/pages/{row.key}?locale={row.locale}"
									draggable="false"
									class={['block truncate font-medium', !row.found && 'text-muted-foreground']}
								>
									{row.title}
								</RowLink>
								<p class="truncate font-mono text-xs text-muted-foreground">
									{row.address ? decodeURI(row.address) : 'No address yet'}
								</p>
							</div>
						</TreeCell>
					</td>
					<td>
						<StatusBadge status={row.status} inReview={row.inReview} broken={row.broken} />
						<TreeMark {drag} key={row.key} />
					</td>
					<td><EntryLocales locales={row.locales} /></td>
					<td class="max-w-40 truncate">{row.author ?? '—'}</td>
					<Caption as="td">
						{formatAgo(row.updated)}
					</Caption>
					<td class="relative z-1 w-20">
						<div class="flex items-center justify-end">
							{#if row.mayMove && !searching}<TreeHandle {drag} {row} />{/if}
							<EntryMenu
								collection={PAGES}
								{row}
								publishIn={tree?.publishIn ?? []}
								onaddchild={tree?.createIn ? () => header?.create(row.key) : undefined}
								onunpublish={() => change?.ask('unpublish', [row])}
								ondelete={() => deletion?.ask({ collection: PAGES, nested, ...row })}
							/>
						</div>
					</td>
				</tr>
			{/each}
			{#snippet footer()}
				<Caption role="status">
					{searching ? `${all.filter(({ found }) => found).length} of ${tree?.all}` : tree?.all}
					{tree?.all === 1 ? 'page' : 'pages'}
				</Caption>
			{/snippet}
		</Table>
	</TreeArea>
	<DeleteEntry
		bind:this={deletion}
		hasPages
		ondeleted={() => document.getElementById('main')?.focus()}
	/>
	<ChangeEntries
		bind:this={change}
		collection={PAGES}
		hasPages
		publishIn={tree?.publishIn ?? []}
		ondone={(keys) => (checked = checked.filter((key) => !keys.includes(key)))}
	/>
	<AlertDialog
		bind:open={confirming}
		title="Move “{asking?.row.title}” {asking?.target.parent
			? `under “${titleOf(asking.target.parent)}”`
			: 'to the top level'}?"
		description={asking?.live === 1
			? 'One published page gets a new address at once.'
			: `${asking?.live} published pages get new addresses at once.`}
		confirm="Move page"
		onconfirm={() => asking && void send(asking.row, asking.target, redirect)}
	>
		<RedirectOption
			id="move-redirect"
			bind:checked={redirect}
			label={asking?.live === 1
				? 'Redirect the old address to the new one'
				: 'Redirect the old addresses to the new ones'}
		/>
	</AlertDialog>
{/if}

{#snippet state()}
	{#if result && !result.ok}
		<TableState
			title="Unable to load pages"
			message={result.message}
			onretry={() => void reload()}
		/>
	{:else if searching}
		<Empty title="No matching pages" text="Try another name or clear the search.">
			<Button variant="outline" onclick={filters.clear}>Clear search</Button>
		</Empty>
	{:else}
		<Empty
			title="No pages yet"
			text={tree?.createIn ? 'Create the first one with New page.' : 'Nobody has created one.'}
		/>
	{/if}
{/snippet}
