<script lang="ts" module>
	/** Stays when another element or entry is chosen. */
	let tab = $state('content');
</script>

<script lang="ts">
	import Eye from '@lucide/svelte/icons/eye';
	import Link2 from '@lucide/svelte/icons/link-horizontal';
	import Plus from '@lucide/svelte/icons/plus';
	import Settings2 from '@lucide/svelte/icons/settings-2';
	import type { ComponentProps } from 'svelte';
	import {
		BODY,
		CHILDREN,
		COLLECTION_LIST,
		EMPTY_SLOT,
		leftoversOf,
		missingText,
		nodeAt,
		own,
		PAGE_BODY,
		partsOf,
		SHARED,
	} from '../../composition.ts';
	import { labelFrom } from '../../blueprint-draft.ts';
	import { isEmpty } from '../../is-empty.ts';
	import { statesOf } from '../../conditions.ts';
	import { localeName } from '../content/draft-form.svelte.ts';
	import { count } from '../format.ts';
	import { elementOf } from './elements.ts';
	import type { Snippet } from 'svelte';
	import { bindingsOf, isOwnRule, mayBind, suppliedTo, type Source } from '../../bindings.ts';
	import type { Field } from '../../server/blueprints/blueprint-schema.ts';
	import type { Sources } from '../templates/sources.svelte.ts';
	import type { PageForm } from '../templates/template-form.svelte.ts';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Caption from '../ui/Caption.svelte';
	import BindDialog from '../templates/BindDialog.svelte';
	import BoundProp from '../templates/BoundProp.svelte';
	import type { Structure } from './structure.svelte.ts';
	import type { CanvasView } from './canvas-view.svelte.ts';
	import type { SharedStyles } from '../styles/shared-styles.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Tabs from '../ui/Tabs.svelte';
	import DesignPanel from '../styles/DesignPanel.svelte';
	import ElementIcon from './ElementIcon.svelte';
	import { lookOf, type ChosenElement } from './elements.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import DraftAlerts from '../content/DraftAlerts.svelte';
	import DraftInputs from '../content/DraftInputs.svelte';
	import DraftPanels from '../content/DraftPanels.svelte';
	import InspectorRow from '../InspectorRow.svelte';
	import PeopleAt from './PeopleAt.svelte';
	import SharedSection from '../templates/SharedSection.svelte';

	/** What the chosen element says, or the settings when nothing is chosen. */
	interface Props extends Pick<
		ComponentProps<typeof DraftInputs>,
		'seesLibrary' | 'originLocale' | 'mayCreateTerms'
	> {
		view: CanvasView;
		form: PageForm;
		structure: Structure;
		shared: SharedStyles;
		sources: Sources;
		/** What the person has to know first. */
		alerts?: Snippet;
		/** When nothing is chosen. */
		title: string;
		settings: Snippet;
		thing: string;
		selected: string | undefined;
		/** Without it the person changes only the content. */
		mayDesign: boolean;
		onselect: (path: string | undefined) => void;
	}
	let {
		view,
		form,
		structure,
		shared,
		sources,
		alerts,
		title,
		settings,
		thing,
		selected,
		mayDesign,
		onselect,
		...rest
	}: Props = $props();

	const chosen = $derived(elementOf(form, selected));
	const look = $derived(
		chosen ? lookOf(chosen.field.components, chosen.node.component) : { icon: Settings2 },
	);
	const states = $derived(
		statesOf({ fields: chosen?.info?.fields ?? [] }, chosen?.node.props ?? {}),
	);
	/** The same fields, named by their place on the page. */
	const fields = $derived(
		(chosen?.info?.fields ?? [])
			.filter(({ handle }) => !states.get(handle)?.hidden)
			.map((field) => ({ ...field, handle: `${chosen!.path}.${field.handle}` })),
	);
	const placed = $derived(
		new Map([...states].map(([handle, state]) => [`${chosen?.path}.${handle}`, state])),
	);
	const slots = $derived(
		Object.entries(chosen?.info?.slots ?? {}).map(([handle, { label, max = Infinity }]) => ({
			handle,
			// One without a name of its own is called by its handle, which says nothing to people.
			label: handle === CHILDREN && label === labelFrom(CHILDREN) ? 'Content' : label,
			inside: own(chosen!.node.slots ?? {}, handle) ?? [],
			max,
		})),
	);
	const leftovers = $derived.by(() => {
		if (!chosen?.info) return [];
		const { props, slots } = leftoversOf(chosen.info, chosen.node);
		return [...Object.keys(props), ...slots.map(([slot]) => slot)].map(labelFrom);
	});
	/** A translation with the layout of the origin has only its own texts to move. */
	const mayMap = $derived.by(() => {
		if (!chosen?.info || !structure.mayStyle(chosen.field)) return false;
		const own = nodeAt(structure.ownNodes(chosen.field), chosen.node.id);
		return own !== undefined && Object.keys(leftoversOf(chosen.info, own).props).length > 0;
	});
	/** Handle of the property: `text` of `editor.hero.text`. */
	const propOf = ({ handle }: Field) => partsOf(handle).prop!;
	const bound = $derived(chosen ? bindingsOf(chosen.node) : {});
	const place = $derived(chosen?.card);
	const mayChange = $derived(mayDesign && structure.mayArrange(chosen?.field));
	/** The property in a dialog. */
	let binding = $state.raw<Field>();
	let unbinding = $state.raw<Field>();
	function bind(field: Field, source: Source | undefined) {
		if (!chosen) return;
		structure.bind(chosen.path, propOf(field), source);
		void form.focusField(field.handle);
	}
	const unbindText = $derived.by(() => {
		const source = unbinding && own(bound, propOf(unbinding));
		if (!source) return '';
		return isEmpty(sources.valueOf(source))
			? 'The fallback becomes its own value. The source will stay unchanged.'
			: `Use the current value of ${sources.nameOf(source, place)} as its own. The source will stay unchanged.`;
	});
	function unbind() {
		const source = unbinding && own(bound, propOf(unbinding));
		if (!chosen || !unbinding || !source) return;
		const value = suppliedTo(unbinding, sources.valueOf(source));
		structure.bind(chosen.path, propOf(unbinding), undefined, isEmpty(value) ? undefined : value);
		void form.focusField(unbinding.handle);
	}
	const tabs = [
		{ value: 'design', label: 'Design' },
		{ value: 'content', label: 'Content' },
	];
	const isDesign = $derived(mayDesign && tab === 'design');
	$effect.pre(() => {
		// A property of the element was asked for, and it is there.
		if (partsOf(selected ?? '').prop !== undefined) tab = 'content';
	});
	const errors = $derived(form.errors.filter(({ handle }) => handle === chosen?.path));
</script>

<div class="flex h-full flex-col bg-card text-card-foreground">
	<div class="flex min-h-13 shrink-0 items-center gap-2 border-b px-4">
		<ElementIcon {look} class="size-4 shrink-0 text-brand-secondary" />
		<!-- An element with a mistake is found by this id, as a field in a form. -->
		<h2
			id={chosen && `field-${chosen.path}`}
			tabindex="-1"
			class="min-w-0 truncate text-base font-bold outline-none"
		>
			{chosen?.label ?? title}
		</h2>
		{#if chosen}<PeopleAt path={chosen.path} isDeep class="ml-auto" />{/if}
		{#if !mayDesign}<Badge class="ml-auto bg-secondary!">Content only</Badge>{/if}
	</div>
	<div class="min-h-0 flex-1 overflow-y-auto p-4">
		{@render alerts?.()}
		{#if form.newer || !chosen}
			<div class="flex flex-col gap-4 has-[>*]:mb-6"><DraftPanels {form} /></div>
		{/if}
		{#if chosen}
			<DraftAlerts {form} {thing} />
			<div class="flex flex-col gap-3 has-[>*]:mb-6">
				{#if !chosen.info}
					<Alert>
						{missingText(chosen.label)}
						{#if mayChange}{@render map('Replace component')}{/if}
					</Alert>
				{:else}
					{#each errors as error, index (index)}<Alert>{error.message}</Alert>{/each}
				{/if}
				{#if leftovers.length > 0}
					<Alert variant="warning">
						{chosen.label} no longer has {leftovers.join(', ')}. The data is retained, but the site
						does not show it.
						{#if mayMap}{@render map('Map properties')}{/if}
					</Alert>
				{/if}
				{#if chosen.isInherited}
					<Alert variant="info">
						This page is shown as in {form.originName}. Edit its elements there.
					</Alert>
				{/if}
			</div>
			{#if mayDesign}
				<Tabs
					label="Inspector"
					{tabs}
					value={tab}
					onchange={(next) => {
						tab = next;
						// Otherwise the same property could not be asked for again.
						onselect(chosen.path);
					}}
				>
					{#if isDesign}
						{#key chosen.path}
							<DesignPanel
								{view}
								{structure}
								{shared}
								element={chosen}
								files={form.files}
								onfiles={form.learnFiles}
								seesLibrary={rest.seesLibrary}
								readonly={!structure.mayStyle(chosen.field)}
								languages={chosen.follows && {
									own: localeName(form.locale),
									origin: form.originName,
								}}
							/>
						{/key}
					{:else}
						{@render content(chosen)}
					{/if}
				</Tabs>
			{:else}
				{@render content(chosen)}
			{/if}
			{#if !mayDesign}
				<p class="mt-8 text-muted-foreground">
					Only exposed content is editable. Structure and style tools are hidden.
				</p>
			{/if}
		{:else}
			{@render settings()}
		{/if}
	</div>
</div>

{#snippet map(label: string)}
	<Button
		variant="outline"
		size="sm"
		class="mt-3 flex! text-foreground"
		onclick={() => (structure.mapping = chosen?.path)}
	>
		{label}
	</Button>
{/snippet}
{#snippet content(chosen: ChosenElement)}
	{#key chosen.path}
		{#if chosen.node.component === SHARED && chosen.info}
			<SharedSection
				{form}
				path={chosen.path}
				node={chosen.node}
				label={chosen.label}
				{thing}
				{mayChange}
			/>
		{:else if fields.length > 0}
			<DraftInputs
				{form}
				{fields}
				states={placed}
				readonly={chosen.isInherited}
				bindings={{ isBound: (field) => Object.hasOwn(bound, propOf(field)), card, button }}
				{...rest}
			/>
		{:else if chosen.node.component === BODY}
			<p class="text-muted-foreground">
				Each entry puts its own elements here. Everything around Body stays the same.
			</p>
		{:else if chosen.node.component === PAGE_BODY}
			<p class="text-muted-foreground">
				The page around all elements. Its background, width and font are on the Design tab.
			</p>
		{:else if chosen.info}
			<p class="text-muted-foreground">{chosen.label} has no content of its own.</p>
		{/if}
	{/key}
	{#if mayDesign && slots.length > 0}
		<section class="mt-8" aria-labelledby="slots">
			<Caption as="h3" tracked id="slots" class="mb-3">Slots</Caption>
			<div class="flex flex-col gap-2">
				{#each slots as { handle, label, inside, max } (handle)}
					{const [first] = $derived(inside)}
					{const mayAdd = $derived(inside.length < max && structure.mayArrange(chosen.field))}
					<div class="flex items-center gap-1">
						<div class="min-w-0 flex-1">
							{#if first}
								<InspectorRow
									{label}
									value={count(inside.length, 'element')}
									onclick={() => onselect(`${chosen.field.handle}.${first.id}`)}
								/>
							{:else}
								<p class="flex min-h-10 items-center justify-between border px-3">
									{label}
									<span class="text-xs text-muted-foreground">Empty</span>
								</p>
							{/if}
						</div>
						{#if handle === EMPTY_SLOT && chosen.node.component === COLLECTION_LIST && first}
							{const isShown = $derived(structure.emptied.has(chosen.path))}
							<Button
								variant="outline"
								size="icon"
								class={['size-10!', isShown && 'bg-secondary!']}
								aria-label="Show {label} on the canvas"
								aria-pressed={isShown}
								title={isShown ? 'Show the entries again' : `Show ${label} on the canvas`}
								onclick={() => structure.toggleEmpty(chosen.path)}
							>
								<Eye aria-hidden="true" />
							</Button>
						{/if}
						{#if mayAdd}
							<Button
								variant="outline"
								size="icon"
								class="size-10!"
								aria-label="Add to {label}"
								title="Add to {label}"
								onclick={() =>
									structure.addTo(chosen.field, { parent: chosen.node.id, slot: handle })}
							>
								<Plus aria-hidden="true" />
							</Button>
						{/if}
					</div>
				{/each}
			</div>
		</section>
	{/if}
{/snippet}
{#snippet card(field: Field, input: Snippet<[Field]>)}
	{const source = $derived(own(bound, propOf(field))!)}
	<BoundProp
		prop={field}
		{source}
		{sources}
		card={place}
		names={form.names}
		fallback={input}
		onsource={'entry' in source && form.sourceField(source.entry)
			? () => void form.focusField(source.entry)
			: undefined}
		onchange={mayChange ? () => (binding = field) : undefined}
		onunbind={mayChange ? () => (unbinding = field) : undefined}
	/>
{/snippet}
{#snippet button(field: Field)}
	{#if mayChange && mayBind(field) && !isOwnRule(chosen!.node.component, propOf(field))}
		<Button
			variant="ghost"
			size="icon"
			class="absolute -top-1 right-0 z-1 size-7!"
			aria-label="Bind {field.label} to data"
			title="Bind to data"
			onclick={() => (binding = field)}
		>
			<Link2 aria-hidden="true" />
		</Button>
	{/if}
{/snippet}

{#if binding}
	{const field = $derived(binding)}
	<BindDialog
		bind:open={() => true, (open) => !open && (binding = undefined)}
		prop={field}
		current={own(bound, propOf(field))}
		{sources}
		card={place}
		files={form.files}
		seesLibrary={rest.seesLibrary}
		onfiles={form.learnFiles}
		onchoose={(source) => {
			if (source) bind(field, source);
			else if (own(bound, propOf(field))) unbinding = field;
		}}
	/>
{/if}
<AlertDialog
	bind:open={() => unbinding !== undefined, (open) => !open && (unbinding = undefined)}
	title="Unbind {unbinding?.label}?"
	description={unbindText}
	confirm="Unbind"
	onconfirm={unbind}
/>
