<script lang="ts">
	import { goto } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import type { TaxonomyList, TaxonomyRow } from '../../server/taxonomies/taxonomies-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { count, formatAgo } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Button from '../ui/Button.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import DeleteTaxonomy from './DeleteTaxonomy.svelte';
	import TaxonomyForm from './TaxonomyForm.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowLink from '../ui/RowLink.svelte';

	let result = $state.raw<ApiResult<TaxonomyList>>();
	let search = $state('');
	/** Undefined: closed. */
	let form = $state.raw<{ taxonomy?: TaxonomyRow }>();
	let deletion = $state<DeleteTaxonomy>();

	const mayManage = $derived(result?.ok && result.data.mayManage);
	const rows = $derived(
		(result?.ok ? result.data.rows : []).filter(({ title, handle, route }) =>
			`${title}\n${handle}\n${route ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);

	async function load() {
		result = await api('GET', 'taxonomies');
	}
	$effect(() => {
		void changes.taxonomies;
		void load();
	});
</script>

<PageHeader title="Taxonomies" context="Content">
	<ActionsMenu label="Section actions" variant="outline">
		<MenuItem onSelect={() => void goto('?view=deleted')}>Deleted taxonomies</MenuItem>
	</ActionsMenu>
	{#if mayManage}
		<Button onclick={() => (form = {})}>
			<Plus aria-hidden="true" />
			New taxonomy
		</Button>
	{/if}
</PageHeader>
<ResourceList
	label="Taxonomies"
	things="taxonomies"
	{result}
	onretry={load}
	shown={rows.length}
	{search}
	placeholder="Search taxonomies…"
	onsearch={(value) => (search = value)}
	columns={6}
	narrowed={{ active: !!search, clear: () => (search = '') }}
	total={result?.ok ? count(rows.length, 'taxonomy', 'taxonomies') : undefined}
>
	{#snippet head()}
		<th>Title</th>
		<th>Terms</th>
		<th>Collections</th>
		<th>Route</th>
		<th>Updated</th>
		<th><span class="sr-only">Actions</span></th>
	{/snippet}
	{#each rows as row (row.handle)}
		<tr class="relative hover:bg-secondary">
			<td class="w-1/4">
				<RowLink href="/admin/taxonomies/{row.handle}" class="font-medium">
					{row.title}
				</RowLink>
				<p class="font-mono text-xs text-muted-foreground">{row.handle}</p>
			</td>
			<td>{row.terms}</td>
			<td class="text-muted-foreground">{row.collections.join(', ') || '—'}</td>
			<td class="text-muted-foreground">
				{#if row.route}<span class="font-mono text-xs">{row.route}</span>{:else}No route{/if}
			</td>
			<Caption as="td">{formatAgo(row.updated)}</Caption>
			<!-- Above the link of the row. -->
			<td class="relative z-1 w-12">
				{#if mayManage}
					<ActionsMenu label="Actions for {row.title}">
						<MenuItem onSelect={() => (form = { taxonomy: row })}>Edit</MenuItem>
						<MenuItem danger onSelect={() => deletion?.ask(row)}>Delete</MenuItem>
					</ActionsMenu>
				{/if}
			</td>
		</tr>
	{/each}
	{#snippet empty()}
		<Empty title="No taxonomies yet" text="Taxonomies group entries: categories, tags, topics.">
			{#if mayManage}
				<Button variant="outline" onclick={() => (form = {})}>New taxonomy</Button>
			{/if}
		</Empty>
	{/snippet}
</ResourceList>

{#if form}
	<TaxonomyForm
		bind:open={() => form !== undefined, (open) => !open && (form = undefined)}
		taxonomy={form.taxonomy}
	/>
{/if}
<DeleteTaxonomy bind:this={deletion} ondeleted={() => document.getElementById('main')?.focus()} />
