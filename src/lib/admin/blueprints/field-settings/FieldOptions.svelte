<script lang="ts">
	import { tick } from 'svelte';
	import OptionRows from '../../builder-parts/OptionRows.svelte';
	import { nextOption } from '../../builder-parts/next-option.ts';
	import { settingsOf, type Option, type SettingsProps } from './settings.ts';

	/** The palette of a color field, or the options that the file of any other field has. */
	let props: SettingsProps = $props();
	const { set, errorOf } = settingsOf(() => props);
	const readonly = $derived(!props.builder.mayEdit);
	const field = $derived(props.card.field);
	const isColor = $derived(field.type === 'color');
	const rows = $derived((isColor ? field.palette : field.options) as Option[] | undefined);
	const name = $derived(isColor ? 'palette' : 'options');
	const setRows = (next: Option[]) => set(name, isColor && next.length === 0 ? undefined : next);

	async function addRow() {
		const before = rows ?? [];
		setRows([
			...before,
			isColor ? { value: '#808080', label: `Color ${before.length + 1}` } : nextOption(before),
		]);
		await props.builder.focusSetting(`setting-${name}-${before.length}-label`);
	}
	async function moveRow(index: number, by: 1 | -1) {
		const next = [...rows!];
		next.splice(index + by, 0, ...next.splice(index, 1));
		setRows(next);
		await tick();
		document.getElementById(`setting-${name}-${index + by}-label`)?.focus();
	}
</script>

{#if rows || isColor}
	<OptionRows
		{name}
		legend={isColor ? 'Palette' : 'Options'}
		addLabel={isColor ? 'Add color' : 'Add option'}
		rows={rows ?? []}
		colors={isColor}
		{readonly}
		error={errorOf(name)}
		labelError={(index) => errorOf(`${name}.${index}.label`)}
		onchange={setRows}
		onadd={addRow}
		onmove={moveRow}
	/>
{/if}
