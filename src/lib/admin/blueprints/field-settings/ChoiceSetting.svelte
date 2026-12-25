<script lang="ts">
	import Field from '../../ui/Field.svelte';
	import Select from '../../ui/Select.svelte';
	import type { Option } from './settings.ts';

	/** One thing of the site, such as a container or a taxonomy. */
	interface Props {
		name: string;
		label: string;
		value: string;
		options: Option[];
		error: string | undefined;
		readonly: boolean;
		onchange: (value: string) => void;
	}
	let { name, label, value, options, error, readonly, onchange }: Props = $props();
</script>

<Field
	id="setting-{name}"
	{label}
	{error}
	hint={options.length === 0 ? 'There is nothing to choose yet.' : undefined}
>
	{#snippet children(control)}
		<Select {...control} bind:value={() => value, onchange} {options} disabled={readonly} />
	{/snippet}
</Field>
