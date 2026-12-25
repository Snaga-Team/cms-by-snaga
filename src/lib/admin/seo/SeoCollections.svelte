<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { adminPath } from '../../admin-path.ts';
	import type {
		SeoDefaultsView,
		SeoOwnerList,
		SeoOwnerRow,
	} from '../../server/seo/seo-defaults-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { useFilters } from '../filters.svelte.ts';
	import { apiPath, defaultsHref, SeoDefaultsForm } from './seo-defaults.svelte.ts';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import Table from '../ui/Table.svelte';
	import TableState from '../ui/TableState.svelte';
	import TableToolbar from '../ui/TableToolbar.svelte';
	import SeoReview from './SeoReview.svelte';
	import SeoRouteRequired from './SeoRouteRequired.svelte';
	import SeoTabs from './SeoTabs.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowButton from '../ui/RowButton.svelte';

	/** Of the settings on another tab. */
	let { edited }: { edited: ReadonlySet<string> | undefined } = $props();

	let result = $state.raw<ApiResult<SeoOwnerList>>();
	const filters = useFilters(['search']);
	let doomed = $state.raw<SeoOwnerRow>();
	let disabling = $state(false);
	/** Of the row whose fields are being turned on or off. */
	let form = $state.raw<SeoDefaultsForm>();

	const idOf = ({ kind, handle }: SeoOwnerRow) => `${kind}/${handle}`;
	const all = $derived(result?.ok ? result.data.rows : []);
	const rows = $derived(
		all.filter(({ title, handle, route }) =>
			`${title}\n${handle}\n${route ?? ''}`
				.toLowerCase()
				.includes(filters.get('search').toLowerCase()),
		),
	);
	const chosen = $derived(rows.find((row) => idOf(row) === filters.get('open')) ?? rows[0]);
	const choose = (row: SeoOwnerRow) => void filters.show({ open: idOf(row) }, true);
	/** With the row that Back brings into view. */
	const hrefOf = (row: SeoOwnerRow) => defaultsHref(row, filters.link({ open: idOf(row) }));
	const contentOf = ({ kind, handle }: SeoOwnerRow) =>
		kind === 'collections'
			? { href: `/admin/${adminPath(handle)}`, label: 'View entries' }
			: { href: `/admin/taxonomies/${handle}`, label: 'View terms' };

	async function load() {
		result = await api('GET', 'seo/owners');
	}
	void load();

	async function toggle(row: SeoOwnerRow) {
		const found = await api('GET', apiPath(row));
		if (!found.ok) return void toast.error('Nothing was changed', { description: found.message });
		const next = new SeoDefaultsForm(found.data);
		next.hasFields = !row.hasFields;
		form = next;
		await submit(next);
	}
	async function submit(form: SeoDefaultsForm, seen?: string) {
		const isSaved = await form.save(seen);
		if (form.message) toast.error('Nothing was changed', { description: form.message });
		if (isSaved || form.message) await load();
		return isSaved;
	}
</script>

<PageHeader title="SEO settings" context="Tools" />
<SeoTabs current="collections" {edited} />
<div class="flex flex-wrap items-start gap-6">
	<div class="min-w-0 flex-[3_1_30rem]">
		<TableToolbar
			search={filters.typed}
			placeholder="Search collections…"
			onsearch={filters.search}
		/>
		<Table
			label="Collections"
			busy={!result}
			state={result && rows.length === 0 ? state : undefined}
			footer={result?.ok ? footer : undefined}
		>
			{#snippet head()}
				<th>Collection</th>
				<th>SEO</th>
				<th>Title template</th>
				<th><span class="sr-only">Actions</span></th>
			{/snippet}
			{#if !result}
				{#each { length: 3 } as _, index (index)}
					<tr>
						{#each { length: 4 } as _, cell (cell)}
							<td><Skeleton class={cell === 0 ? 'w-40' : 'w-20'} /></td>
						{/each}
					</tr>
				{/each}
			{/if}
			{#each rows as row (idOf(row))}
				{const isChosen = $derived(chosen === row)}
				<tr class={['relative hover:bg-secondary', isChosen && 'bg-secondary']}>
					<td>
						<RowButton aria-pressed={isChosen} onclick={() => choose(row)} class="font-medium">
							{row.title}
						</RowButton>
						{#if row.kind === 'taxonomies'}
							<span class="ml-2 text-muted-foreground">Taxonomy</span>
						{/if}
					</td>
					<td>{!row.route ? 'No route' : row.hasFields ? 'Enabled' : 'Disabled'}</td>
					<td>{!row.route ? 'Unavailable' : row.hasTitle ? 'Custom' : 'Inherited'}</td>
					<td class="relative z-1 w-12">
						{const content = $derived(contentOf(row))}
						<ActionsMenu label="Actions for {row.title}">
							{#if row.route}
								<MenuItem onSelect={() => void goto(hrefOf(row))}>
									{row.mayEdit ? 'Edit' : 'View'} defaults
								</MenuItem>
							{/if}
							<MenuItem onSelect={() => void goto(content.href)}>
								{content.label}
							</MenuItem>
							{#if row.mayShare}
								<MenuItem
									onSelect={() => {
										if (!row.hasFields) return void toggle(row);
										doomed = row;
										disabling = true;
									}}
								>
									{row.hasFields ? 'Disable' : 'Enable'} SEO fields
								</MenuItem>
							{/if}
						</ActionsMenu>
					</td>
				</tr>
			{/each}
		</Table>
	</div>
	{#if chosen}
		<Card
			as="section"
			class="flex min-w-0 flex-[2_1_20rem] flex-col gap-4"
			aria-labelledby="seo-chosen"
		>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<h2 id="seo-chosen" class="font-display text-2xl font-semibold">{chosen.title}</h2>
				{#if chosen.route}
					<Badge>SEO {chosen.hasFields ? 'enabled' : 'disabled'}</Badge>
				{/if}
			</div>
			{#if !chosen.route}
				<SeoRouteRequired owner={chosen} mayRoute={chosen.mayRoute} />
			{:else}
				{const steps = $derived([
					...chosen.sources,
					...(result?.ok && result.data.hasFallback ? ['Default description of the site'] : []),
				])}
				<p class="font-mono text-xs text-muted-foreground">{chosen.route}</p>
				<h3 class="font-medium">How descriptions are chosen</h3>
				{#if steps.length > 0}
					<ol class="flex list-inside list-decimal flex-col gap-2 text-muted-foreground">
						{#each steps as step (step)}<li>{step}</li>{/each}
					</ol>
				{:else}
					<p class="text-muted-foreground">
						Nothing is set, so search engines make one from the text of the page.
					</p>
				{/if}
				<p class="border-t pt-4">
					{chosen.hasFields
						? `The texts of ${chosen.kind === 'collections' ? 'an entry' : 'a term'} always take priority.`
						: 'Texts that were written before are kept, but the site does not use them.'}
				</p>
				<Button variant="outline" class="self-start" href={hrefOf(chosen)}>
					{chosen.mayEdit ? 'Edit' : 'View'} defaults
				</Button>
			{/if}
		</Card>
	{/if}
</div>

<AlertDialog
	bind:open={disabling}
	title="Disable SEO fields for {doomed?.title}?"
	description="Existing values are kept, but the site does not use them. Indexing stays unchanged."
	confirm="Disable fields"
	onconfirm={() => doomed && void toggle(doomed)}
/>
{#if form}
	<SeoReview {form} onapply={(seen) => submit(form!, seen)} />
{/if}

{#snippet state()}
	{#if result && !result.ok}
		<TableState title="Unable to load collections" message={result.message} onretry={load} />
	{:else if filters.active}
		<Empty title="No matching collections" text="Try another name or clear the search.">
			<Button variant="outline" onclick={filters.clear}>Clear search</Button>
		</Empty>
	{:else}
		<Empty title="No collections" text="Collections that your role opens appear here." />
	{/if}
{/snippet}

{#snippet footer()}
	<Caption role="status">
		{rows.length < all.length ? `${rows.length} of ${all.length}` : all.length} in total
	</Caption>
{/snippet}
