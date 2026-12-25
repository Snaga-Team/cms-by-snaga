<script lang="ts">
	import { infoOf, widthOf } from '../../field-types.ts';
	import type { Card } from './blueprint-edit.ts';
	import TextareaSetting from '../builder-parts/TextareaSetting.svelte';
	import TextSetting from '../builder-parts/TextSetting.svelte';
	import WidthSetting from '../builder-parts/WidthSetting.svelte';
	import type { Builder } from './builder.svelte.ts';
	import FieldDefault from './field-settings/FieldDefault.svelte';
	import FieldIdentity from './field-settings/FieldIdentity.svelte';
	import FieldOptions from './field-settings/FieldOptions.svelte';
	import FixedSetting from './field-settings/FixedSetting.svelte';
	import FlagSetting from './field-settings/FlagSetting.svelte';
	import { settingsOf } from './field-settings/settings.ts';
	import { hasOwnRows, settingsFor } from './field-settings/types.ts';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';

	/** What a field is called, what it takes and how the form shows it. */
	interface Props {
		builder: Builder;
		card: Card;
		oninsert: (key: string) => void;
		onrename: () => void;
		onretype: () => void;
	}
	let props: Props = $props();
	const { builder, card, oninsert, onrename, onretype } = $derived(props);
	const { view, mayEdit } = $derived(builder);
	const field = $derived(card.field);
	const { type } = $derived(field);
	const info = $derived(infoOf(type));
	const isSystem = $derived(builder.isSystem(card));
	const readonly = $derived(!mayEdit);
	const Settings = $derived(settingsFor(type));
	const { set, text, errorOf } = settingsOf(() => props);

	const takesPlaceholder = ['text', 'textarea', 'number', 'select', 'code', 'json'];
	const visibilities = [
		{ value: 'editable', label: 'Editable' },
		{ value: 'readonly', label: 'Read only' },
		{ value: 'hidden', label: 'Hidden' },
	];
</script>

<div class="flex flex-col gap-4">
	<FieldIdentity {builder} {card} {onrename} {onretype} />
	{#if type !== 'divider'}
		<TextareaSetting
			name="instructions"
			label={type === 'instructions' ? 'Help text' : 'Instructions'}
			error={errorOf('instructions')}
			value={text('instructions')}
			{readonly}
			onchange={(next) => set('instructions', next)}
		/>
	{/if}
	{#if takesPlaceholder.includes(type)}
		<TextSetting
			name="placeholder"
			label="Placeholder"
			error={errorOf('placeholder')}
			value={text('placeholder')}
			{readonly}
			onchange={(next) => set('placeholder', next)}
		/>
	{/if}

	{#if Settings}<Settings {builder} {card} {oninsert} />{/if}
	{#if !hasOwnRows(type)}<FieldOptions {builder} {card} {oninsert} />{/if}
	<FieldDefault {builder} {card} />

	{#if info?.hasValue && !isSystem}
		<Field id="setting-visibility" label="Visibility" error={errorOf('visibility')}>
			{#snippet children(control)}
				<Select
					{...control}
					value={field.visibility ?? 'editable'}
					onchange={(next) => set('visibility', next === 'editable' ? undefined : next)}
					options={visibilities}
					disabled={readonly}
				/>
			{/snippet}
		</Field>
	{/if}
	{#if type === 'visual_editor'}
		<FixedSetting label="Width" value="100%" />
	{:else}
		<WidthSetting
			value={String(widthOf(field as Parameters<typeof widthOf>[0]))}
			error={errorOf('width')}
			disabled={readonly}
			onchange={(width) => set('width', width)}
		/>
	{/if}
	{#if info?.hasValue && (!view.isInside || field.localizable === false)}
		<FlagSetting
			name="localizable"
			label="Localizable"
			checked={field.localizable !== false}
			error={errorOf('localizable')}
			{readonly}
			onchange={(on) => set('localizable', on ? undefined : false)}
		/>
	{/if}
</div>
