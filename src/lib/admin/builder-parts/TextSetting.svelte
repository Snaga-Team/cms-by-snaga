<script lang="ts">
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';

	/** A setting written as text. An empty one is not written to the file. */
	interface Props {
		name: string;
		label: string;
		hint?: string | undefined;
		error: string | undefined;
		value: string;
		readonly: boolean;
		onchange: (value: string | undefined) => void;
	}
	let { name, label, hint, error, value, readonly, onchange }: Props = $props();
</script>

<Field id="setting-{name}" {label} {hint} {error}>
	{#snippet children(control)}
		<Input
			{...control}
			bind:value={() => value, (next: string) => onchange(next || undefined)}
			{readonly}
			autocomplete="off"
		/>
	{/snippet}
</Field>
