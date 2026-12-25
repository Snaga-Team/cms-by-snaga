<script lang="ts">
	import { page } from '$app/state';
	import { sectionsIn, type CompositionNode } from '../../composition.ts';
	import type { DraftForm } from '../content/draft-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import SectionUses from './SectionUses.svelte';

	/** A place on the page that shows a shared section. Only the variant belongs to the page. */
	interface Props {
		form: DraftForm;
		path: string;
		node: CompositionNode;
		label: string;
		/** Such as `page` or `template`. */
		thing: string;
		mayChange: boolean;
		/** Why the variant is only shown. */
		hint?: string;
	}
	let { form, path, node, label, thing, mayChange, hint }: Props = $props();
	const DEFAULT = 'default';

	const place = $derived(sectionsIn([{ ...node, slots: {} }])[0]);
	const choice = $derived(form.sectionChoices.find(({ handle }) => handle === place?.section));
	const variant = $derived(place?.variant ?? DEFAULT);
	const isOverride = $derived(variant !== DEFAULT);
	const titleOf = (handle: string) => choice?.variants.find((one) => one.handle === handle)?.title;
	const menus = $derived(
		(choice?.menus ?? []).flatMap((handle) => {
			return form.menuChoices.find((menu) => menu.handle === handle) ?? [];
		}),
	);
	/** Only a link: the server asks for the right again. */
	const seesSections = $derived(
		(page.data as { sections?: string[] }).sections?.includes('templates') === true,
	);
	const set = (next: string) => form.set(`${path}.variant`, next === DEFAULT ? undefined : next);
	let uses = $state<SectionUses>();
</script>

<div class="flex flex-col items-start gap-4">
	<Badge class={isOverride ? '' : 'text-brand-secondary'}>
		{isOverride ? 'Local override' : 'Shared section'}
	</Badge>
	{#if !choice}
		<Alert variant="warning" title="{label} is not published">
			The site shows nothing here until the shared section is published.
		</Alert>
	{:else}
		<Field id="variant-{path}" class="w-full" label="Variant" {hint}>
			{#snippet children(control)}
				<Select
					{...control}
					bind:value={() => variant, set}
					disabled={!mayChange}
					options={choice.variants.map(({ handle, title }) => ({ value: handle, label: title }))}
				/>
			{/snippet}
		</Field>
		{#if isOverride && titleOf(variant) === undefined}
			<Alert variant="warning">
				This variant is not published. The site shows {titleOf(DEFAULT)} instead.
			</Alert>
		{/if}
		<p class="text-muted-foreground">
			{isOverride
				? `Only this ${thing} uses this override. The shared definition stays linked.`
				: 'It is edited in one place and shown the same on every page.'}
		</p>
		{#if isOverride && mayChange}
			<Button variant="outline" onclick={() => set(DEFAULT)}>Reset to {titleOf(DEFAULT)}</Button>
		{/if}
		{#if form.editMenu}
			{#each menus as { handle, title } (handle)}
				<Button variant="outline" onclick={() => form.editMenu?.(handle)}>Edit {title} menu</Button>
			{/each}
		{/if}
	{/if}
	{#if place && seesSections}
		{const query = $derived(isOverride && titleOf(variant) ? `?variant=${variant}` : '')}
		<div class="flex w-full flex-col items-start gap-3 border-t pt-4">
			{#if choice}
				<p class="text-muted-foreground">Shared source: {choice.title} / {titleOf(variant)}</p>
			{/if}
			<div class="flex flex-wrap gap-2">
				<Button variant="outline" href="/admin/sections/{place.section}{query}">
					Edit shared {choice?.title ?? label}
				</Button>
				<Button
					variant="ghost"
					onclick={() => uses?.ask({ handle: place.section, title: choice?.title ?? label })}
				>
					View usage
				</Button>
			</div>
		</div>
	{/if}
</div>
<SectionUses bind:this={uses} mayDelete={false} />
