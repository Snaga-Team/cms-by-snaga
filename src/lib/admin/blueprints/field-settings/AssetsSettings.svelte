<script lang="ts">
	import { ANY_CONTAINER, assetTypeNames, assetTypes } from '../../../asset-types.ts';
	import TextSetting from '../../builder-parts/TextSetting.svelte';
	import ChoiceSetting from './ChoiceSetting.svelte';
	import SeveralSetting from './SeveralSetting.svelte';
	import { settingsOf, toOptions, type SettingsProps } from './settings.ts';

	let props: SettingsProps = $props();
	const { set, text, listOf, errorOf, toggleIn } = settingsOf(() => props);
	const readonly = $derived(!props.builder.mayEdit);
</script>

<ChoiceSetting
	name="container"
	label="Container"
	value={text('container')}
	options={[
		...toOptions(props.builder.view.containers),
		{ value: ANY_CONTAINER, label: 'Any container' },
	]}
	error={errorOf('container')}
	{readonly}
	onchange={(next) => set('container', next)}
/>
<TextSetting
	name="folder"
	label="Folder"
	hint="Empty: the whole container."
	error={errorOf('folder')}
	value={text('folder')}
	{readonly}
	onchange={(next) => set('folder', next)}
/>
<SeveralSetting
	name="types"
	label="File types"
	options={assetTypeNames.map((value) => ({ value, label: assetTypes[value].label }))}
	error={errorOf('types')}
	{readonly}
	isOn={(value) => listOf('types')?.includes(value) ?? true}
	onchange={(value, on) => toggleIn('types', assetTypeNames, value, on)}
/>
