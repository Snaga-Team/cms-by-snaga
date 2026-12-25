<script lang="ts">
	import SeveralSetting from './SeveralSetting.svelte';
	import { settingsOf, toOptions, type SettingsProps } from './settings.ts';

	let props: SettingsProps = $props();
	const { set, listOf, errorOf } = settingsOf(() => props);
	const readonly = $derived(!props.builder.mayEdit);
</script>

<SeveralSetting
	name="collections"
	label="Collections"
	options={toOptions(props.builder.view.collections)}
	error={errorOf('collections')}
	{readonly}
	isOn={(value) => listOf('collections')?.includes(value) ?? false}
	onchange={(value, on) => {
		const now = (listOf('collections') ?? []).filter((one) => one !== value);
		set('collections', on ? [...now, value] : now);
	}}
/>
