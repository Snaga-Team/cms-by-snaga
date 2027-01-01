<script lang="ts">
	import { Select } from 'bits-ui';
	import SelectParts from './SelectParts.svelte';

	interface Props {
		value: string;
		options: readonly { value: string; label: string }[];
		placeholder?: string;
		/** Label of the item that clears the choice. Without it a choice cannot be cleared. */
		emptyLabel?: string;
		onchange?: (value: string) => void;
		id?: string;
		disabled?: boolean;
		class?: string;
		'aria-label'?: string;
		'aria-describedby'?: string;
		'aria-invalid'?: true;
	}

	let {
		value = $bindable(),
		options,
		placeholder = 'Select…',
		emptyLabel,
		onchange,
		disabled,
		class: className,
		...trigger
	}: Props = $props();

	const items = $derived(
		emptyLabel === undefined ? options : [{ value: '', label: emptyLabel }, ...options],
	);
	// A stored option that was removed from the blueprint is still shown as it is.
	const label = $derived(
		value && (options.find((option) => option.value === value)?.label ?? value),
	);
</script>

<Select.Root
	type="single"
	bind:value={() => value, (next) => ((value = next), onchange?.(next))}
	{disabled}
	items={[...items]}
>
	<SelectParts {...trigger} {label} {placeholder} {items} class={className} />
</Select.Root>
