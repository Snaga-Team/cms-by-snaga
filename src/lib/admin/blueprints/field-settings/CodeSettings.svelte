<script lang="ts">
	import { codeLanguages } from '../../../field-types.ts';
	import Field from '../../ui/Field.svelte';
	import Select from '../../ui/Select.svelte';
	import { settingsOf, type SettingsProps } from './settings.ts';

	let props: SettingsProps = $props();
	const { set, text, errorOf } = settingsOf(() => props);
	const readonly = $derived(!props.builder.mayEdit);
</script>

<Field id="setting-language" label="Language" error={errorOf('language')}>
	{#snippet children(control)}
		<Select
			{...control}
			value={text('language') || 'plain'}
			onchange={(next) => set('language', next === 'plain' ? undefined : next)}
			options={codeLanguages.map((value) => ({ value, label: value }))}
			disabled={readonly}
		/>
	{/snippet}
</Field>
