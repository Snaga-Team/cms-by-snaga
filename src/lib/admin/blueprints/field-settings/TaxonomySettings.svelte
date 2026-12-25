<script lang="ts">
	import Field from '../../ui/Field.svelte';
	import Select from '../../ui/Select.svelte';
	import ChoiceSetting from './ChoiceSetting.svelte';
	import FlagSetting from './FlagSetting.svelte';
	import { settingsOf, toOptions, type SettingsProps } from './settings.ts';

	let props: SettingsProps = $props();
	const { set, text, errorOf } = settingsOf(() => props);
	const readonly = $derived(!props.builder.mayEdit);
</script>

<ChoiceSetting
	name="taxonomy"
	label="Taxonomy"
	value={text('taxonomy')}
	options={toOptions(props.builder.view.taxonomies)}
	error={errorOf('taxonomy')}
	{readonly}
	onchange={(next) => set('taxonomy', next)}
/>
<Field id="setting-display" label="Display" error={errorOf('display')}>
	{#snippet children(control)}
		<Select
			{...control}
			value={text('display') || 'select'}
			onchange={(next) => set('display', next === 'select' ? undefined : next)}
			options={[
				{ value: 'select', label: 'Select' },
				{ value: 'checkboxes', label: 'Checkboxes' },
			]}
			disabled={readonly}
		/>
	{/snippet}
</Field>
<FlagSetting
	name="create"
	label="Create terms in the form"
	checked={props.card.field.create === true}
	error={errorOf('create')}
	{readonly}
	onchange={(on) => set('create', on || undefined)}
/>
