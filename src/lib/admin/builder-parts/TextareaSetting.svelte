<script lang="ts">
	import Field from '../ui/Field.svelte';
	import Textarea from '../ui/Textarea.svelte';

	/** A setting written as several lines. An empty one is not written to the file. */
	interface Props {
		name: string;
		label: string;
		error: string | undefined;
		value: string;
		readonly: boolean;
		onchange: (value: string | undefined) => void;
	}
	let { name, label, error, value, readonly, onchange }: Props = $props();
</script>

<Field id="setting-{name}" {label} {error}>
	{#snippet children(control)}
		<Textarea
			{...control}
			class="min-h-8"
			bind:value={() => value, (next: string) => onchange(next || undefined)}
			{readonly}
		/>
	{/snippet}
</Field>
