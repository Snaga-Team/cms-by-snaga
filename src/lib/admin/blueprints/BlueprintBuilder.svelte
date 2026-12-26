<script lang="ts">
	import LinkIcon from '@lucide/svelte/icons/link';
	import Plus from '@lucide/svelte/icons/plus';
	import { isNested, labelOf } from '../../blueprint-draft.ts';
	import { page } from '$app/state';
	import type { BlueprintView } from '../../server/blueprints/blueprint-types.ts';
	import { api } from '../api.ts';
	import { FLAT, tabOf } from './blueprint-edit.ts';
	import { groupOf, ownerPath, usesOf } from './blueprint-place.ts';
	import { Builder } from './builder.svelte.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import LeaveGuard from '../ui/LeaveGuard.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Tabs from '../ui/Tabs.svelte';
	import AddField from './AddField.svelte';
	import BlueprintPreview from './BlueprintPreview.svelte';
	import BlueprintYaml from './BlueprintYaml.svelte';
	import BuilderCanvas from './BuilderCanvas.svelte';
	import BuilderInspector from './BuilderInspector.svelte';
	import FieldsetUsage from './FieldsetUsage.svelte';
	import InsertFieldset from './InsertFieldset.svelte';
	import NewFieldset from './NewFieldset.svelte';
	import ChangeType from './ChangeType.svelte';
	import RemoveFields from './RemoveFields.svelte';
	import RenameField from './RenameField.svelte';
	import ReviewChanges from './ReviewChanges.svelte';
	import UnusedFields from './UnusedFields.svelte';
	import FindField from './FindField.svelte';
	import MoveFields from './MoveFields.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import { initially } from '../initially.ts';

	/** The parent makes a new one for another blueprint, so `view` is only the start. */
	let { view }: { view: BlueprintView } = $props();
	const builder = new Builder(initially(() => view));
	const { layout, dirty, mayEdit, isFieldset, trail } = $derived(builder);
	const thing = $derived(builder.thing.toLowerCase());
	// A link from the uses of a fieldset names the field.
	const wanted = page.url.searchParams.get('field');
	const start = wanted && builder.find(wanted.split('/'));
	if (start) void builder.focusCard(start.key);

	const group = groupOf(builder.view.area, builder.view.owner);
	const uses = $derived(usesOf(builder.view.area, builder.view.owner, builder.view.uses));
	const place = $derived(
		isFieldset
			? 'Fieldset'
			: group === 'Pages'
				? 'Collections / Pages'
				: `${group} / ${builder.view.ownerTitle}`,
	);
	const status = $derived(
		!mayEdit
			? 'Read only'
			: builder.saving
				? 'Saving…'
				: builder.failure
					? 'Not saved'
					: dirty
						? 'Unsaved changes'
						: '',
	);

	/** Section that gets the new field. */
	let adding = $state<string>();
	let moved = $state.raw<{ keys: string[] } | { section: string }>();
	let finding = $state(false);
	let showsYaml = $state(false);
	let previewing = $state(false);
	/** Section or empty group that gets a fieldset. */
	let inserting = $state.raw<{ section: string } | { key: string }>();
	let sharing = $state(false);
	/** Handle of the fieldset. */
	let usage = $state<string>();
	/** Key of the card. */
	let renaming = $state<string>();
	let retyping = $state<string>();
	let removing = $state.raw<string[]>();
	let showsUnused = $state(false);
	const cardOf = (key: string) => layout.cards.find((card) => card.key === key);
	/** Stored values are worth a question. Without them Undo is enough. */
	function remove(keys: string[]) {
		if (keys.some((key) => builder.usesOf(cardOf(key)!) > 0)) removing = keys;
		else builder.remove(keys);
	}
	/** A shared definition is saved only after its uses are seen. */
	function save() {
		if (isFieldset && builder.view.uses > 0 && dirty && !builder.conflict) {
			builder.reviewing = 'first';
		} else void builder.save();
	}
	/** Titles from the blueprint to the open group. */
	const places = $derived([
		builder.title,
		...trail.map(({ layout, key }) =>
			labelOf(layout.cards.find((card) => card.key === key)!.field),
		),
	]);
	let discarding = $state<'edits' | 'reload'>();
	let reloadError = $state('');

	async function reload() {
		const result = await api('GET', builder.path);
		if (result.ok) builder.reset(result.data);
		else reloadError = result.message;
	}

	const isDialogOpen = $derived(
		adding !== undefined ||
			moved !== undefined ||
			finding ||
			showsYaml ||
			discarding !== undefined ||
			inserting !== undefined ||
			sharing ||
			usage !== undefined ||
			renaming !== undefined ||
			retyping !== undefined ||
			removing !== undefined ||
			showsUnused ||
			builder.reviewing !== undefined,
	);
	function onkeydown(event: KeyboardEvent) {
		if (previewing || isDialogOpen) return;
		const isCommand = (event.metaKey || event.ctrlKey) && !event.altKey;
		if (
			isCommand &&
			!event.shiftKey &&
			(event.key.toLowerCase() === 's' || event.code === 'KeyS')
		) {
			event.preventDefault();
			if (!event.repeat) save();
		}
		if (isCommand && event.shiftKey && (event.key.toLowerCase() === 'f' || event.code === 'KeyF')) {
			event.preventDefault();
			finding = true;
		}
	}

	/** A field dragged over a tab opens it. */
	let hovering: ReturnType<typeof setTimeout> | undefined;
	function hoverTab(tab: string) {
		clearTimeout(hovering);
		if (!builder.moving || tab === builder.tab) return;
		hovering = setTimeout(() => {
			if (!builder.moving) return;
			builder.tab = tab;
			const section = layout.tabs.find(({ handle }) => handle === tab)?.sections[0];
			if (section) builder.aim(section.handle, undefined);
		}, 500);
	}
	const errorsIn = (tab: string) =>
		layout.cards.filter(
			(card) => builder.hasError(card) && tabOf(layout, card.field.section ?? FLAT)?.handle === tab,
		).length;
	const allErrors = $derived(
		builder.failure && builder.errors.length === 0 ? builder.failure.message : undefined,
	);
</script>

<svelte:window {onkeydown} />

{#if previewing}
	<BlueprintPreview
		view={builder.file}
		draft={builder.draft}
		moves={builder.moves}
		onclose={() => (previewing = false)}
	/>
{:else}
	<PageHeader
		title={places.at(-1) || builder.thing}
		context={trail.length > 0
			? places.at(-2) || builder.thing
			: isFieldset
				? 'Fieldsets'
				: 'Blueprints'}
		{...trail.length > 0
			? { onback: () => builder.leave() }
			: { back: isFieldset ? '/admin/blueprints/fieldsets' : '/admin/blueprints' }}
		note={trail.length > 0
			? [...places, builder.parent?.type === 'repeater' ? 'Row fields' : 'Fields'].join(' / ')
			: isFieldset
				? `Fieldset · ${builder.view.uses > 0 ? `Used by ${uses}` : 'Not used'}`
				: `${place} · ${uses}`}
	>
		<p class="flex min-h-8 items-center text-muted-foreground" role="status">{status}</p>
		<Button variant="outline" onclick={() => (previewing = true)}>Preview</Button>
		<Button variant="outline" onclick={() => (showsYaml = true)}>View YAML</Button>
		<ActionsMenu label="Blueprint actions" variant="outline">
			{#if isFieldset}
				<MenuItem onSelect={() => (usage = builder.view.owner)}>View usage</MenuItem>
			{:else}
				<MenuItem>
					{#snippet child({ props })}
						<a {...props} href={ownerPath(builder.view.area, builder.view.owner)}>
							Open {builder.view.ownerTitle}
						</a>
					{/snippet}
				</MenuItem>
			{/if}
			<MenuItem onSelect={() => (showsUnused = true)}>
				Unused fields
				{#if builder.unused.length > 0}
					<span class="ml-auto text-xs text-muted-foreground">{builder.unused.length}</span>
				{/if}
			</MenuItem>
			{#if mayEdit}
				<MenuItem disabled={!dirty || builder.saving} onSelect={() => (discarding = 'edits')}>
					Discard changes
				</MenuItem>
			{/if}
		</ActionsMenu>
		{#if mayEdit}
			<Button
				onclick={save}
				disabled={!dirty || builder.saving || builder.conflict || !builder.title.trim()}
			>
				Save
			</Button>
		{/if}
	</PageHeader>

	{#if builder.conflict}
		<div class="mb-4">
			<Alert title="The file changed on disk">
				<p>
					Nothing was overwritten, and your edits are still here. Copy what you need from View YAML,
					then load the new version.
				</p>
				<div class="mt-3 flex gap-2">
					<Button variant="outline" size="sm" onclick={() => (showsYaml = true)}>View YAML</Button>
					<Button variant="outline" size="sm" onclick={() => (discarding = 'reload')}>
						Load new version
					</Button>
				</div>
				{#if reloadError}<p class="mt-2">{reloadError}</p>{/if}
			</Alert>
		</div>
	{:else if builder.errors.length > 0}
		<div class="mb-4">
			<Alert title="The {thing} was not saved">
				<ul class="list-disc pl-4">
					{#each builder.errors as { handle, message }, index (index)}
						{const name = $derived(builder.nameOf(handle))}
						<li>{name ? `${name}: ` : ''}{message}</li>
					{/each}
				</ul>
			</Alert>
		</div>
	{:else if allErrors}
		<div class="mb-4"><Alert title="The {thing} was not saved">{allErrors}</Alert></div>
	{/if}

	{#snippet tools()}
		{#if trail.length > 0}
			<nav aria-label="Place" class="flex min-w-0 flex-wrap items-center gap-1">
				{#each places as name, depth (depth)}
					{#if depth > 0}<span aria-hidden="true" class="text-muted-foreground">/</span>{/if}
					{#if depth < trail.length}
						<Button variant="ghost" size="sm" onclick={() => builder.leave(depth)}>{name}</Button>
					{:else}
						<span aria-current="location" class="px-2 text-xs font-medium">{name}</span>
					{/if}
				{/each}
			</nav>
		{:else if isFieldset}
			<p class="flex items-center gap-2 font-medium">
				<LinkIcon class="size-4" aria-hidden="true" />
				Shared fields
			</p>
		{/if}
		<div class="ml-auto flex items-center gap-2">
			<Button variant="ghost" onclick={() => (finding = true)}>
				Find field
				<kbd class="font-mono text-xs text-muted-foreground max-md:hidden">Ctrl+Shift+F</kbd>
			</Button>
			{#if isFieldset && trail.length === 0}
				<Button variant="outline" onclick={() => (usage = builder.view.owner)}>View usage</Button>
			{/if}
			{#if mayEdit}
				{#if builder.isFlat}
					<Button variant="outline" onclick={() => (adding = FLAT)}>Add field</Button>
				{:else}
					<Button variant="outline" onclick={() => builder.newSection(builder.tab)}>
						Add section
					</Button>
				{/if}
			{/if}
		</div>
	{/snippet}
	{#snippet end()}
		{#if mayEdit}
			<Button variant="ghost" size="icon" aria-label="Add tab" onclick={() => builder.newTab()}>
				<Plus aria-hidden="true" />
			</Button>
		{/if}
		{#if !builder.isFlat}
			<Button
				variant="ghost"
				onclick={() => (builder.selected = { kind: 'tab', handle: builder.tab })}
			>
				Edit tab
			</Button>
		{/if}
		{@render tools()}
	{/snippet}
	{#snippet body()}
		<div class="flex flex-wrap items-start gap-4">
			<BuilderCanvas
				{builder}
				onadd={(section) => (adding = section)}
				onsend={(section) => (moved = { section })}
				oninsert={(section) => (inserting = { section })}
			/>
			<BuilderInspector
				{builder}
				{place}
				{uses}
				onmove={(keys) => (moved = { keys })}
				onsend={(section) => (moved = { section })}
				onremove={remove}
				onrename={() => (renaming = builder.cards[0]?.key)}
				onretype={() => (retyping = builder.cards[0]?.key)}
				onshare={() => (sharing = true)}
				oninsert={(key) => (inserting = { key })}
				onusage={() => (usage = builder.view.owner)}
				onyaml={() => (showsYaml = true)}
				onpreview={() => (previewing = true)}
			/>
		</div>
	{/snippet}

	{#if builder.isFlat || builder.view.isInside}
		<div class="mb-4 flex flex-wrap items-center gap-2">{@render tools()}</div>
		{@render body()}
	{:else}
		<Tabs
			label="Tabs of the form"
			value={builder.tab}
			tabs={layout.tabs.map(({ handle, label }) => ({ value: handle, label: label || 'No name' }))}
			onchange={(tab) => builder.openTab(tab)}
			onhover={hoverTab}
			{end}
		>
			{#snippet tab({ value, label })}
				{const errors = $derived(errorsIn(value))}
				{label}
				{#if errors > 0}
					<span class="ml-1 bg-destructive-subtle px-1 text-xs text-destructive-subtle-foreground">
						{errors}<span class="sr-only"> {errors === 1 ? 'mistake' : 'mistakes'}</span>
					</span>
				{/if}
			{/snippet}
			{@render body()}
		</Tabs>
	{/if}
{/if}

{#if adding !== undefined}
	{const section = $derived(adding)}
	<AddField
		bind:open={() => true, (open) => !open && (adding = undefined)}
		{builder}
		onpick={(type) => builder.add(type, section)}
	/>
{/if}
{#if moved}
	<MoveFields
		bind:open={() => moved !== undefined, (open) => !open && (moved = undefined)}
		{builder}
		what={moved}
	/>
{/if}
{#if inserting}
	{const target = $derived(inserting)}
	<InsertFieldset
		bind:open={() => true, (open) => !open && (inserting = undefined)}
		{builder}
		asks={'section' in target}
		oninsert={(fieldset, handle) =>
			builder.insertFieldset(
				fieldset,
				'section' in target ? { section: target.section, handle } : target,
			)}
	/>
{/if}
{#if sharing}
	{const cards = builder.cards}
	<NewFieldset
		bind:open={sharing}
		title={cards.length === 1 ? labelOf(cards[0]!.field) : ''}
		note={cards.length === 1 && isNested(cards[0]!.field)
			? 'Its fields will become shared. Paths and values stay the same.'
			: `${count(cards.length, 'selected field')} will become shared.`}
		content={builder.shared(cards)}
		oncreated={(made) => builder.replaceShared(cards, made)}
	/>
{/if}
{#if usage}
	<FieldsetUsage
		bind:open={() => usage !== undefined, (open) => !open && (usage = undefined)}
		handle={usage}
	/>
{/if}
{#if builder.reviewing}
	<ReviewChanges
		bind:open={() => true, (open) => !open && (builder.reviewing = undefined)}
		{builder}
	/>
{/if}
{#if renaming !== undefined && cardOf(renaming)}
	<RenameField
		bind:open={() => true, (open) => !open && (renaming = undefined)}
		{builder}
		card={cardOf(renaming)!}
	/>
{/if}
{#if retyping !== undefined && cardOf(retyping)}
	<ChangeType
		bind:open={() => true, (open) => !open && (retyping = undefined)}
		{builder}
		card={cardOf(retyping)!}
	/>
{/if}
{#if removing}
	{const keys = $derived(removing)}
	<RemoveFields
		bind:open={() => true, (open) => !open && (removing = undefined)}
		{builder}
		cards={layout.cards.filter(({ key }) => keys.includes(key))}
		onremove={() => builder.remove(keys)}
	/>
{/if}
{#if showsUnused}<UnusedFields bind:open={showsUnused} {builder} />{/if}
{#if finding}<FindField bind:open={finding} {builder} />{/if}
{#if showsYaml}
	<BlueprintYaml
		bind:open={showsYaml}
		file={builder.view.path}
		saved={builder.view.yaml}
		working={dirty ? { path: builder.path, draft: builder.draft, moves: builder.moves } : undefined}
	/>
{/if}
<AlertDialog
	bind:open={() => discarding !== undefined, (open) => !open && (discarding = undefined)}
	title="Discard changes?"
	description="Your edits of this {thing} are not saved and will be lost."
	confirm="Discard changes"
	cancel="Keep editing"
	onconfirm={() => {
		if (discarding === 'reload') void reload();
		else builder.reset(builder.file);
	}}
/>
<LeaveGuard {dirty} {thing} />
