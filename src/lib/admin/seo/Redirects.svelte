<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { RedirectList, RedirectRow } from '../../server/seo/seo-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { useFilters } from '../filters.svelte.ts';
	import { count, showAddress } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Pagination from '../ui/Pagination.svelte';
	import Select from '../ui/Select.svelte';
	import RedirectForm, { types } from './RedirectForm.svelte';
	import SeoTabs from './SeoTabs.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowButton from '../ui/RowButton.svelte';

	/** Of the settings on another tab. */
	let { edited }: { edited: ReadonlySet<string> | undefined } = $props();

	const PER_PAGE = 50;
	const states = {
		active: 'Active',
		disabled: 'Disabled',
		missing: 'No destination',
		waiting: 'Waiting for publish',
		occupied: 'Address in use',
	};
	const sources = { manual: 'Manual', automatic: 'Automatic', import: 'Import' };
	const optionsOf = (labels: Record<string, string>) =>
		Object.entries(labels).map(([value, label]) => ({ value, label }));

	let result = $state.raw<ApiResult<RedirectList>>();
	const filters = useFilters(['search', 'status', 'type', 'source']);
	/** Undefined: closed. */
	let form = $state.raw<{ redirect?: RedirectRow }>();
	let doomed = $state.raw<RedirectRow>();
	let deleting = $state(false);

	const all = $derived(result?.ok ? result.data.rows : []);
	const mayManage = $derived(result?.ok && result.data.mayManage);
	const rows = $derived.by(() => {
		const search = filters.get('search').toLowerCase();
		const [state, type, source] = ['status', 'type', 'source'].map(filters.get);
		return all.filter(
			(row) =>
				(!state || row.state === state) &&
				(!type || String(row.status) === type) &&
				(!source || row.source === source) &&
				[row.from, row.to ?? '', row.page ?? '']
					.map(showAddress)
					.join('\n')
					.toLowerCase()
					.includes(search),
		);
	});
	const pages = $derived(Math.max(1, Math.ceil(rows.length / PER_PAGE)));
	const current = $derived(
		Math.min(pages, Math.max(1, Math.trunc(Number(filters.get('page'))) || 1)),
	);
	const shown = $derived(rows.slice((current - 1) * PER_PAGE, current * PER_PAGE));

	async function load() {
		result = await api('GET', 'seo/redirects');
	}
	void load();

	async function toggle({ from, seen, state }: RedirectRow) {
		const enabled = state === 'disabled';
		const answer = await api('PUT', 'seo/redirects', { was: { from, seen }, enabled });
		if (answer.ok) toast.success(`${showAddress(from)} ${enabled ? 'enabled' : 'disabled'}`);
		else toast.error('The redirect was not changed', { description: answer.message });
		await load();
	}
	async function remove({ from, seen }: RedirectRow) {
		const answer = await api('DELETE', 'seo/redirects', { from, seen });
		if (answer.ok) toast.success('Redirect deleted');
		else toast.error('The redirect was not deleted', { description: answer.message });
		await load();
		document.getElementById('main')?.focus();
	}
</script>

<PageHeader title="SEO settings" context="Tools">
	{#if mayManage}<Button onclick={() => (form = {})}>New redirect</Button>{/if}
</PageHeader>
<SeoTabs current="redirects" {edited} />
<ResourceList
	label="Redirects"
	things="redirects"
	{result}
	onretry={load}
	shown={rows.length}
	search={filters.typed}
	placeholder="Search redirects…"
	onsearch={filters.search}
	columns={5}
	narrowed={{
		active: filters.active,
		by: 'filters',
		text: 'Try another address or clear the filters.',
		clear: filters.clear,
	}}
	widths={['w-40', 'w-40', 'w-20']}
	footer={result?.ok ? footer : undefined}
>
	{#snippet toolbar()}
		{#each [['status', 'Status', 'Any status', optionsOf(states)], ['type', 'Type', 'Any type', optionsOf(types)], ['source', 'Source', 'Any source', optionsOf(sources)]] as const as [name, label, emptyLabel, options] (name)}
			<Select
				bind:value={() => filters.get(name), (value) => void filters.show({ [name]: value })}
				{options}
				placeholder={label}
				{emptyLabel}
				aria-label={label}
				class="w-35"
			/>
		{/each}
	{/snippet}
	{#snippet head()}
		<th>From</th>
		<th>Destination</th>
		<th>Type</th>
		<th>Source</th>
		<th><span class="sr-only">Actions</span></th>
	{/snippet}
	{#each shown as row (row.from)}
		{const from = $derived(showAddress(row.from))}
		<tr class="relative hover:bg-secondary">
			<td class="w-1/3 max-w-0 min-w-60">
				<div class="flex items-center gap-2">
					{#if mayManage}
						<RowButton
							onclick={() => (form = { redirect: row })}
							title={from}
							class="truncate font-mono text-xs font-medium"
						>
							<span class="sr-only">Edit</span>
							{from}
						</RowButton>
					{:else}
						<span class="truncate font-mono text-xs font-medium" title={from}>{from}</span>
					{/if}
					{#if row.state !== 'active'}
						<Badge
							class={row.state === 'disabled'
								? ''
								: 'bg-warning-subtle text-warning-subtle-foreground'}
						>
							{states[row.state]}
						</Badge>
					{/if}
				</div>
			</td>
			<td class="w-1/3 max-w-0 min-w-60">
				{#if row.to !== undefined}
					<p class="truncate font-mono text-xs" title={showAddress(row.to)}>
						{showAddress(row.to)}
					</p>
				{:else}
					<span class="text-muted-foreground">
						{row.status >= 400 ? 'None' : 'Not on the site'}
					</span>
				{/if}
			</td>
			<td title={types[row.status]}>{row.status}</td>
			<td>{sources[row.source]}</td>
			<td class="relative z-1 w-12">
				{#if mayManage}
					<ActionsMenu label="Actions for {from}">
						<MenuItem onSelect={() => (form = { redirect: row })}>Edit redirect</MenuItem>
						<MenuItem onSelect={() => void toggle(row)}>
							{row.state === 'disabled' ? 'Enable' : 'Disable'} redirect
						</MenuItem>
						<MenuItem
							danger
							onSelect={() => {
								doomed = row;
								deleting = true;
							}}
						>
							Delete redirect
						</MenuItem>
					</ActionsMenu>
				{/if}
			</td>
		</tr>
	{/each}
	{#snippet empty()}
		<Empty
			title="No redirects yet"
			text="They appear here by themselves when a published page changes its address."
		>
			{#if mayManage}
				<Button variant="outline" onclick={() => (form = {})}>New redirect</Button>
			{/if}
		</Empty>
	{/snippet}
</ResourceList>

{#if form}
	<RedirectForm
		bind:open={() => form !== undefined, (open) => !open && (form = undefined)}
		redirect={form.redirect}
		onchanged={load}
	/>
{/if}
<AlertDialog
	bind:open={deleting}
	destructive
	title="Delete {doomed && showAddress(doomed.from)}?"
	description={doomed?.to === undefined
		? 'The site answers this URL by itself again.'
		: `Visitors will no longer reach ${showAddress(doomed.to)} through this URL.`}
	confirm="Delete redirect"
	onconfirm={() => doomed && void remove(doomed)}
/>

{#snippet footer()}
	<Caption role="status">
		{rows.length < all.length ? `${rows.length} of ` : ''}{count(all.length, 'redirect')}
	</Caption>
	{#if pages > 1}
		<Pagination page={current} {pages} href={(page) => filters.link({ page: String(page) })} />
	{/if}
{/snippet}
