<script lang="ts">
	import { Select } from 'bits-ui';
	import SelectParts from './SelectParts.svelte';

	interface Props {
		value: string[];
		options: readonly { value: string; label: string }[];
		placeholder?: string;
		id?: string;
		disabled?: boolean;
		class?: string;
		'aria-describedby'?: string;
		'aria-invalid'?: true;
	}

	let {
		value = $bindable(),
		options,
		placeholder = 'Select…',
		disabled,
		class: className,
		...trigger
	}: Props = $props();

	const label = $derived(
		options
			.filter((option) => value.includes(option.value))
			.map((option) => option.label)
			.join(', '),
	);
</script>

<Select.Root type="multiple" bind:value {disabled} items={[...options]}>
	<SelectParts {...trigger} {label} {placeholder} items={options} class={className} />
</Select.Root>
