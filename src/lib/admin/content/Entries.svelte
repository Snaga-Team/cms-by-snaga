<script lang="ts">
	import { adminPath, PAGES, thingOf, thingsOf } from '../../admin-path.ts';
	import type { EntryList } from '../../server/content/content-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { useFilters } from '../filters.svelte.ts';
	import { formatAgo, formatDate } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Button from '../ui/Button.svelte';
	import Checkbox from '../ui/Checkbox.svelte';
	import Empty from '../ui/Empty.svelte';
	import Pagination from '../ui/Pagination.svelte';
	import Select from '../ui/Select.svelte';
	import StatusBadge, { statuses } from '../ui/StatusBadge.svelte';
	import RowLink from '../ui/RowLink.svelte';
	import ChangeEntries from './ChangeEntries.svelte';
	import DeleteEntry from './DeleteEntry.svelte';
	import EntriesHeader from './EntriesHeader.svelte';
	import EntryLocales from './EntryLocales.svelte';
	import EntryMenu from './EntryMenu.svelte';
	import NotFound from '../NotFound.svelte';
	import NotSetUp from './NotSetUp.svelte';
	import PageViews from './PageViews.svelte';
	import SelectionBar from '../SelectionBar.svelte';

	let { collection }: { collection: string } = $props();

	const filters = useFilters(['search', 'status', 'category', 'locale']);
	const { get: filter, link, show, clear } = filters;
	const things = $derived(thingsOf(collection));

	let result = $state<ApiResult<EntryList>>();
	let busy = $state(false);
	let latest = 0;

	/** The last good answer: keeps the title and the filters in place after an error. */
	let list = $state.raw<EntryList>();
	const AWAITING = { value: 'awaiting-review', label: 'Awaiting my review' };
	const statusOptions = $derived([
		...(list?.mayReview ? [AWAITING] : []),
		...Object.entries(statuses).map(([value, { label }]) => ({ value, label })),
		...((list?.locales.length ?? 0) > 1
			? [
					{ value: 'missing', label: 'Missing translation' },
					{ value: 'outdated', label: 'Outdated translation' },
				]
			: []),
	]);

	async function load(query: string) {
		const request = ++latest;
		busy = true;
		const next = await api('GET', `collections/${collection}/entries?${query}`);
		// A slow answer to an earlier filter must not replace a newer one.
		if (request !== latest) return;
		result = next;
		if (next.ok) list = next.data;
		busy = false;
	}
	$effect(() => {
		void changes.entries;
		void load(filters.query);
	});
	let header = $state<EntriesHeader>();
	let deletion = $state<DeleteEntry>();
	let change = $state<ChangeEntries>();
	const hasPages = $derived(list?.route !== undefined);

	const rows = $derived(result?.ok ? result.data.rows : []);
	let checked = $state.raw<string[]>([]);
	/** Only rows on the screen: nobody should change what they do not see. */
	const selected = $derived(rows.filter(({ key }) => checked.includes(key)));
	const check = (key: string, on: boolean) =>
		(checked = on ? [...checked, key] : checked.filter((k) => k !== key));
	$effect(() => {
		void filters.query;
		checked = [];
	});

	/** Someone who looks for what is not translated yet wants to start there. */
	const missingIn = $derived(filter('status') === 'missing' ? filter('locale') : '');

	const columns = $derived(7 + (list?.categories ? 1 : 0) + (list?.hasDate ? 1 : 0));
</script>

{#if result?.status === 404}
	{#if collection === PAGES}<NotSetUp />{:else}<NotFound thing="Collection" />{/if}
{:else}
	<EntriesHeader
		bind:this={header}
		{collection}
		title={list?.title ?? (collection === PAGES ? 'Pages' : collection)}
		createIn={list?.createIn}
		route={list?.route}
		mayManage={list?.mayManage ?? false}
		seesBlueprint={list?.seesBlueprint ?? false}
	/>

	{#snippet selectionBar()}
		<SelectionBar
			count={selected.length}
			mayPublish={!!list?.publishIn.length}
			mayDelete={selected.some(({ mayDelete }) => mayDelete)}
			onaction={(action) => change?.ask(action, selected)}
			onclear={() => (checked = [])}
		>
			{#if collection === PAGES}<PageViews view="list" />{/if}
		</SelectionBar>
	{/snippet}
	<ResourceList
		label={collection === PAGES ? 'Pages' : 'Entries'}
		{things}
		{result}
		onretry={() => {
			result = undefined;
			void load(filters.query);
		}}
		shown={rows.length}
		search={filters.typed}
		placeholder="Search {things}…"
		onsearch={filters.search}
		{columns}
		narrowed={{
			active: filters.active && filter('status') !== AWAITING.value,
			by: 'filters',
			clear,
		}}
		{busy}
		selection={selected.length > 0 ? selectionBar : undefined}
		widths={['w-4', 'w-60', 'w-24']}
		loading={5}
		footer={result?.ok ? footer : undefined}
	>
		{#snippet toolbar()}
			<Select
				class="w-48!"
				aria-label="Status"
				placeholder="Status"
				emptyLabel="Any status"
				value={filter('status')}
				options={statusOptions}
				onchange={(status) => show({ status })}
			/>
			{#if list?.categories}
				<Select
					class="w-35!"
					aria-label="Category"
					placeholder="Category"
					emptyLabel="Any category"
					value={filter('category')}
					options={list.categories}
					onchange={(category) => show({ category })}
				/>
			{/if}
			<Select
				class="w-35!"
				aria-label="Locale"
				placeholder="Locale"
				emptyLabel="Any locale"
				value={filter('locale')}
				options={(list?.locales ?? []).map((l) => ({ value: l, label: l.toUpperCase() }))}
				onchange={(locale) => show({ locale })}
			/>
			{#if collection === PAGES}<PageViews view="list" />{/if}
		{/snippet}
		{#snippet head()}
			<th class="w-8">
				<Checkbox
					aria-label="Select all on this page"
					checked={rows.length > 0 && selected.length === rows.length}
					indeterminate={selected.length > 0 && selected.length < rows.length}
					disabled={rows.length === 0}
					onCheckedChange={(on) => (checked = on ? rows.map(({ key }) => key) : [])}
				/>
			</th>
			<th>Title</th>
			{#if list?.categories}<th>Category</th>{/if}
			<th>Status</th>
			<th>Locales</th>
			<th>Author</th>
			{#if list?.hasDate}<th>Date</th>{/if}
			<th>Updated</th>
			<th><span class="sr-only">Actions</span></th>
		{/snippet}
		{#each rows as row (row.key)}
			<tr class={['relative', checked.includes(row.key) ? 'bg-accent' : 'hover:bg-secondary']}>
				<td class="relative z-1">
					<Checkbox
						aria-label="Select {row.title}"
						checked={checked.includes(row.key)}
						onCheckedChange={(on) => check(row.key, on)}
					/>
				</td>
				<td class="w-2/5 max-w-0 min-w-60">
					<RowLink
						href="/admin/{adminPath(collection, row.key)}?locale={missingIn || row.locale}"
						class="block truncate font-medium"
					>
						{row.title}
					</RowLink>
					{#if list?.route}
						<p class="truncate font-mono text-xs text-muted-foreground">
							{row.address ? decodeURI(row.address) : 'No address yet'}
						</p>
					{/if}
				</td>
				{#if list?.categories}
					<td class="text-muted-foreground">{row.category ?? '—'}</td>
				{/if}
				<td><StatusBadge status={row.status} inReview={row.inReview} broken={row.broken} /></td>
				<td>
					<EntryLocales locales={row.locales} />
				</td>
				<td class="max-w-40 truncate">{row.author ?? '—'}</td>
				{#if list?.hasDate}
					<Caption as="td">
						{row.date ? formatDate(row.date) : '—'}
					</Caption>
				{/if}
				<Caption as="td">{formatAgo(row.updated)}</Caption>
				<!-- Above the link of the row. -->
				<td class="relative z-1 w-12">
					<EntryMenu
						{collection}
						{row}
						publishIn={list?.publishIn ?? []}
						onaddchild={collection === PAGES && list?.createIn
							? () => header?.create(row.key)
							: undefined}
						onunpublish={() => change?.ask('unpublish', [row])}
						ondelete={() => deletion?.ask({ collection, nested: row.place?.nested, ...row })}
					/>
				</td>
			</tr>
		{/each}

		{#snippet empty()}
			{#if filter('status') === AWAITING.value}
				<Empty title="Nothing to review" text="Entries that wait for your decision appear here.">
					<Button variant="outline" onclick={clear}>Clear filters</Button>
				</Empty>
			{:else}
				<Empty
					title="No {things} yet"
					text={collection === PAGES
						? 'Create the first page.'
						: 'Create the first entry of this collection.'}
				>
					{#if list?.createIn}
						<Button variant="outline" onclick={() => header?.create()}>
							New {thingOf(collection)}
						</Button>
					{/if}
				</Empty>
			{/if}
		{/snippet}
	</ResourceList>

	<DeleteEntry
		bind:this={deletion}
		{hasPages}
		ondeleted={() => document.getElementById('main')?.focus()}
	/>
	<ChangeEntries
		bind:this={change}
		{collection}
		{hasPages}
		publishIn={list?.publishIn ?? []}
		ondone={(keys) => (checked = checked.filter((key) => !keys.includes(key)))}
	/>
{/if}

{#snippet footer()}
	{#if list}
		<Caption role="status">
			{list.total === list.all ? list.all : `${list.total} of ${list.all}`}
			{list.all === 1 ? thingOf(collection) : things}
		</Caption>
		<div class="flex flex-wrap items-center gap-4">
			<div class="flex items-center gap-2 whitespace-nowrap text-muted-foreground">
				Rows per page
				<Select
					class="w-18! text-foreground"
					aria-label="Rows per page"
					value={filter('size') || '10'}
					options={['10', '25', '50'].map((value) => ({ value, label: value }))}
					onchange={(size) => show({ size })}
				/>
			</div>
			{#if list.pages > 1}
				<Pagination
					page={list.page}
					pages={list.pages}
					href={(n) => link({ page: n === 1 ? '' : String(n) })}
				/>
			{/if}
		</div>
	{/if}
{/snippet}
