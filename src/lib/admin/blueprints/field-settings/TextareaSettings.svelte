<script lang="ts">
	import NumberSetting from '../../builder-parts/NumberSetting.svelte';
	import { settingsOf, type SettingsProps } from './settings.ts';

	let props: SettingsProps = $props();
	const { set, number, errorOf } = settingsOf(() => props);
	const readonly = $derived(!props.builder.mayEdit);
</script>

<NumberSetting
	name="rows"
	label="Visible rows"
	error={errorOf('rows')}
	value={number('rows')}
	{readonly}
	onchange={(next) => set('rows', next)}
/>
