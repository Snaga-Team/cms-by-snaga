<script lang="ts">
	import { infoOf } from '../../../field-types.ts';
	import type { Field as FieldDefinition } from '../../../server/blueprints/blueprint-schema.ts';
	import EntryField from '../../content/EntryField.svelte';
	import Field from '../../ui/Field.svelte';
	import Select from '../../ui/Select.svelte';
	import { settingsOf, type Option, type SettingsProps } from './settings.ts';

	/** What a new entry or row starts with. */
	let props: Pick<SettingsProps, 'builder' | 'card'> = $props();
	const { set, errorOf } = settingsOf(() => props);
	const view = $derived(props.builder.view);
	const field = $derived(props.card.field);
	const { type } = $derived(field);
	const info = $derived(infoOf(type));
	const readonly = $derived(!props.builder.mayEdit);

	/** The default is made with the same control as in the form. */
	const simple = [
		'text',
		'textarea',
		'number',
		'toggle',
		'select',
		'radio',
		'checkboxes',
		'date',
		'time',
		'datetime',
		'color',
		'code',
		'json',
	];
	const sources: Record<string, Option> = {
		date: { value: 'current_date', label: 'Current date' },
		time: { value: 'current_date', label: 'Current time' },
		datetime: { value: 'current_date', label: 'Current date and time' },
		users: { value: 'current_user', label: 'Current user' },
		text: { value: 'current_locale', label: 'Current locale' },
	};
	const defaults = $derived([
		{ value: 'none', label: 'None' },
		...(simple.includes(type) || field.default !== undefined
			? [{ value: 'custom', label: 'Custom value' }]
			: []),
		...(sources[type] ? [sources[type]] : []),
	]);
	/** Chosen, but nothing is typed yet. */
	let isCustom = $state(false);
	const defaultKind = $derived(
		field.default_from ?? (field.default !== undefined || isCustom ? 'custom' : 'none'),
	);
	function setDefault(kind: string) {
		isCustom = kind === 'custom';
		props.builder.patch(props.card.key, {
			default_from: kind === 'none' || kind === 'custom' ? undefined : (kind as 'current_date'),
			default: kind === 'custom' ? (type === 'toggle' ? true : field.default) : undefined,
		});
	}
</script>

{#if info?.hasValue && !['group', 'repeater', 'visual_editor'].includes(type) && (view.area === 'collections' || view.isInside || field.default !== undefined || field.default_from)}
	<Field
		id="setting-default"
		label="Default value"
		error={errorOf('default')}
		hint={view.isInside ? 'For new entries and rows only.' : 'For new entries only.'}
	>
		{#snippet children(control)}
			<Select
				{...control}
				value={defaultKind}
				onchange={setDefault}
				options={defaults}
				disabled={readonly}
			/>
		{/snippet}
	</Field>
	{#if defaultKind === 'custom'}
		{#if simple.includes(type)}
			<EntryField
				field={{
					...field,
					handle: 'default',
					label: 'Custom value',
					instructions: undefined,
					required: false,
					localizable: true,
				} as unknown as FieldDefinition}
				bind:value={
					() => field.default,
					(next) => set('default', next === '' || next === null ? undefined : next)
				}
				origin={undefined}
				{readonly}
				names={{}}
				library={{
					saved: undefined,
					files: {},
					locale: '',
					originLocale: '',
					seesLibrary: false,
					onfiles: () => {},
				}}
				taxonomies={{
					terms: {},
					choices: undefined,
					mayCreate: false,
					locale: '',
					onterm: () => {},
				}}
				related={{
					entries: [],
					people: undefined,
					forms: [],
					menus: [],
					onmenu: undefined,
					collections: [],
				}}
			/>
		{:else}
			<p class="text-muted-foreground">
				The file has a default for this field. This version keeps it, but does not edit it.
			</p>
		{/if}
	{/if}
{/if}
