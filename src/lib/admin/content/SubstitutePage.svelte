<script lang="ts">
	import Field from '../ui/Field.svelte';
	import PagePicker from '../ui/PagePicker.svelte';

	/** The page that visitors get instead of one that leaves the site. */
	interface Props {
		id: string;
		/** Address of the page. Empty: none. */
		value: string;
		error?: string | undefined;
	}
	let { id, value = $bindable(), error }: Props = $props();
</script>

<Field
	{id}
	label="Redirect visitors to"
	hint={value
		? '301 from every address that goes away.'
		: 'Optional. Without it the old address answers “Not found”.'}
	{error}
>
	{#snippet children(control)}
		<PagePicker {...control} bind:value placeholder="No redirect" />
	{/snippet}
</Field>
