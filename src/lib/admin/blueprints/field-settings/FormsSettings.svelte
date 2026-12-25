<script lang="ts">
	import SeveralSetting from './SeveralSetting.svelte';
	import { settingsOf, type SettingsProps } from './settings.ts';

	let props: SettingsProps = $props();
	const { listOf, errorOf, toggleIn } = settingsOf(() => props);
	const readonly = $derived(!props.builder.mayEdit);
	const forms = $derived(props.builder.view.forms);
</script>

{#if forms.length > 0}
	<SeveralSetting
		name="forms"
		label="Allowed forms"
		options={forms.map(({ id, title }) => ({ value: id, label: title }))}
		error={errorOf('forms')}
		{readonly}
		isOn={(value) => listOf('forms')?.includes(value) ?? true}
		onchange={(value, on) =>
			toggleIn(
				'forms',
				forms.map(({ id }) => id),
				value,
				on,
			)}
	/>
{/if}
