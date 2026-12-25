<script lang="ts">
	import { WIDTHS, type Width } from '../../field-types.ts';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';

	/** Of the columns of the form. */
	interface Props {
		value: string;
		error?: string | undefined;
		placeholder?: string | undefined;
		disabled?: boolean | undefined;
		onchange: (width: Width) => void;
	}
	let { value, error, placeholder, disabled, onchange }: Props = $props();
</script>

<Field id="setting-width" label="Width" {error}>
	{#snippet children(control)}
		<Select
			{...control}
			{value}
			{placeholder}
			onchange={(next) => onchange(Number(next) as Width)}
			options={WIDTHS.map((width) => ({ value: String(width), label: `${width}%` }))}
			{disabled}
		/>
	{/snippet}
</Field>
