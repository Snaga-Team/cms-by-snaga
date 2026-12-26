<script lang="ts">
	import { collectionHandles } from '../../relations.ts';
	import type { RelatedChoices } from '../../server/content/related-types.ts';
	import Select from '../ui/Select.svelte';

	/** The collection whose entries a list on the page shows. */
	interface Props {
		value: unknown;
		control: { id: string; 'aria-describedby': string | undefined };
		readonly: boolean;
		/** Those that the person may see. */
		collections: RelatedChoices['collectionChoices'];
	}
	let { value = $bindable(), control, readonly, collections }: Props = $props();
	const chosen = $derived(collectionHandles(value)[0] ?? '');
	const isKnown = $derived(collections.some(({ handle }) => handle === chosen));
	const options = $derived([
		...collections.map(({ handle, title }) => ({ value: handle, label: title })),
		// Its handle would say what is closed to this person.
		...(chosen && !isKnown ? [{ value: chosen, label: 'Closed or deleted collection' }] : []),
	]);
</script>

<Select
	{...control}
	class="h-10!"
	bind:value={() => chosen, (next) => (value = next ? [{ entries_of: next }] : undefined)}
	disabled={readonly}
	emptyLabel="No collection"
	{options}
/>
