<script lang="ts">
	import { linkKinds } from '../../../relations.ts';
	import SeveralSetting from './SeveralSetting.svelte';
	import { settingsOf, words, type SettingsProps } from './settings.ts';

	let props: SettingsProps = $props();
	const { listOf, errorOf, toggleIn } = settingsOf(() => props);
	const readonly = $derived(!props.builder.mayEdit);
</script>

<SeveralSetting
	name="targets"
	label="Targets"
	options={linkKinds.map((value) => ({
		value,
		label: value === 'asset' ? 'File' : value === 'url' ? 'URL' : words(value),
	}))}
	error={errorOf('targets')}
	{readonly}
	isOn={(value) => listOf('targets')?.includes(value) ?? true}
	onchange={(value, on) => toggleIn('targets', linkKinds, value, on)}
/>
