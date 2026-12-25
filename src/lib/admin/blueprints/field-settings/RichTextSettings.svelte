<script lang="ts">
	import { richTextFeatures } from '../../../rich-text.ts';
	import SeveralSetting from './SeveralSetting.svelte';
	import { settingsOf, words, type SettingsProps } from './settings.ts';

	let props: SettingsProps = $props();
	const { listOf, errorOf, toggleIn } = settingsOf(() => props);
	const readonly = $derived(!props.builder.mayEdit);
</script>

<SeveralSetting
	name="allow"
	label="Formatting"
	options={richTextFeatures.map((value) => ({ value, label: words(value) }))}
	error={errorOf('allow')}
	{readonly}
	isOn={(value) => listOf('allow')?.includes(value) ?? true}
	onchange={(value, on) => toggleIn('allow', richTextFeatures, value, on)}
/>
