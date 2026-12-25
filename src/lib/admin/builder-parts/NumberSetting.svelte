<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';

	/** A setting written as a number. An empty one is not written to the file. */
	interface Props {
		name: string;
		label: string;
		hint?: string | undefined;
		error: string | undefined;
		value: number | string;
		readonly: boolean;
		autocomplete?: ComponentProps<typeof Input>['autocomplete'];
		onchange: (value: number | undefined) => void;
	}
	let { name, label, hint, error, value, readonly, autocomplete, onchange }: Props = $props();
</script>

<Field id="setting-{name}" {label} {hint} {error}>
	{#snippet children(control)}
		<Input
			{...control}
			type="number"
			step="any"
			bind:value={
				() => value, (next: unknown) => onchange(typeof next === 'number' ? next : undefined)
			}
			{readonly}
			{autocomplete}
		/>
	{/snippet}
</Field>
