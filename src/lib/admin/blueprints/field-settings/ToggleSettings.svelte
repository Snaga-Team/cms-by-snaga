<script lang="ts">
	import TextSetting from '../../builder-parts/TextSetting.svelte';
	import { settingsOf, type SettingsProps } from './settings.ts';

	let props: SettingsProps = $props();
	const { set, text, errorOf } = settingsOf(() => props);
	const readonly = $derived(!props.builder.mayEdit);
</script>

<div class="grid grid-cols-2 gap-3">
	<TextSetting
		name="on_label"
		label="On label"
		error={errorOf('on_label')}
		value={text('on_label')}
		{readonly}
		onchange={(next) => set('on_label', next)}
	/>
	<TextSetting
		name="off_label"
		label="Off label"
		error={errorOf('off_label')}
		value={text('off_label')}
		{readonly}
		onchange={(next) => set('off_label', next)}
	/>
</div>
