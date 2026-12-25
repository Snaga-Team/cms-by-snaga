<script lang="ts">
	import { tick } from 'svelte';
	import type { SubmissionList } from '../../server/forms/submissions-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { useFilters } from '../filters.svelte.ts';
	import { count, formatAgo, formatMoment } from '../format.ts';
	import { changeSubmissions, CsvExport, deliveryNames, opened } from './submissions.svelte.ts';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Checkbox from '../ui/Checkbox.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Pagination from '../ui/Pagination.svelte';
	import Select from '../ui/Select.svelte';
	import EraseData from './EraseData.svelte';
	import ExportStatus from './ExportStatus.svelte';
	import FormTabs from './FormTabs.svelte';
	import NotFound from '../NotFound.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowLink from '../ui/RowLink.svelte';

	/** The parent makes a new one for another form. */
	let { handle }: { handle: string } = $props();

	const filters = useFilters(['search', 'status', 'period']);
	const isSpam = $derived(filters.get('status') === 'spam');
	let result = $state.raw<ApiResult<SubmissionList>>();
	/** The last good answer: keeps the header in place after an error. */
	let list = $state.raw<SubmissionList>();
	let busy = $state(false);
	let latest = 0;
	const csv = new CsvExport();
	$effect(() => () => csv.cancel());

	async function load(query = filters.query) {
		const request = ++latest;
		busy = true;
		const next = await api('GET', `forms/${handle}/submissions?${query}`);
		// A slow answer to an earlier filter must not replace a newer one.
		if (request !== latest) return;
		result = next;
		if (next.ok) list = next.data;
		busy = false;
		if (!next.ok || !opened.id) return;
		const id = `submission-${opened.id}`;
		opened.id = '';
		await tick();
		(document.getElementById(id) ?? document.getElementById('main'))?.focus();
	}
	$effect(() => void load(filters.query));

	const rows = $derived(result?.ok ? result.data.rows : []);
	let checked = $state.raw<string[]>([]);
	/** Only rows on the screen: nobody should change what they do not see. */
	const selected = $derived(rows.filter(({ id }) => checked.includes(id)).map(({ id }) => id));
	$effect(() => {
		void filters.query;
		checked = [];
	});
	const selects = $derived(!!list && (list.mayModerate || list.mayExport));
	const columns = $derived(4 + (selects ? 1 : 0) + (list?.columns.subject === undefined ? 0 : 1));

	let doomed = $state.raw<string[]>([]);
	let deleting = $state(false);
	let erasing = $state<EraseData>();
	const askDelete = (ids: string[]) => {
		doomed = ids;
		deleting = true;
	};
	/** The row or the bar with the button is gone after it. */
	async function change(action: 'spam' | 'restore' | 'delete', ids: string[]) {
		if (await changeSubmissions(handle, action, ids, () => void load())) {
			checked = checked.filter((id) => !ids.includes(id));
			document.getElementById('main')?.focus();
		}
	}
	const exportAll = () =>
		void csv.start(
			handle,
			{
				filters: {
					search: filters.get('search'),
					status: isSpam ? 'spam' : 'inbox',
					period: filters.get('period'),
				},
			},
			list?.total ?? 0,
		);
	const first = $derived(list ? (list.page - 1) * list.size + 1 : 0);
</script>

{#if result?.status === 404}
	<NotFound thing="Form" />
{:else}
	<PageHeader
		title={list?.form.title ?? 'Submissions'}
		context="Forms"
		back="/admin/forms"
		note={list &&
			`${count(list.form.fields, 'field')} · ${count(list.all, 'submission')}${isSpam ? ' in spam' : ''}`}
	>
		{#if list?.mayExport}
			<Button
				variant="outline"
				disabled={busy || list.total === 0 || csv.working !== undefined}
				onclick={exportAll}
			>
				Export {list.total}
			</Button>
		{/if}
	</PageHeader>
	<FormTabs {handle} current="submissions" mayManage={list?.mayManage ?? false} seesSubmissions />
	<ExportStatus {csv} />

	{#snippet selectionBar()}
		<div class="mb-4 flex min-h-8 flex-wrap items-center gap-2">
			<Caption tone="inherit" class="mr-3 font-medium" role="status">
				{selected.length} selected
			</Caption>
			{#if list?.mayExport}
				<Button
					variant="outline"
					disabled={csv.working !== undefined}
					onclick={() => void csv.start(handle, { ids: selected }, selected.length)}
				>
					Export
				</Button>
			{/if}
			{#if list?.mayModerate}
				<Button variant="outline" onclick={() => change(isSpam ? 'restore' : 'spam', selected)}>
					{isSpam ? 'Restore to inbox' : 'Mark as spam'}
				</Button>
				<Button variant="destructive" onclick={() => askDelete(selected)}>Delete</Button>
			{/if}
			<Button variant="ghost" onclick={() => (checked = [])}>Clear selection</Button>
		</div>
	{/snippet}
	<ResourceList
		label="Submissions"
		things="submissions"
		{result}
		onretry={() => void load()}
		shown={rows.length}
		search={filters.typed}
		placeholder="Search submissions…"
		onsearch={filters.search}
		{columns}
		narrowed={{
			active: !!(filters.get('search') || filters.get('period')),
			by: 'filters',
			text: 'Try other words or clear the filters.',
			clear: filters.clear,
		}}
		{busy}
		selection={selected.length > 0 ? selectionBar : undefined}
		widths={['w-40', 'w-24']}
		loading={5}
		footer={result?.ok ? footer : undefined}
	>
		{#snippet toolbar()}
			<Select
				class="w-35!"
				aria-label="Status"
				value={isSpam ? 'spam' : 'inbox'}
				options={[
					{ value: 'inbox', label: 'Inbox' },
					{ value: 'spam', label: 'Spam' },
				]}
				onchange={(status) => void filters.show({ status: status === 'spam' ? status : '' })}
			/>
			<Select
				class="w-35!"
				aria-label="Period"
				placeholder="Any time"
				emptyLabel="Any time"
				value={filters.get('period')}
				options={[
					{ value: '7', label: 'Last 7 days' },
					{ value: '30', label: 'Last 30 days' },
					{ value: '90', label: 'Last 90 days' },
				]}
				onchange={(period) => void filters.show({ period })}
			/>
			{#if filters.active}
				<Button variant="ghost" onclick={filters.clear}>Clear filters</Button>
			{/if}
		{/snippet}
		{#snippet head()}
			{#if selects}
				<th class="w-8">
					<Checkbox
						aria-label="Select all on this page"
						checked={rows.length > 0 && selected.length === rows.length}
						indeterminate={selected.length > 0 && selected.length < rows.length}
						disabled={rows.length === 0}
						onCheckedChange={(on) => (checked = on ? rows.map(({ id }) => id) : [])}
					/>
				</th>
			{/if}
			<th>{list?.columns.name ?? 'Submission'}</th>
			{#if list?.columns.subject !== undefined}<th>{list.columns.subject}</th>{/if}
			<th>Received</th>
			<th>Delivery</th>
			<th><span class="sr-only">Actions</span></th>
		{/snippet}
		{#each rows as row (row.id)}
			<tr class={['relative', checked.includes(row.id) ? 'bg-accent' : 'hover:bg-secondary']}>
				{#if selects}
					<td class="relative z-1">
						<Checkbox
							aria-label="Select {row.name}"
							checked={checked.includes(row.id)}
							onCheckedChange={(on) =>
								(checked = on ? [...checked, row.id] : checked.filter((id) => id !== row.id))}
						/>
					</td>
				{/if}
				<td class="w-1/3 max-w-0 min-w-50">
					<div class="flex items-center gap-2">
						<!-- The link covers the whole row. It takes the filters along for the way back. -->
						<RowLink
							id="submission-{row.id}"
							href="/admin/forms/{handle}/submissions/{row.id}{filters.query &&
								`?${filters.query}`}"
							class="truncate font-medium"
						>
							{row.name}
						</RowLink>
						{#if row.erased}<Badge>Erased</Badge>{/if}
					</div>
				</td>
				{#if list?.columns.subject !== undefined}
					<td class="w-1/3 max-w-0 min-w-40 truncate text-muted-foreground">
						{row.subject ?? '—'}
					</td>
				{/if}
				<Caption as="td" title={formatMoment(row.submitted)}>
					{formatAgo(row.submitted)}
				</Caption>
				<td class={row.delivery === 'failed' ? 'font-medium' : 'text-muted-foreground'}>
					{deliveryNames[row.delivery]}
				</td>
				<!-- Above the link of the row. -->
				<td class="relative z-1 w-12">
					{#if selects}
						<ActionsMenu label="Actions for {row.name}">
							{#if list?.mayExport}
								<MenuItem onSelect={() => void csv.start(handle, { ids: [row.id] }, 1)}>
									Export as CSV
								</MenuItem>
							{/if}
							{#if list?.mayModerate}
								<MenuItem onSelect={() => void change(isSpam ? 'restore' : 'spam', [row.id])}>
									{isSpam ? 'Restore to inbox' : 'Mark as spam'}
								</MenuItem>
								{#if !row.erased}
									<MenuItem onSelect={() => erasing?.ask(row.id)}>Erase personal data</MenuItem>
								{/if}
								<MenuItem danger onSelect={() => askDelete([row.id])}>Delete</MenuItem>
							{/if}
						</ActionsMenu>
					{/if}
				</td>
			</tr>
		{/each}

		{#snippet empty()}
			{#if isSpam}
				<Empty title="No spam" text="Suspicious submissions wait here until you check them." />
			{:else}
				<Empty
					title="No submissions yet"
					text="What visitors send through the form appears here."
				/>
			{/if}
		{/snippet}
	</ResourceList>
{/if}

<EraseData bind:this={erasing} {handle} onerased={() => void load()} />
<AlertDialog
	bind:open={deleting}
	destructive
	title="Delete {count(doomed.length, 'submission')}?"
	description="The answers are deleted for good. This cannot be undone."
	confirm="Delete"
	onconfirm={() => void change('delete', doomed)}
/>

{#snippet footer()}
	{#if list}
		<Caption role="status">
			{#if rows.length > 0}{first}–{first + rows.length - 1} of{/if}
			{list.total === list.all
				? count(list.all, 'submission')
				: `${count(list.total, 'matching submission')} · ${list.all} total`}
		</Caption>
		<div class="flex flex-wrap items-center gap-4">
			<div class="flex items-center gap-2 whitespace-nowrap text-muted-foreground">
				Rows per page
				<Select
					class="w-18! text-foreground"
					aria-label="Rows per page"
					value={String(list.size)}
					options={['10', '25', '50'].map((value) => ({ value, label: value }))}
					onchange={(size) => void filters.show({ size })}
				/>
			</div>
			{#if list.pages > 1}
				<Pagination
					page={list.page}
					pages={list.pages}
					href={(n) => filters.link({ page: n === 1 ? '' : String(n) })}
				/>
			{/if}
		</div>
	{/if}
{/snippet}
