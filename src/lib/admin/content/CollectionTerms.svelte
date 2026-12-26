<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import type { Field } from '../../server/blueprints/blueprint-schema.ts';
	import type { CollectionChoice } from '../../server/content/related-types.ts';
	import { termIds } from '../../taxonomy.ts';
	import TermsField from '../taxonomies/TermsField.svelte';

	/** Terms that choose the entries of a list, of all taxonomies that its collection has. */
	interface Props extends Omit<
		ComponentProps<typeof TermsField>,
		'field' | 'value' | 'mayCreate' | 'placeholder'
	> {
		field: Extract<Field, { type: 'collection_terms' }>;
		value: unknown;
		/** Undefined: not chosen, or closed to the person. */
		collection: CollectionChoice | undefined;
		mayCreate?: boolean;
	}
	let { field, value = $bindable(), collection, choices, mayCreate: _, ...rest }: Props = $props();

	const taxonomies = $derived(collection?.taxonomies ?? []);
	const terms = $derived(
		taxonomies.flatMap(({ handle, title }) =>
			(choices?.[handle] ?? []).map(({ id, name }) => ({
				id,
				name: taxonomies.length > 1 ? `${title}: ${name}` : name,
			})),
		),
	);
</script>

{#if choices && terms.length === 0 && termIds(value).length === 0}
	<p id={rest.control.id} class="text-muted-foreground">
		{collection ? `Entries of ${collection.title} have no terms.` : 'Choose a collection first.'}
	</p>
{:else}
	<TermsField
		field={{
			...field,
			type: 'taxonomy',
			taxonomy: field.handle,
			display: 'select',
			create: false,
		}}
		bind:value
		choices={choices && { [field.handle]: terms }}
		mayCreate={false}
		placeholder="All entries"
		{...rest}
	/>
{/if}
