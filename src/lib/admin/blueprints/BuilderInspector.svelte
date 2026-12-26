<script lang="ts">
	import Lock from '@lucide/svelte/icons/lock';
	import { labelOf, type RawSection } from '../../blueprint-draft.ts';
	import { FLAT } from './blueprint-edit.ts';
	import { infoOf } from '../../field-types.ts';
	import {
		canMoveTab,
		cardsIn,
		hasValue,
		isSystemTab,
		moveTab,
		patchSection,
		removeTab,
		renameTab,
		sectionProblem,
		sectionsOf,
		tabProblem,
	} from './blueprint-edit.ts';
	import InspectorShell from '../builder-parts/InspectorShell.svelte';
	import WidthSetting from '../builder-parts/WidthSetting.svelte';
	import type { Builder, Panel } from './builder.svelte.ts';
	import { iconOf } from './field-icons.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Tabs from '../ui/Tabs.svelte';
	import Textarea from '../ui/Textarea.svelte';
	import ConditionsEditor from './ConditionsEditor.svelte';
	import { rowsOf } from './blueprint-place.ts';
	import InspectorRow from '../InspectorRow.svelte';
	import FieldRules from './FieldRules.svelte';
	import FieldSettings from './FieldSettings.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';

	/** What is selected: one field or several, a section, a tab, or nothing. */
	interface Props {
		builder: Builder;
		/** `Collections / Blog`. */
		place: string;
		uses: string;
		onmove: (keys: string[]) => void;
		onsend: (section: string) => void;
		onremove: (keys: string[]) => void;
		onrename: () => void;
		onretype: () => void;
		/** Makes a fieldset of the selected fields. */
		onshare: () => void;
		/** Gives a fieldset to an empty group. */
		oninsert: (key: string) => void;
		onusage: () => void;
		onyaml: () => void;
		onpreview: () => void;
	}
	let {
		builder,
		place,
		uses,
		onmove,
		onsend,
		onremove,
		onrename,
		onretype,
		onshare,
		oninsert,
		onusage,
		onyaml,
		onpreview,
	}: Props = $props();
	const { layout, selected, cards, view, mayEdit } = $derived(builder);

	const card = $derived(cards.length === 1 ? cards[0] : undefined);
	const section = $derived(
		selected?.kind === 'section'
			? sectionsOf(layout).find(({ handle }) => handle === selected.handle)
			: undefined,
	);
	const tab = $derived(
		selected?.kind === 'tab'
			? layout.tabs.find(({ handle }) => handle === selected.handle)
			: undefined,
	);
	const removal = $derived(builder.removeProblem(cards));
	const sharing = $derived(builder.shareProblem(cards));
	const maySee = $derived(view.area !== 'taxonomies');
	const keys = $derived(cards.map(({ key }) => key));

	const panels = $derived([
		{ value: 'settings', label: 'Settings' },
		{ value: 'validation', label: 'Validation' },
		// A flat form and the system fields never hide anything.
		...(card && !builder.isFlat && !builder.isSystem(card)
			? [{ value: 'conditions', label: 'Conditions' }]
			: []),
	]);
	const panel = $derived(
		panels.some(({ value }) => value === builder.panel) ? builder.panel : 'settings',
	);

	/** A rule can look at every field that stores something. */
	const sourcesFor = (key: string | undefined) =>
		layout.cards.filter((one) => one.key !== key && hasValue(one.field)).map(({ field }) => field);
	const setSection = (handle: string, patch: Partial<RawSection>) => {
		builder.layout = patchSection(builder.layout, handle, patch);
		builder.forget(...Object.keys(patch).map((name) => `section:${handle}.${name}`));
	};
	const titleClass = 'text-base font-semibold';
</script>

{#snippet loop(handles: string[])}
	{#if builder.loop && handles.some((handle) => builder.loop!.handles.includes(handle))}
		{const next = $derived(
			layout.cards.find(
				(one) =>
					one.field.handle === builder.loop!.handles[1] && !handles.includes(one.field.handle),
			),
		)}
		<Alert>
			<p>{builder.loop.message}</p>
			{#if next}
				<Button
					variant="outline"
					size="sm"
					class="mt-2"
					onclick={() => builder.reveal(next, 'conditions')}
				>
					Review {labelOf(next.field)}
				</Button>
			{/if}
		</Alert>
	{/if}
{/snippet}

<InspectorShell aria-label="Inspector">
	{#if card}
		{const Icon = $derived(builder.isSystem(card) ? Lock : iconOf(card.field.type))}
		<div class="mb-4 flex items-center gap-3">
			<Icon class="size-4 shrink-0" aria-hidden="true" />
			<div class="min-w-0 flex-1">
				<h2 class={[titleClass, 'truncate']}>{labelOf(card.field) || 'No label'}</h2>
				<p class="truncate font-mono text-xs text-muted-foreground">{card.field.handle}</p>
			</div>
			{#if mayEdit}
				<ActionsMenu label="Field actions" size="icon-sm">
					<MenuItem onSelect={() => onmove(keys)}>Move to…</MenuItem>
					<MenuItem onSelect={() => builder.duplicate(keys)}>Duplicate</MenuItem>
					{#if maySee && card.field.fieldset === undefined}
						<MenuItem disabled={sharing !== undefined} onSelect={onshare}>
							Create fieldset…
						</MenuItem>
					{/if}
					<MenuItem danger disabled={removal !== undefined} onSelect={() => onremove(keys)}>
						Delete
					</MenuItem>
					{#each new Set( [removal, maySee && card.field.fieldset === undefined && sharing] ) as reason (reason)}
						{#if reason}
							<p class="max-w-64 px-1.5 py-1 text-xs text-muted-foreground">{reason}</p>
						{/if}
					{/each}
				</ActionsMenu>
			{/if}
		</div>
		{const unknown = $derived(view.unknown.find(({ handle }) => handle === card.saved))}
		{#if unknown}
			<div class="mb-4">
				<Alert variant="info">
					The file also has {unknown.settings.join(', ')}. This version does not use
					{unknown.settings.length === 1 ? 'it' : 'them'} and keeps
					{unknown.settings.length === 1 ? 'it' : 'them'} as is.
				</Alert>
			</div>
		{/if}
		{#key card.key}
			<Tabs
				label="Settings of {labelOf(card.field)}"
				value={panel}
				tabs={panels}
				onchange={(value) => (builder.panel = value as Panel)}
			>
				{#if panel === 'settings'}
					{#if !infoOf(card.field.type)}
						<div class="mb-4">
							<Alert variant="info">
								This version does not know the type “{card.field.type}”. Its settings and values
								stay as they are.
							</Alert>
						</div>
					{/if}
					<FieldSettings {builder} {card} {oninsert} {onrename} {onretype} />
				{:else if panel === 'validation'}
					<FieldRules {builder} {card} />
				{:else}
					{const error = $derived(builder.errorOf(card.field.handle, 'conditions'))}
					<div class="flex flex-col gap-4">
						{@render loop([card.field.handle])}
						{#if error && !builder.loop}<Alert>{error}</Alert>{/if}
						<ConditionsEditor
							conditions={card.field.conditions ?? []}
							fields={sourcesFor(card.key)}
							thing="field"
							readonly={!mayEdit}
							onchange={(conditions) => builder.patch(card.key, { conditions })}
						/>
					</div>
				{/if}
			</Tabs>
		{/key}
	{:else if cards.length > 1}
		<h2 class={titleClass}>{cards.length} fields selected</h2>
		<ul class="mt-3 mb-4 flex flex-col gap-1 text-muted-foreground">
			{#each cards as one (one.key)}<li class="truncate">{labelOf(one.field)}</li>{/each}
		</ul>
		{#if mayEdit}
			<WidthSetting
				value=""
				placeholder="Keep as it is"
				onchange={(width) => cards.forEach(({ key }) => builder.patch(key, { width }))}
			/>
			<div class="mt-4 flex flex-wrap gap-2">
				<Button variant="outline" onclick={() => onmove(keys)}>Move to…</Button>
				<Button variant="outline" onclick={() => builder.duplicate(keys)}>Duplicate</Button>
				{#if maySee}
					<Button variant="outline" disabled={sharing !== undefined} onclick={onshare}>
						Create fieldset
					</Button>
				{/if}
				<Button variant="outline" disabled={removal !== undefined} onclick={() => onremove(keys)}>
					Delete
				</Button>
			</div>
			{#each new Set([removal, maySee && sharing]) as reason (reason)}
				{#if reason}<p class="mt-3 text-muted-foreground">{reason}</p>{/if}
			{/each}
		{/if}
	{:else if section}
		{const error = $derived(builder.sectionError(section.handle))}
		<h2 class={[titleClass, 'mb-4']}>Section</h2>
		<div class="flex flex-col gap-4">
			<Field id="section-label" label="Name">
				{#snippet children(control)}
					<Input
						{...control}
						bind:value={
							() => section.label, (label: string) => setSection(section.handle, { label })
						}
						readonly={!mayEdit}
						autocomplete="off"
					/>
				{/snippet}
			</Field>
			<Field id="section-instructions" label="Description">
				{#snippet children(control)}
					<Textarea
						{...control}
						class="min-h-8"
						bind:value={
							() => section.instructions ?? '',
							(next: string) => setSection(section.handle, { instructions: next || undefined })
						}
						readonly={!mayEdit}
					/>
				{/snippet}
			</Field>
			{#if mayEdit}
				<Button
					variant="outline"
					class="self-start"
					disabled={layout.tabs.length < 2 ||
						sectionProblem(layout, section.handle, 'move') !== undefined}
					onclick={() => onsend(section.handle)}
				>
					Move to…
				</Button>
			{/if}
			<h3 class="border-t pt-4 font-medium">Conditions</h3>
			{@render loop(cardsIn(layout, section.handle).map(({ field }) => field.handle))}
			{#if error && !builder.loop}<Alert>{error}</Alert>{/if}
			<ConditionsEditor
				conditions={section.conditions ?? []}
				fields={sourcesFor(undefined)}
				thing="section"
				readonly={!mayEdit}
				onchange={(conditions) => setSection(section.handle, { conditions })}
			/>
		</div>
	{:else if tab}
		{const stuck = $derived(tabProblem(layout, tab.handle))}
		<h2 class={[titleClass, 'mb-4']}>Tab</h2>
		<div class="flex flex-col gap-4">
			<Field id="tab-label" label="Name">
				{#snippet children(control)}
					<Input
						{...control}
						bind:value={
							() => tab.label,
							(label: string) => (builder.layout = renameTab(builder.layout, tab.handle, label))
						}
						readonly={!mayEdit}
						autocomplete="off"
					/>
				{/snippet}
			</Field>
			{#if mayEdit}
				<div class="flex flex-wrap gap-2">
					<Button
						variant="outline"
						disabled={!canMoveTab(layout, tab.handle, -1)}
						onclick={() => (builder.layout = moveTab(layout, tab.handle, -1))}
					>
						Move left
					</Button>
					<Button
						variant="outline"
						disabled={!canMoveTab(layout, tab.handle, 1)}
						onclick={() => (builder.layout = moveTab(layout, tab.handle, 1))}
					>
						Move right
					</Button>
					{#if !isSystemTab(tab.handle)}
						<Button
							variant="outline"
							disabled={stuck !== undefined}
							onclick={() => {
								builder.layout = removeTab(layout, tab.handle);
								builder.openTab(builder.layout.tabs[0]?.handle ?? FLAT);
							}}
						>
							Remove tab
						</Button>
					{/if}
				</div>
			{/if}
			{#if stuck}<p class="text-muted-foreground">{stuck}</p>{/if}
		</div>
	{:else if builder.parent}
		{const parent = $derived(builder.parent)}
		<h2 class={titleClass}>{labelOf(parent)}</h2>
		<Caption class="mt-1 mb-4">
			{parent.type === 'repeater' ? 'Row settings' : 'Group settings'}
		</Caption>
		<p class="mb-4 text-muted-foreground">
			{#if parent.type === 'repeater'}
				Each row has the same fields.
				{#if parent.max}Editors can add up to {count(Number(parent.max), 'row')}.{/if}
			{:else}
				These fields are saved together under {parent.handle}.
			{/if}
		</p>
		<InspectorRow
			label="Edit {parent.type} settings"
			value={parent.type === 'repeater' ? rowsOf(parent) : undefined}
			onclick={() => builder.leave()}
		/>
	{:else}
		<h2 class={titleClass}>{layout.title || builder.thing}</h2>
		<Caption class="mt-1 mb-4">{place}</Caption>
		<div class="flex flex-col gap-4">
			<Field
				id="blueprint-title"
				label="Title"
				error={layout.title.trim() ? undefined : 'Title is required'}
			>
				{#snippet children(control)}
					<Input
						{...control}
						bind:value={() => layout.title, builder.setTitle}
						readonly={!mayEdit}
						autocomplete="off"
					/>
				{/snippet}
			</Field>
			<dl class="flex flex-col gap-2 *:flex *:justify-between *:gap-4">
				<div>
					<dt>Used by</dt>
					<dd class="text-muted-foreground">{uses}</dd>
				</div>
				<div>
					<dt>Fields</dt>
					<dd class="text-muted-foreground">{count(layout.cards.length, 'field')}</dd>
				</div>
				{#if layout.maxDepth !== undefined}
					<div>
						<dt>Levels</dt>
						<dd class="text-muted-foreground">{layout.maxDepth}</dd>
					</div>
				{/if}
			</dl>
			{#if builder.isFieldset}
				<section class="border-t pt-4" aria-labelledby="shared-title">
					<Caption as="h3" id="shared-title" class="mb-2">Shared definition</Caption>
					{#if view.uses > 0}
						<p class="mb-3 text-muted-foreground">
							Changes apply to {view.uses > 1 ? 'all ' : ''}{count(view.uses, 'blueprint')}. Review
							each use before saving.
						</p>
					{/if}
					<InspectorRow label="View usage" value={uses} onclick={onusage} />
				</section>
			{/if}
			<p class="font-mono text-xs wrap-anywhere text-muted-foreground">{view.path}</p>
			<div class="flex gap-2">
				<Button variant="outline" onclick={onpreview}>Preview</Button>
				<Button variant="outline" onclick={onyaml}>View YAML</Button>
			</div>
		</div>
	{/if}
</InspectorShell>
