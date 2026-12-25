<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { ADVANCED } from '../../indexing.ts';
	import { MAIN, SEARCH, SOCIAL, type Tab } from '../../field-types.ts';
	import type { PageSeo } from '../../server/content/content-types.ts';
	import Caption from '../ui/Caption.svelte';
	import DraftInputs from './DraftInputs.svelte';
	import SearchAppearance from '../seo/SearchAppearance.svelte';

	/** Sections of one tab with their fields. What the conditions hide is not here. */
	type Props = Omit<ComponentProps<typeof DraftInputs>, 'fields'> & {
		tab: Tab;
		/** What the site says without the texts of the entry. */
		seo?: PageSeo | undefined;
	};
	let { form, tab, seo, ...rest }: Props = $props();
	const id = $props.id();

	const sections = $derived(
		tab.sections
			.map((section) => ({ ...section, fields: form.fieldsIn(section.handle) }))
			.filter(({ fields }) => fields.length > 0),
	);
	/** The only section that the blueprint did not name needs no heading. */
	const isPlain = $derived(tab.sections.length === 1 && tab.sections[0]!.handle === MAIN);
</script>

<div class="flex flex-col gap-10">
	{#each sections as section (section.handle)}
		{#if section.handle === SEARCH}
			<SearchAppearance
				{form}
				fields={section.fields}
				social={form.fieldsIn(SOCIAL)}
				hasAdvanced={form.fieldsIn(ADVANCED).length > 0}
				{seo}
				{...rest}
			/>
		{:else if section.handle !== SOCIAL && section.handle !== ADVANCED}
			<section aria-labelledby={isPlain ? undefined : `${id}-${section.handle}`}>
				{#if !isPlain}
					<Caption as="h2" tracked id="{id}-{section.handle}">
						{section.label}
					</Caption>
					{#if section.instructions}
						<p class="mt-1 text-muted-foreground">{section.instructions}</p>
					{/if}
				{/if}
				<div class={!isPlain ? 'mt-4' : undefined}>
					<DraftInputs {form} fields={section.fields} {...rest} />
				</div>
			</section>
		{/if}
	{/each}
</div>
