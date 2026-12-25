<script lang="ts">
	import NumberSetting from '../../builder-parts/NumberSetting.svelte';
	import { settingsOf, type SettingsProps } from './settings.ts';

	let props: SettingsProps = $props();
	const { set, number, errorOf } = settingsOf(() => props);
	const readonly = $derived(!props.builder.mayEdit);
</script>

<NumberSetting
	name="step"
	label="Time step, minutes"
	error={errorOf('step')}
	value={number('step')}
	{readonly}
	onchange={(next) => set('step', next)}
/>
