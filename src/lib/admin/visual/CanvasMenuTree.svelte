<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import { onMount, untrack } from 'svelte';
	import type { SetPreview } from '../../server/globals/globals-types.ts';
	import type { MenuView } from '../../server/navigation/menus-types.ts';
	import { api } from '../api.ts';
	import { count } from '../format.ts';
	import { collapsed, MenuEditor } from '../navigation/menu-editor.svelte.ts';
	import type { PageMenu } from './page-menu.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import RowButton from '../ui/RowButton.svelte';
	import DraftAlerts from '../content/DraftAlerts.svelte';
	import DraftPanels from '../content/DraftPanels.svelte';
	import MenuDialogs from '../navigation/MenuDialogs.svelte';
	import SetDraft from '../globals/SetDraft.svelte';
	import TreeArea from '../TreeArea.svelte';
	import TreeCell from '../TreeCell.svelte';
	import TreeHandle from '../TreeHandle.svelte';
	import TreeMark from '../TreeMark.svelte';
	import { initially } from '../initially.ts';

	/** The parent makes a new one for another menu, so `view` is only the start. */
	let { view, menu, onclose }: { view: MenuView; menu: PageMenu; onclose: () => void } = $props();
	const editor = new MenuEditor(initially(() => view));
	const { form, handle, title, locale, drag, mayArrange } = editor;
	const { rows, all, editing } = $derived(editor);
	let heading = $state<HTMLElement>();
	onMount(() => heading?.focus());

	$effect(() => {
		menu.dirty = form.dirty;
	});
	let latest = 0;
	let isShown = false;
	$effect(() => {
		const data = $state.snapshot(form.values);
		const wait = setTimeout(() => untrack(() => void show(data)), isShown ? 300 : 0);
		isShown = true;
		return () => clearTimeout(wait);
	});
	/** What the server refuses, such as an item without a link yet, is not on the page. */
	async function show(data: Record<string, unknown>) {
		const request = ++latest;
		const result = await api('POST', `navigation/${handle}/preview`, { locale, data });
		if (request === latest && result.ok && menu.opened) menu.edit = { name: result.data.edit };
	}

	let closing = $state(false);
	const close = () => (form.dirty ? (closing = true) : onclose());
</script>

<SetDraft
	area="navigation"
	{form}
	{handle}
	{title}
	busy={!!editing}
	onapplied={() => void editor.reload()}
	ondiscard={menu.close}
>
	{#snippet header({ save, review, maySave, mayReview })}
		<div class="flex h-15 shrink-0 items-center justify-between gap-2 border-b px-3">
			<h2
				bind:this={heading}
				tabindex="-1"
				class="min-w-0 truncate font-mono text-xs tracking-wide uppercase outline-none"
			>
				{title} / {count(all.length, 'item')}
			</h2>
			<Button variant="ghost" size="icon" aria-label="Back to the page" onclick={close}>
				<X aria-hidden="true" />
			</Button>
		</div>
		{#if form.mayEdit}
			<div class="flex flex-wrap items-center gap-2 border-b p-3">
				<Button size="sm" variant="outline" disabled={!maySave} onclick={save}>Save draft</Button>
				<Button size="sm" disabled={!mayReview} onclick={review}>Review changes</Button>
				<p class="text-xs text-muted-foreground" role="status">{form.status}</p>
			</div>
		{/if}
	{/snippet}
	<div class="min-h-0 flex-1 overflow-y-auto">
		<!-- Only what is there takes room. -->
		<div class="*:mx-3 *:mt-3 *:empty:hidden">
			<DraftAlerts {form} thing="menu" />
			{#if form.errors.length > 0 && !editing}
				<Alert title="Check these items">
					<ul>
						{#each form.errors as { handle, message } (handle)}<li>{message}</li>{/each}
					</ul>
				</Alert>
			{/if}
			{#if form.newer}<DraftPanels {form} />{/if}
		</div>
		<TreeArea {drag}>
			<ul aria-label="Items of {title}">
				{#each rows as row (row.key)}
					<li
						data-key={row.key}
						class={[
							'group relative flex h-10 items-center hover:bg-secondary',
							drag.classOf(row.key),
						]}
					>
						<div class="min-w-0 flex-1 pl-4">
							<TreeCell
								depth={row.place.depth}
								nested={(row.item.items ?? []).length > 0}
								isOpen={!collapsed.has(editor.branch(row.key))}
								label="Items in {row.title}"
								disabled={false}
								ontoggle={() => editor.toggle(row.key)}
							>
								<RowButton
									title={row.link}
									class="min-w-0 flex-1 truncate text-left font-medium"
									onclick={() => editor.open(row.item, row.place.depth)}
								>
									{row.title}
									{#if row.problem}<span class="sr-only">{row.problem}</span>{/if}
								</RowButton>
								{#if row.problem}
									<span class="size-1.5 shrink-0 bg-warning" aria-hidden="true"></span>
								{/if}
							</TreeCell>
						</div>
						{#if mayArrange}
							<!-- Above the button of the row. -->
							<div class="relative z-1 flex shrink-0 items-center">
								<TreeHandle {drag} {row} />
								<Button
									variant="ghost"
									size="icon"
									class="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
									aria-label="Delete {row.title}"
									title="Delete"
									onclick={() => editor.ask([row.key])}
								>
									<X aria-hidden="true" />
								</Button>
							</div>
						{/if}
						<TreeMark {drag} key={row.key} />
					</li>
				{/each}
			</ul>
		</TreeArea>
		{#if rows.length === 0}<p class="p-4 text-muted-foreground">No items yet.</p>{/if}
	</div>
	<div class="flex flex-wrap gap-2 border-t p-3">
		{#if mayArrange}
			<Button variant="outline" onclick={() => editor.add()}>
				<Plus aria-hidden="true" />
				Add item
			</Button>
		{:else if form.isTranslation && form.mayEdit}
			<p class="w-full text-muted-foreground">
				The order and the links are the same in all locales. Edit them in {form.originName}.
			</p>
		{/if}
		<Button variant="ghost" href="/admin/navigation/{handle}?{new URLSearchParams({ locale })}">
			Open menu tree
		</Button>
	</div>
</SetDraft>

<MenuDialogs menu={editor} />
<AlertDialog
	bind:open={closing}
	title="Save changes to {title}?"
	description="The site keeps the menu it has until you review the changes and publish them."
	confirm="Save and close"
	cancel="Stay"
	other={{ label: 'Discard', act: onclose }}
	onconfirm={() => void form.save().then((isSaved) => isSaved && onclose())}
/>
