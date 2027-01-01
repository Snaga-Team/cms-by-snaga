<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Plus from '@lucide/svelte/icons/plus';
	import { onMount } from 'svelte';
	import { fieldOf, type MenuItem as MenuEntry } from '../../menu.ts';
	import type { MenuView } from '../../server/navigation/menus-types.ts';
	import { localeName } from '../content/draft-form.svelte.ts';
	import { collapsed, MenuEditor } from './menu-editor.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Checkbox from '../ui/Checkbox.svelte';
	import Empty from '../ui/Empty.svelte';
	import LocaleBadge from '../ui/LocaleBadge.svelte';
	import Select from '../ui/Select.svelte';
	import Table from '../ui/Table.svelte';
	import TableToolbar from '../ui/TableToolbar.svelte';
	import DraftAlerts from '../content/DraftAlerts.svelte';
	import DraftPanels from '../content/DraftPanels.svelte';
	import MenuDialogs from './MenuDialogs.svelte';
	import { kindOf, kinds } from './MenuItemDialog.svelte';
	import SelectionBar from '../SelectionBar.svelte';
	import SetDraft from '../globals/SetDraft.svelte';
	import TreeArea from '../TreeArea.svelte';
	import TreeCell from '../TreeCell.svelte';
	import TreeHandle from '../TreeHandle.svelte';
	import TreeMark from '../TreeMark.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import MenuSeparator from '../ui/MenuSeparator.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowButton from '../ui/RowButton.svelte';
	import { initially } from '../initially.ts';

	/** The parent makes a new form for another menu or locale, so `view` is only the start. */
	let { view }: { view: MenuView } = $props();
	const { originLocale } = initially(() => view);
	const menu = new MenuEditor(
		initially(() => view),
		forgetAddress,
	);
	const { form, handle, title, locale, mayArrange, drag } = menu;
	const { mayEdit, isTranslation } = form;
	const { stored } = $derived(form);
	const { rows, found, wanted, selected, shownKeys, details, editing } = $derived(menu);

	function forgetAddress() {
		if (!page.url.searchParams.has('item')) return;
		const query = new URLSearchParams(page.url.searchParams.toString());
		query.delete('item');
		void goto(`?${query}`, { replace: true, reset: false });
	}
	/** Every locale has a draft of its own, so this one is saved first. */
	async function openLocale(item: MenuEntry, next: string) {
		menu.put(item);
		if (form.dirty && !(await form.save())) {
			// The dialog stays open, and shows why.
			if (form.newer) menu.editing = undefined;
			return;
		}
		await goto(`?${new URLSearchParams({ locale: next, item: item.id })}`);
	}
	onMount(() => menu.reveal(fieldOf(page.url.searchParams.get('item') ?? '', 'label')));

	const isHere = (to: URL) =>
		to.pathname === page.url.pathname &&
		(to.searchParams.get('locale') ?? originLocale) === locale &&
		!to.searchParams.has('view');
</script>

<SetDraft
	area="navigation"
	{form}
	{handle}
	{title}
	note={stored.draft ? 'Unpublished draft' : ''}
	busy={!!editing}
	stays={isHere}
	onapplied={() => void menu.reload()}
>
	{#snippet actions(discard)}
		<ActionsMenu label="Menu actions" variant="outline">
			<MenuItem
				class="text-danger-text data-disabled:opacity-50"
				disabled={!discard}
				onSelect={() => discard?.()}
			>
				Discard draft
			</MenuItem>
		</ActionsMenu>
		{#if mayArrange}
			<Button variant="outline" onclick={() => menu.add()}>
				<Plus aria-hidden="true" />
				Add item
			</Button>
		{/if}
	{/snippet}

	<DraftAlerts {form} thing="menu" />
	<!-- The dialog shows its own. -->
	{#if form.errors.length > 0 && !editing}
		<Alert title="Check these items">
			<ul>
				{#each form.errors as { handle, message } (handle)}<li>{message}</li>{/each}
			</ul>
		</Alert>
		<div class="h-6"></div>
	{/if}

	{#if selected.length > 0}
		<SelectionBar
			count={selected.length}
			mayPublish={false}
			mayDelete
			onaction={() => menu.ask(selected)}
			onclear={() => (menu.checked = [])}
		/>
	{:else}
		<TableToolbar
			search={menu.search}
			placeholder="Search items…"
			onsearch={(value) => (menu.search = value)}
		>
			{#if view.locales.length > 1}
				<Select
					class="w-48"
					aria-label="Locale"
					bind:value={
						() => locale, (next) => void goto(`?${new URLSearchParams({ locale: next })}`)
					}
					options={view.locales.map((item) => ({
						value: item.locale,
						label: `${localeName(item.locale)}${item.locale === originLocale ? ' · Origin' : ''}`,
					}))}
				/>
			{/if}
		</TableToolbar>
	{/if}

	<div class="flex flex-wrap items-start gap-6">
		<div class="min-w-0 flex-[1_1_36rem]">
			<TreeArea {drag}>
				<Table label="Menu items" state={rows.length === 0 ? empty : undefined}>
					{#snippet head()}
						{#if mayArrange}
							<th class="w-8">
								<Checkbox
									aria-label="Select all items"
									checked={rows.length > 0 && selected.length === shownKeys.size}
									indeterminate={selected.length > 0 && selected.length < shownKeys.size}
									disabled={rows.length === 0}
									onCheckedChange={(on) => (menu.checked = on ? [...shownKeys] : [])}
								/>
							</th>
						{/if}
						<th class="pl-7!">Title</th>
						<th>Type</th>
						<th>Locales</th>
						<th><span class="sr-only">Actions</span></th>
					{/snippet}
					{#each rows as row (row.key)}
						{const { depth } = $derived(row.place)}
						<tr
							data-key={row.key}
							class={[
								'group relative',
								selected.includes(row.key) ? 'bg-accent' : 'hover:bg-secondary',
								drag.classOf(row.key),
							]}
						>
							{#if mayArrange}
								<td class="relative z-1">
									<Checkbox
										aria-label="Select {row.title}"
										checked={selected.includes(row.key)}
										onCheckedChange={(on) =>
											(menu.checked = on
												? [...menu.checked, row.key]
												: menu.checked.filter((key) => key !== row.key))}
									/>
								</td>
							{/if}
							<td class="relative w-2/5 max-w-0 min-w-60">
								<TreeCell
									{depth}
									nested={(row.item.items ?? []).length > 0}
									isOpen={!!wanted || !collapsed.has(menu.branch(row.key))}
									label="Items in {row.title}"
									disabled={!!wanted}
									ontoggle={() => menu.toggle(row.key)}
								>
									<div class="min-w-0">
										<RowButton
											class={[
												'block max-w-full truncate text-left font-medium',
												!found.has(row.key) && 'text-muted-foreground',
											]}
											onclick={() => menu.open(row.item, depth)}
										>
											{row.title}
										</RowButton>
										<Caption verbatim class="truncate">{row.link}</Caption>
									</div>
								</TreeCell>
							</td>
							<td class="text-muted-foreground">
								<span class="mr-2">{kinds[kindOf(row.item)]}</span>
								{#if row.problem}
									<Badge>
										<span class="size-1.5 bg-warning" aria-hidden="true"></span>
										{row.problem}
									</Badge>
								{/if}
								<TreeMark {drag} key={row.key} />
							</td>
							<td>
								<span class="flex flex-wrap gap-1">
									{#each view.locales as item (item.locale)}
										{const isFilled = $derived(menu.filledIn(item.locale, row.key))}
										<LocaleBadge
											locale={item.locale}
											status={isFilled ? 'published' : undefined}
											outdated={menu.outdatedIn(item.locale, row.key)}
											meaning={isFilled ? 'Has text' : 'No text'}
										/>
									{/each}
								</span>
							</td>
							<!-- Above the button of the row. -->
							<td class="relative z-1 w-20">
								{#if mayArrange}
									<div class="flex items-center justify-end">
										{#if !wanted}<TreeHandle {drag} {row} />{/if}
										<ActionsMenu label="Actions for {row.title}">
											<MenuItem onSelect={() => menu.open(row.item, depth)}>Edit</MenuItem>
											{#if !row.leaf && depth + 1 < details.maxDepth}
												<MenuItem onSelect={() => menu.add(row)}>Add nested item</MenuItem>
											{/if}
											<MenuSeparator />
											<MenuItem danger onSelect={() => menu.ask([row.key])}>Delete</MenuItem>
										</ActionsMenu>
									</div>
								{/if}
							</td>
						</tr>
					{/each}
				</Table>
			</TreeArea>
			{#if mayEdit && isTranslation}
				<p class="mt-4 text-muted-foreground">
					The order and the links are the same in all locales. Edit them in {form.originName}.
				</p>
			{/if}
		</div>
		{#if form.newer || isTranslation}
			<aside class="flex w-80 flex-col gap-6 max-sm:w-full"><DraftPanels {form} /></aside>
		{/if}
	</div>
</SetDraft>

<MenuDialogs {menu} onlocale={openLocale} />

{#snippet empty()}
	{#if wanted}
		<Empty title="No matching items" text="Try another name or clear the search.">
			<Button variant="outline" onclick={() => (menu.search = '')}>Clear search</Button>
		</Empty>
	{:else}
		<Empty title="No items yet" text="Add links to pages, entries or other sites.">
			{#if mayArrange}<Button variant="outline" onclick={() => menu.add()}>Add item</Button>{/if}
		</Empty>
	{/if}
{/snippet}
