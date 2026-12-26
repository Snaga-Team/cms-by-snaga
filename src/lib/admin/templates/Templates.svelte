<script lang="ts" module>
	import { SvelteSet } from 'svelte/reactivity';

	/** Files of the templates and sections whose variants are on the screen. */
	const opened = new SvelteSet<string>();
</script>

<script lang="ts">
	import { goto } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import type { TemplateList, TemplateRow } from '../../server/templates/templates-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { count, formatAgo } from '../format.ts';
	import { layoutKinds, type LayoutArea } from './layout-kinds.ts';
	import { LEVEL } from '../tree-drag.svelte.ts';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Button from '../ui/Button.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import StatusBadge from '../ui/StatusBadge.svelte';
	import DeleteTemplate from './DeleteTemplate.svelte';
	import LayoutTabs from './LayoutTabs.svelte';
	import NewTemplate from './NewTemplate.svelte';
	import SectionUses from './SectionUses.svelte';
	import TreeCell from '../TreeCell.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowLink from '../ui/RowLink.svelte';

	/** Shared sections are listed in the same way. */
	let { area }: { area: LayoutArea } = $props();
	const kind = $derived(layoutKinds[area]);
	const isSection = $derived(area === 'sections');
	const short = $derived(isSection ? 'section' : 'template');
	const variantsOf = $derived(isSection ? 'Variants' : 'Layouts');
	const variantLine = $derived(isSection ? 'variant' : 'layout');

	let result = $state.raw<ApiResult<TemplateList>>();
	let search = $state('');
	/** `of` is the template that gets another layout. */
	let creating = $state.raw<{ of?: { handle: string; title: string } }>();
	let deletion = $state<DeleteTemplate>();
	let uses = $state<SectionUses>();

	const mayManage = $derived(result?.ok && result.data.mayManage);
	const wanted = $derived(search.trim().toLowerCase());
	const matches = (...texts: string[]) => texts.join('\n').toLowerCase().includes(wanted);
	const fileOf = ({ handle }: TemplateRow) =>
		`${area}/${handle}${isSection ? '/section.yaml' : ''}`;

	/** While searching: the found ones, with the templates that found layouts are in. */
	const rows = $derived(
		(result?.ok ? result.data.rows : []).flatMap((row) => {
			const isFound = matches(row.title, fileOf(row));
			const variants = row.variants.filter(({ handle, title }) =>
				matches(title, `${variantLine}: ${handle}`),
			);
			if (wanted && !isFound && variants.length === 0) return [];
			const nested = row.variants.length > 1;
			const isOpen = nested && (wanted ? variants.length > 0 : opened.has(fileOf(row)));
			return { ...row, isFound, nested, isOpen, shown: wanted ? variants : row.variants };
		}),
	);
	const total = $derived(result?.ok ? result.data.rows.length : 0);

	async function load() {
		result = await api('GET', area);
	}
	$effect(() => {
		void changes[area];
		void load();
	});
</script>

<PageHeader title="Templates" context="Structure">
	<ActionsMenu label="Section actions" variant="outline">
		<MenuItem onSelect={() => void goto('?view=deleted')}>
			Deleted {kind.things}
		</MenuItem>
	</ActionsMenu>
	{#if mayManage}
		<Button onclick={() => (creating = {})}>
			<Plus aria-hidden="true" />
			New {short}
		</Button>
	{/if}
</PageHeader>
{#snippet actions(name: string, items: [label: string, act: () => void, isDanger?: boolean][])}
	<!-- Above the link of the row. -->
	<td class="relative z-1 w-12">
		{#if mayManage}
			<ActionsMenu label="Actions for {name}">
				{#each items as [label, act, isDanger] (label)}
					<MenuItem danger={isDanger} onSelect={act}>
						{label}
					</MenuItem>
				{/each}
			</ActionsMenu>
		{/if}
	</td>
{/snippet}

<div style:--level="{LEVEL}px">
	<ResourceList
		label={kind.list}
		things={kind.things}
		{result}
		onretry={load}
		shown={rows.length}
		{search}
		placeholder="Search {short}s…"
		onsearch={(value) => (search = value)}
		columns={5}
		narrowed={{ active: !!search, title: `No matching ${short}s`, clear: () => (search = '') }}
		widths={['w-40', 'w-16']}
		total={result?.ok
			? `${rows.length === total ? '' : `${rows.length} of `}${count(total, short)}`
			: undefined}
	>
		{#snippet toolbar()}
			<LayoutTabs current={area} />
		{/snippet}
		{#snippet head()}
			<th class="pl-7!">Title</th>
			<th>{isSection ? 'Used on' : 'Collections'}</th>
			<th>{isSection ? 'Pages' : 'Entries'}</th>
			<th>Updated</th>
			<th><span class="sr-only">Actions</span></th>
		{/snippet}
		{#each rows as row (row.handle)}
			{const href = $derived(`/admin/${area}/${row.handle}`)}
			<tr class="relative hover:bg-secondary">
				<td class="relative w-2/5">
					<TreeCell
						depth={0}
						nested={row.nested}
						isOpen={row.isOpen}
						label="{variantsOf} of {row.title}"
						disabled={!!wanted}
						ontoggle={() => {
							if (!opened.delete(fileOf(row))) opened.add(fileOf(row));
						}}
					>
						<div class="min-w-0">
							<RowLink {href} class={['font-medium', !row.isFound && 'text-muted-foreground']}>
								{row.title}
							</RowLink>
							<p class="font-mono text-xs text-muted-foreground">{fileOf(row)}</p>
						</div>
					</TreeCell>
				</td>
				<td class="text-muted-foreground">
					{row.collections.join(', ') || (isSection ? 'Not used' : 'Not used yet')}
				</td>
				<td>{row.entries}</td>
				<Caption as="td">{formatAgo(row.updated)}</Caption>
				{@render actions(row.title, [
					['Edit', () => void goto(href)],
					['Add variant', () => (creating = { of: row })],
					isSection
						? ['View usage', () => uses?.ask(row)]
						: ['Delete', () => deletion?.ask(row), true],
				])}
			</tr>
			{#if row.isOpen}
				{#each row.shown as { handle, title, state, entries } (handle)}
					{const own = $derived(`${href}?variant=${handle}`)}
					<tr class="relative hover:bg-secondary">
						<td class="relative">
							<TreeCell
								depth={1}
								nested={false}
								isOpen={false}
								label=""
								disabled
								ontoggle={() => {}}
							>
								<div class="min-w-0">
									<RowLink href={own} class="font-medium">{title}</RowLink>
									<p class="font-mono text-xs text-muted-foreground">{variantLine}: {handle}</p>
								</div>
							</TreeCell>
						</td>
						<td>
							{#if state && state !== 'published'}<StatusBadge status={state} />{/if}
						</td>
						<td>{entries}</td>
						<td></td>
						{@render actions(`${row.title}, ${title}`, [
							['Edit', () => void goto(own)],
							...(isSection
								? ([['View usage', () => uses?.ask({ ...row, variant: { handle, title } })]] as [
										string,
										() => void,
									][])
								: handle === 'default'
									? []
									: ([
											['Delete', () => deletion?.ask({ ...row, variant: { handle, title } }), true],
										] as [string, () => void, boolean][])),
						])}
					</tr>
				{/each}
			{/if}
		{/each}

		{#snippet empty()}
			<Empty
				title="No {kind.things} yet"
				text={isSection
					? 'A shared section, such as a header, is edited once and shown on many pages.'
					: 'A template keeps what is the same around the content of many entries.'}
			>
				{#if mayManage}
					<Button variant="outline" onclick={() => (creating = {})}>New {short}</Button>
				{/if}
			</Empty>
		{/snippet}
	</ResourceList>
</div>

{#if creating}
	<NewTemplate
		bind:open={() => true, (open) => !open && (creating = undefined)}
		{area}
		of={creating.of}
		collections={result?.ok ? result.data.collections : []}
	/>
{/if}
<DeleteTemplate bind:this={deletion} ondeleted={() => document.getElementById('main')?.focus()} />
<SectionUses
	bind:this={uses}
	mayDelete={!!mayManage}
	ondeleted={() => document.getElementById('main')?.focus()}
/>
