<script lang="ts">
	import FieldOptions from './FieldOptions.svelte';
	import FlagSetting from './FlagSetting.svelte';
	import { settingsOf, type SettingsProps } from './settings.ts';

	let props: SettingsProps = $props();
	const { set, errorOf } = settingsOf(() => props);
	const readonly = $derived(!props.builder.mayEdit);
</script>

<FieldOptions {...props} />
<FlagSetting
	name="multiple"
	label="Multiple"
	checked={props.card.field.multiple === true}
	error={errorOf('multiple')}
	{readonly}
	onchange={(on) => set('multiple', on || undefined)}
/>
