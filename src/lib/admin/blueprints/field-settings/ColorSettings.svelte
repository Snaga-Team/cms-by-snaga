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
	name="custom"
	label="Allow custom color"
	checked={props.card.field.custom !== false}
	error={errorOf('custom')}
	{readonly}
	onchange={(on) => set('custom', on ? undefined : false)}
/>
