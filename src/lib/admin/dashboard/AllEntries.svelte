<script lang="ts">
	import { adminPath } from '../../admin-path.ts';
	import type { AllEntries, AllStatus } from '../../server/dashboard/all-entries.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { useFilters } from '../filters.svelte.ts';
	import { count, formatAgo, formatDate } from '../format.ts';
	import { siteName } from '../access/roles.ts';
	import Caption, { captionClass } from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Pagination from '../ui/Pagination.svelte';
	import Select from '../ui/Select.svelte';
	import StatusBadge from '../ui/StatusBadge.svelte';
	import RowLink from '../ui/RowLink.svelte';
	import EntryLocales from '../content/EntryLocales.svelte';
	import NotFound from '../NotFound.svelte';

	/** Id of the signed-in person. */
	let { me }: { me: string } = $props();

	const filters = useFilters(['search', 'status', 'collection', 'locale', 'author']);
	const { get: filter, link, show, clear } = filters;
	const status = $derived(filter('status'));

	let result = $state.raw<ApiResult<AllEntries>>();
	/** The last good answer keeps the filters in place after an error. */
	let list = $state.raw<AllEntries>();
	let busy = $state(false);
	let latest = 0;
	async function load(query: string) {
		const request = ++latest;
		busy = true;
		const next = await api('GET', `entries?${query}`);
		if (request !== latest) return;
		result = next;
		if (next.ok) list = next.data;
		busy = false;
	}
	$effect(() => {
		void changes.entries;
		void load(filters.query);
	});

	const statuses: Record<AllStatus, string> = {
		'awaiting-review': 'Awaiting my review',
		draft: 'Draft',
		published: 'Published',
		'unpublished-changes': 'Unpublished changes',
		live: 'On the site',
		unfinished: 'Draft or changes',
		missing: 'Missing translation',
		outdated: 'Outdated translation',
		'no-description': 'No description',
		'duplicate-title': 'Duplicate title',
	};
	const statusOptions = $derived(
		Object.entries(statuses)
			.filter(([value]) => {
				if (value === 'awaiting-review') return list?.mayReview;
				if (value === 'missing' || value === 'outdated') return (list?.locales.length ?? 0) > 1;
				return true;
			})
			.map(([value, label]) => ({ value, label })),
	);
	const author = $derived(filter('author') === 'me' ? me : filter('author'));
	const title = $derived.by(() => {
		const titles: Partial<Record<string, string>> = {
			'awaiting-review': 'Awaiting my review',
			outdated: 'Outdated translations',
			missing: 'Missing translations',
			'no-description': 'Missing descriptions',
			'duplicate-title': 'Duplicate titles',
			draft: author === me ? 'My drafts' : 'Drafts',
		};
		return titles[status] ?? (author === me ? 'My entries' : 'All entries');
	});

	const rows = $derived(result?.ok ? result.data.rows : []);
	const groups = $derived(
		(list?.collections ?? [])
			.map(({ handle, title }) => ({
				handle,
				title,
				rows: rows.filter(({ collection }) => collection === handle),
			}))
			.filter(({ rows }) => rows.length > 0),
	);
	const missingIn = $derived(status === 'missing' ? filter('locale') : '');
	const mono = captionClass();
</script>

{#if result?.status === 404}
	<NotFound thing="Page" />
{:else}
	<PageHeader {title} context="Dashboard" back="/admin" />

	<ResourceList
		label={title}
		things="entries"
		{result}
		onretry={() => {
			result = undefined;
			void load(filters.query);
		}}
		shown={rows.length}
		search={filters.typed}
		placeholder="Search entries…"
		onsearch={filters.search}
		columns={7}
		narrowed={{
			active: filters.active,
			by: 'filters',
			title: 'Nothing here',
			text: 'No entries fit these filters.',
			clear,
		}}
		{busy}
		widths={['w-60', 'w-24']}
		loading={5}
		footer={result?.ok ? footer : undefined}
	>
		{#snippet toolbar()}
			<Select
				class="w-48!"
				aria-label="Status"
				placeholder="Status"
				emptyLabel="Any status"
				value={status}
				options={statusOptions}
				onchange={(status) => show({ status })}
			/>
			<Select
				class="w-40!"
				aria-label="Collection"
				placeholder="Collection"
				emptyLabel="Any collection"
				value={filter('collection')}
				options={(list?.collections ?? []).map(({ handle, title }) => ({
					value: handle,
					label: title,
				}))}
				onchange={(collection) => show({ collection })}
			/>
			<Select
				class="w-35!"
				aria-label="Locale"
				placeholder="Locale"
				emptyLabel="Any locale"
				value={filter('locale')}
				options={(list?.locales ?? []).map((l) => ({ value: l, label: siteName(l) }))}
				onchange={(locale) => show({ locale })}
			/>
			<Select
				class="w-48!"
				aria-label="Author"
				placeholder="Author"
				emptyLabel="Any author"
				value={author}
				options={(list?.authors ?? []).map(({ id, name }) => ({
					value: id,
					label: id === me ? `${name} (me)` : name,
				}))}
				onchange={(author) => show({ author: author === me ? 'me' : author })}
			/>
		{/snippet}
		{#snippet head()}
			<th>Title</th>
			<th>Categories</th>
			<th>Status</th>
			<th>Locales</th>
			<th>Author</th>
			<th>Date</th>
			<th>Updated</th>
		{/snippet}
		{#each groups as group (group.handle)}
			<tr class="bg-linear-to-r from-primary/10 to-transparent">
				<Caption as="th" tracked tone="primary" class="h-10" colspan="7" scope="rowgroup">
					{group.title}
				</Caption>
			</tr>
			<!-- A translation has a row of its own in the lists about translations. -->
			{#each group.rows as row (`${row.key}.${row.locale}`)}
				<tr class="relative hover:bg-secondary">
					<td class="w-2/5 max-w-0 min-w-60">
						<RowLink
							href="/admin/{adminPath(row.collection, row.key)}?locale={missingIn || row.locale}"
							class="block truncate font-medium"
						>
							{row.title}
						</RowLink>
						<p class="truncate font-mono text-xs text-muted-foreground">
							{row.address ? decodeURI(row.address) : 'No address yet'}
						</p>
					</td>
					<td class="text-muted-foreground">{row.category ?? '—'}</td>
					<td><StatusBadge status={row.status} inReview={row.inReview} broken={row.broken} /></td>
					<td><EntryLocales locales={row.locales} /></td>
					<td class="max-w-40 truncate">{row.author ?? '—'}</td>
					<td class={mono}>{row.date ? formatDate(row.date) : '—'}</td>
					<td class={mono}>{formatAgo(row.updated)}</td>
				</tr>
			{/each}
		{/each}

		{#snippet empty()}
			<Empty title="No entries yet" text="Create the first one in Pages or Collections." />
		{/snippet}
	</ResourceList>
{/if}

{#snippet footer()}
	{#if list}
		<p class={mono} role="status">{count(list.total, 'entry', 'entries')}</p>
		{#if list.pages > 1}
			<Pagination
				page={list.page}
				pages={list.pages}
				href={(n) => link({ page: n === 1 ? '' : String(n) })}
			/>
		{/if}
	{/if}
{/snippet}
