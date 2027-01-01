<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import type { ComponentProps } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { bindingsOf } from '../../bindings.ts';
	import { labelFrom } from '../../blueprint-draft.ts';
	import {
		BODY,
		compositionProblem,
		elementsIn,
		labelOfComponent,
		labelOfNode,
		leftoversOf,
		type CompositionNode,
		missingText,
		own,
		SHARED,
	} from '../../composition.ts';
	import { statesOf } from '../../conditions.ts';
	import { isEmpty } from '../../is-empty.ts';
	import ElementIcon from './ElementIcon.svelte';
	import { lookOf, plainNameOf, summaryOf, type EditorField } from './elements.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import DraftInputs from '../content/DraftInputs.svelte';
	import PeopleAt from './PeopleAt.svelte';
	import SharedSection from '../templates/SharedSection.svelte';
	import { initially } from '../initially.ts';

	/**
	 * What the elements of a page say, a group for each in the order of the page. Those that only
	 * arrange others have nothing to say. What the site cannot show says why and stays.
	 */
	interface Props extends Omit<ComponentProps<typeof DraftInputs>, 'fields' | 'states'> {
		field: EditorField;
		control: { id: string; 'aria-describedby': string | undefined };
	}
	let { form, field, control, readonly = false, ...rest }: Props = $props();

	const value = $derived(form.shown[field.handle]);
	const problem = $derived(isEmpty(value) ? undefined : compositionProblem(value));
	/** Its elements belong to the origin. */
	const isInherited = $derived(form.isLocked(field));
	const groups = $derived.by(() => {
		const found = elementsIn(
			problem ? [] : ((value as CompositionNode[] | undefined) ?? []),
		).flatMap(({ node }) => {
			const info = own(field.components, node.component);
			const lost = info && leftoversOf(info, node);
			const extras = lost ? [...Object.keys(lost.props), ...lost.slots.map(([slot]) => slot)] : [];
			const path = `${field.handle}.${node.id}`;
			const errors = form.errors.filter(({ handle }) => `${handle}.`.startsWith(`${path}.`));
			const isTechnical = info && info.fields.length === 0 && node.component !== BODY;
			if (isTechnical && extras.length === 0 && errors.length === 0) return [];
			const bound = bindingsOf(node);
			const states = statesOf({ fields: info?.fields ?? [] }, node.props ?? {});
			const shown = (info?.fields ?? []).filter(({ handle }) => !states.get(handle)?.hidden);
			return {
				path,
				node,
				info,
				extras,
				lost: lost && { ...lost.props, ...Object.fromEntries(lost.slots) },
				errors,
				label: labelOfNode(field.components, node),
				look: lookOf(field.components, node.component),
				type: labelOfComponent(field.components, node.component),
				summary: summaryOf(field, node, form.names),
				linked: shown.flatMap(({ handle, label }) => {
					const source = own(bound, handle);
					return source ? { label, source } : [];
				}),
				// The same fields, named by their place on the page.
				fields: (node.component === SHARED ? [] : shown)
					.filter(({ handle }) => !own(bound, handle))
					.map((one) => ({ ...one, handle: `${path}.${one.handle}` })),
				states: new Map([...states].map(([handle, state]) => [`${path}.${handle}`, state])),
			};
		});
		// `Heading`, `Heading 2`: people can tell them apart.
		return found.map((group, index) => {
			const before = found.slice(0, index).filter(({ label }) => label === group.label).length;
			return before > 0 ? { ...group, label: `${group.label} ${before + 1}` } : group;
		});
	});
	/** The first one is open until the person decides. */
	initially(() => {
		if (form.opened.size === 0 && groups[0]) form.opened.add(groups[0].path);
	});
	const toggle = (path: string) => {
		if (!form.opened.delete(path)) form.opened.add(path);
	};
	/** Ids of the elements whose data is on the screen. */
	const inspected = new SvelteSet<string>();
</script>

{#snippet data(id: string, value: unknown)}
	<Button
		variant="outline"
		size="sm"
		class="self-start"
		aria-expanded={inspected.has(id)}
		aria-controls="{control.id}-{id}-data"
		onclick={() => {
			if (!inspected.delete(id)) inspected.add(id);
		}}
	>
		{inspected.has(id) ? 'Hide data' : 'View data'}
	</Button>
	<!-- A scrolled box has to work from the keyboard. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<pre
		id="{control.id}-{id}-data"
		hidden={!inspected.has(id)}
		tabindex="0"
		class="max-h-60 overflow-auto border bg-muted p-3 font-mono text-xs">{JSON.stringify(
			value,
			null,
			2,
		)}</pre>
{/snippet}

<div {...control} role="group" aria-label={field.label} tabindex="-1" class="flex flex-col gap-3">
	{#if problem}
		<Alert>{field.label} {problem}. The file is kept as it is.</Alert>
		{@render data('all', value)}
	{:else if groups.length === 0}
		<p class="border p-3 text-muted-foreground">
			{isEmpty(value) ? 'No elements yet.' : 'The elements of this page have no content.'}
		</p>
	{:else}
		<Caption tracked>
			Page content / {count(groups.length, 'component')}
		</Caption>
		{#each groups as { path, node, info, label, look, type, summary, linked, fields, states, errors, extras, lost } (path)}
			{const isOpen = $derived(form.opened.has(path))}
			<section
				id="field-{path}"
				tabindex="-1"
				aria-label={label}
				class="flex flex-col gap-4 border p-4"
			>
				{#if info}
					<div class="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
						<button
							type="button"
							aria-expanded={isOpen}
							class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
							onclick={() => toggle(path)}
						>
							{#if isOpen}
								<ChevronDown class="size-4 shrink-0" aria-hidden="true" />
							{:else}
								<ChevronRight class="size-4 shrink-0" aria-hidden="true" />
							{/if}
							<!-- An element with a name of its own shows its type here. -->
							<span class="shrink-0 text-muted-foreground" title={type} aria-hidden="true">
								<ElementIcon {look} class="size-4" />
							</span>
							<span class="truncate font-semibold" title={label}>{label}</span>
							{#if !isOpen}
								<span class="flex-1 basis-0 truncate text-muted-foreground">{summary}</span>
							{/if}
						</button>
						<PeopleAt {path} isDeep />
						{#each linked as { label, source } (label)}
							{const text = $derived(`${label} uses ${plainNameOf(source)}`)}
							{#if 'entry' in source && form.sourceField(source.entry)}
								<button
									type="button"
									class="cursor-pointer text-brand-secondary underline-offset-4 hover:underline"
									onclick={() => void form.focusField(source.entry)}
								>
									{text}
								</button>
							{:else}
								<span class="text-brand-secondary">{text}</span>
							{/if}
						{/each}
					</div>
				{:else}
					<Alert>{missingText(label)}</Alert>
					{@render data(node.id, node)}
				{/if}
				{#each errors as error, index (index)}
					<!-- An open element shows a mistake at its property. -->
					{#if info && !(isOpen && error.handle !== path)}
						<p class="text-danger-text">{error.message}</p>
					{/if}
				{/each}
				{#if extras.length > 0}
					<Alert variant="warning">
						{label} no longer has {extras.map(labelFrom).join(', ')}. The data is retained, but the
						site does not show it.
					</Alert>
					{@render data(node.id, lost)}
				{/if}
				{#if isOpen && fields.length > 0}
					<DraftInputs {form} {fields} {states} readonly={readonly || isInherited} {...rest} />
				{:else if isOpen && node.component === SHARED && info}
					<SharedSection
						{form}
						{path}
						{node}
						{label}
						thing="page"
						mayChange={false}
						hint="The variant is chosen in Visual."
					/>
				{:else if isOpen && node.component === BODY}
					<p class="text-muted-foreground">Each entry puts its own elements here.</p>
				{/if}
			</section>
		{/each}
	{/if}
</div>
