<script lang="ts">
	import { goto } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import type { TermList, TermRow } from '../../server/taxonomies/taxonomies-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { defaultsHref } from '../seo/seo-defaults.svelte.ts';
	import { count, formatAgo } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Button from '../ui/Button.svelte';
	import Checkbox from '../ui/Checkbox.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Select from '../ui/Select.svelte';
	import DeleteTaxonomy from './DeleteTaxonomy.svelte';
	import DeleteTerms from './DeleteTerms.svelte';
	import EntryLocales from '../content/EntryLocales.svelte';
	import NotFound from '../NotFound.svelte';
	import SelectionBar from '../SelectionBar.svelte';
	import TaxonomyForm from './TaxonomyForm.svelte';
	import TermForm from './TermForm.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowButton from '../ui/RowButton.svelte';

	let { taxonomy, seesSeo }: { taxonomy: string; seesSeo: boolean } = $props();

	let result = $state.raw<ApiResult<TermList>>();
	let search = $state('');
	/** `missing` or `outdated` in some locale. */
	let translation = $state('');
	/** Undefined: closed. */
	let form = $state.raw<{ term?: TermRow }>();
	let editing = $state(false);
	let deletion = $state<DeleteTerms>();
	let taxonomyDeletion = $state<DeleteTaxonomy>();
	let gone = false;

	const list = $derived(result?.ok ? result.data : undefined);
	const mayManage = $derived(list?.mayManage);
	const descriptionOf = ({ texts }: TermRow) => texts.description?.[list!.locales[0]!] ?? '';
	const localesOf = ({ texts, outdated }: TermRow) =>
		list!.locales.map((locale) => ({
			locale,
			status: texts.title?.[locale] ? ('published' as const) : undefined,
			outdated: Object.values(outdated).some((texts) => locale in texts),
		}));
	const isWanted = (row: TermRow) =>
		!translation ||
		localesOf(row).some(({ status, outdated }) =>
			translation === 'outdated' ? outdated : !status,
		);
	const rows = $derived.by(() => {
		const wanted = search.trim().toLowerCase();
		return (list?.rows ?? []).filter(
			(row) =>
				isWanted(row) &&
				// In any locale.
				[row.address, ...Object.values(row.texts).flatMap((texts) => Object.values(texts))]
					.join('\n')
					.toLowerCase()
					.includes(wanted),
		);
	});

	let checked = $state.raw<string[]>([]);
	/** Only rows on the screen: nobody should change what they do not see. */
	const selected = $derived(rows.filter(({ key }) => checked.includes(key)));
	const check = (key: string, on: boolean) =>
		(checked = on ? [...checked, key] : checked.filter((k) => k !== key));

	async function load() {
		if (gone) return;
		result = await api('GET', `taxonomies/${taxonomy}`);
	}
	$effect(() => {
		void changes.taxonomies;
		void load();
	});
</script>

{#if result?.status === 404}
	<NotFound thing="Taxonomy" />
{:else}
	<PageHeader title={list?.title ?? taxonomy} context="Taxonomies" back="/admin/taxonomies">
		<ActionsMenu label="Taxonomy actions" variant="outline">
			{#if mayManage}
				<MenuItem onSelect={() => (editing = true)}>Edit taxonomy</MenuItem>
			{/if}
			{#if seesSeo && list?.route}
				{const href = $derived(
					defaultsHref({ kind: 'taxonomies', handle: taxonomy }, `/admin/taxonomies/${taxonomy}`),
				)}
				<MenuItem onSelect={() => void goto(href)}>SEO defaults</MenuItem>
			{/if}
			<MenuItem onSelect={() => void goto('?view=deleted')}>Deleted terms</MenuItem>
			{#if list && mayManage}
				<MenuItem danger onSelect={() => taxonomyDeletion?.ask(list)}>Delete taxonomy</MenuItem>
			{/if}
		</ActionsMenu>
		{#if mayManage}
			<Button onclick={() => (form = {})}>
				<Plus aria-hidden="true" />
				New term
			</Button>
		{/if}
	</PageHeader>
	{#snippet selectionBar()}
		<SelectionBar
			count={selected.length}
			mayPublish={false}
			mayDelete
			onaction={() => deletion?.ask(selected)}
			onclear={() => (checked = [])}
		/>
	{/snippet}
	<ResourceList
		label="Terms"
		things="terms"
		{result}
		onretry={load}
		shown={rows.length}
		{search}
		placeholder="Search terms…"
		onsearch={(value) => (search = value)}
		columns={7}
		narrowed={{
			active: !!(search || translation),
			by: 'filters',
			clear: () => {
				search = '';
				translation = '';
			},
		}}
		selection={selected.length > 0 ? selectionBar : undefined}
		widths={['w-4', 'w-40', 'w-20']}
		loading={5}
		total={list ? count(rows.length, 'term') : undefined}
	>
		{#snippet toolbar()}
			{#if (list?.locales.length ?? 0) > 1}
				<Select
					class="w-48!"
					aria-label="Translation"
					placeholder="Translation"
					emptyLabel="Any translation"
					bind:value={translation}
					options={[
						{ value: 'missing', label: 'Missing translation' },
						{ value: 'outdated', label: 'Outdated translation' },
					]}
				/>
			{/if}
		{/snippet}
		{#snippet head()}
			{#if !list || mayManage}
				<th class="w-8">
					<Checkbox
						aria-label="Select all"
						checked={rows.length > 0 && selected.length === rows.length}
						indeterminate={selected.length > 0 && selected.length < rows.length}
						disabled={rows.length === 0}
						onCheckedChange={(on) => (checked = on ? rows.map(({ key }) => key) : [])}
					/>
				</th>
			{/if}
			<th>Title</th>
			<th>Description</th>
			<th>Entries</th>
			<th>Locales</th>
			<th>Updated</th>
			<th><span class="sr-only">Actions</span></th>
		{/snippet}
		{#each rows as row (row.key)}
			<tr class={['relative', checked.includes(row.key) ? 'bg-accent' : 'hover:bg-secondary']}>
				{#if mayManage}
					<td class="relative z-1">
						<Checkbox
							aria-label="Select {row.name}"
							checked={checked.includes(row.key)}
							onCheckedChange={(on) => check(row.key, on)}
						/>
					</td>
				{/if}
				<td class="w-1/4 max-w-0 min-w-52">
					{#if mayManage}
						<RowButton
							onclick={() => (form = { term: row })}
							class="block max-w-full truncate font-medium"
						>
							{row.name}
						</RowButton>
					{:else}
						<p class="truncate font-medium">{row.name}</p>
					{/if}
					<p class="truncate font-mono text-xs text-muted-foreground">
						{row.address ? decodeURI(row.address) : row.key}
					</p>
				</td>
				<td class="w-2/5 max-w-0 min-w-40 text-muted-foreground">
					<p class="truncate" title={descriptionOf(row)}>{descriptionOf(row)}</p>
				</td>
				<td>
					{row.entries}{#if row.usedElsewhere}<span
							class="relative z-1"
							title="Also used in sections that you cannot open"
						>
							<span aria-hidden="true">+</span><span class="sr-only">
								and sections that you cannot open
							</span>
						</span>{/if}
				</td>
				<td>
					<EntryLocales
						locales={localesOf(row)}
						meanings={{ present: 'Translated', missing: 'Not translated' }}
					/>
				</td>
				<Caption as="td">{formatAgo(row.updated)}</Caption>
				<!-- Above the button of the row. -->
				<td class="relative z-1 w-12">
					{#if mayManage || row.address}
						<ActionsMenu label="Actions for {row.name}">
							{#if mayManage}
								<MenuItem onSelect={() => (form = { term: row })}>Edit</MenuItem>
							{/if}
							{#if row.address}
								<MenuItem>
									{#snippet child({ props })}
										<a {...props} href={row.address} target="_blank" data-sveltekit-reload>
											View on site
										</a>
									{/snippet}
								</MenuItem>
							{/if}
							{#if mayManage}
								<MenuItem danger onSelect={() => deletion?.ask([row])}>Delete</MenuItem>
							{/if}
						</ActionsMenu>
					{/if}
				</td>
			</tr>
		{/each}

		{#snippet empty()}
			<Empty title="No terms yet" text="Entries can choose terms after you create them.">
				{#if mayManage}
					<Button variant="outline" onclick={() => (form = {})}>New term</Button>
				{/if}
			</Empty>
		{/snippet}
	</ResourceList>

	{#if list}
		{#if form}
			<TermForm
				bind:open={() => form !== undefined, (open) => !open && (form = undefined)}
				taxonomy={list}
				term={form.term}
			/>
		{/if}
		{#if editing}<TaxonomyForm bind:open={editing} taxonomy={list} />{/if}
		<DeleteTerms
			bind:this={deletion}
			{taxonomy}
			terms={list.rows}
			ondeleted={() => {
				checked = [];
				document.getElementById('main')?.focus();
			}}
		/>
	{/if}
	<DeleteTaxonomy
		bind:this={taxonomyDeletion}
		ondeleted={() => {
			gone = true;
			void goto('/admin/taxonomies');
		}}
	/>
{/if}
