<script lang="ts">
	import CheckboxRow from '../../ui/CheckboxRow.svelte';
	import type { Option } from './settings.ts';

	/** Any number of the options. */
	interface Props {
		name: string;
		label: string;
		options: Option[];
		error: string | undefined;
		readonly: boolean;
		isOn: (value: string) => boolean;
		onchange: (value: string, on: boolean) => void;
	}
	let { name, label, options, error, readonly, isOn, onchange }: Props = $props();
</script>

<fieldset id="setting-{name}" tabindex="-1">
	<legend class="mb-2 font-medium">{label}</legend>
	<div class="grid grid-cols-2 gap-x-4 gap-y-2">
		{#each options as option (option.value)}
			<CheckboxRow
				class="min-h-6"
				checked={isOn(option.value)}
				disabled={readonly}
				onCheckedChange={(on) => onchange(option.value, on === true)}
			>
				{option.label}
			</CheckboxRow>
		{/each}
	</div>
	{#if error}<p class="mt-2 text-danger-text">{error}</p>{/if}
</fieldset>
