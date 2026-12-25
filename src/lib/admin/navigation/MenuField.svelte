<script lang="ts">
	import type { RelatedChoices } from '../../server/content/related-types.ts';
	import Button from '../ui/Button.svelte';
	import Select from '../ui/Select.svelte';

	/** The menu that a component of the site shows. */
	interface Props {
		value: unknown;
		control: { id: string; 'aria-describedby': string | undefined };
		readonly: boolean;
		/** Published ones. */
		menus: RelatedChoices['menuChoices'];
		/** Edits it next to the page. */
		onmenu: ((handle: string) => void) | undefined;
	}
	let { value = $bindable(), control, readonly, menus, onmenu }: Props = $props();
	const chosen = $derived(typeof value === 'string' ? value : '');
	const known = $derived(menus.find(({ handle }) => handle === chosen));
	const options = $derived([
		...menus.map(({ handle, title }) => ({ value: handle, label: title })),
		// It may be gone or closed to this person.
		...(chosen && !known ? [{ value: chosen, label: chosen }] : []),
	]);
</script>

<div class="flex flex-col items-start gap-2">
	<Select
		{...control}
		bind:value={() => chosen, (next) => (value = next || undefined)}
		disabled={readonly}
		emptyLabel="No menu"
		{options}
	/>
	{#if known && onmenu}
		<Button variant="outline" size="sm" onclick={() => onmenu(known.handle)}>
			Edit {known.title} menu
		</Button>
	{/if}
</div>
