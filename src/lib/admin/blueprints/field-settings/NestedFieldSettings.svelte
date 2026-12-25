<script lang="ts">
	import NumberSetting from '../../builder-parts/NumberSetting.svelte';
	import NestedSettings from '../NestedSettings.svelte';
	import FlagSetting from './FlagSetting.svelte';
	import { settingsOf, type SettingsProps } from './settings.ts';

	let props: SettingsProps = $props();
	const { set, number, errorOf } = settingsOf(() => props);
	const readonly = $derived(!props.builder.mayEdit);
	const { builder, card } = $derived(props);
	const field = $derived(card.field);
	const isRepeater = $derived(field.type === 'repeater');
</script>

{#if isRepeater}
	<div class="grid grid-cols-2 gap-3">
		<NumberSetting
			name="min"
			label="Min rows"
			error={errorOf('min')}
			value={number('min')}
			{readonly}
			onchange={(next) => set('min', next)}
		/>
		<NumberSetting
			name="max"
			label="Max rows"
			error={errorOf('max')}
			value={number('max')}
			{readonly}
			onchange={(next) => set('max', next)}
		/>
	</div>
{/if}
<NestedSettings {builder} {card} oninsert={() => props.oninsert(card.key)} />
{#if isRepeater}
	<FlagSetting
		name="ordering"
		label="Manual ordering"
		checked={field.ordering !== false}
		error={errorOf('ordering')}
		{readonly}
		onchange={(on) => set('ordering', on ? undefined : false)}
	/>
{/if}
