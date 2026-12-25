<script lang="ts">
	import { labelOf } from '../../../blueprint-draft.ts';
	import { infoOf } from '../../../field-types.ts';
	import { setHandle, setLabel, takenBy, type Card } from '../blueprint-edit.ts';
	import type { Builder } from '../builder.svelte.ts';
	import InspectorRow from '../../InspectorRow.svelte';
	import Alert from '../../ui/Alert.svelte';
	import Button from '../../ui/Button.svelte';
	import Field from '../../ui/Field.svelte';
	import Input from '../../ui/Input.svelte';
	import FixedSetting from './FixedSetting.svelte';

	/** What a field is called, what its values are stored under, and its type. */
	interface Props {
		builder: Builder;
		card: Card;
		onrename: () => void;
		onretype: () => void;
	}
	let { builder, card, onrename, onretype }: Props = $props();
	const { view, mayEdit } = $derived(builder);
	const field = $derived(card.field);
	const { type } = $derived(field);
	const info = $derived(infoOf(type));
	const isSystem = $derived(builder.isSystem(card));
	const problem = $derived(builder.problemOf(card));
	const readonly = $derived(!mayEdit);
	/** Values that had no field until now. */
	const waiting = $derived(view.unused.find(({ path }) => path === field.handle));

	const errorOf = (name: string) => builder.errorOf(field.handle, name);
</script>

<Field id="setting-label" label="Label" error={errorOf('label')}>
	{#snippet children(control)}
		<Input
			{...control}
			bind:value={
				() => labelOf(field),
				(next: string) => (builder.layout = setLabel(builder.layout, card.key, next, takenBy(view)))
			}
			{readonly}
			autocomplete="off"
		/>
	{/snippet}
</Field>
{#if isSystem}
	<FixedSetting label="Handle · {field.handle}" value="Protected" />
	<FixedSetting label="Type · {info?.label ?? type}" value="Protected" />
{:else if card.saved !== undefined}
	<!-- Values are stored under it, so it changes in a dialog that asks about them. -->
	{#if readonly}
		<FixedSetting label="Handle · {field.handle}" value="Saved" />
		<FixedSetting label="Type · {info?.label ?? type}" value="Saved" />
	{:else}
		<InspectorRow
			id="rename-field"
			label="Handle · {field.handle}"
			value={field.handle === card.saved ? 'Change' : `Was ${card.saved}`}
			onclick={onrename}
		/>
		{#each [errorOf('handle'), problem?.message] as message, index (index)}
			{#if message}<p class="text-danger-text">{message}</p>{/if}
		{/each}
		<InspectorRow
			id="change-type"
			label="Type · {info?.label ?? type}"
			value="Change"
			onclick={onretype}
		/>
		{#if errorOf('type')}<p class="text-danger-text">{errorOf('type')}</p>{/if}
	{/if}
{:else}
	<Field id="setting-handle" label="Handle" error={errorOf('handle')}>
		{#snippet children(control)}
			<Input
				{...control}
				aria-invalid={problem ? true : control['aria-invalid']}
				aria-describedby={problem ? 'handle-problem' : control['aria-describedby']}
				class="font-mono"
				bind:value={
					() => field.handle,
					(next: string) => (builder.layout = setHandle(builder.layout, card.key, next.trim()))
				}
				{readonly}
				autocomplete="off"
				spellcheck={false}
			/>
		{/snippet}
	</Field>
	{#if problem}
		<div id="handle-problem"><Alert>{problem.message}</Alert></div>
		<div class="flex items-center justify-between gap-2">
			<p class="min-w-0 truncate">
				Suggested: <span class="font-mono text-xs">{problem.suggestion}</span>
			</p>
			<Button
				variant="outline"
				size="sm"
				onclick={() => {
					builder.layout = setHandle(builder.layout, card.key, problem.suggestion);
					void builder.focusSetting('setting-handle');
				}}
			>
				Use suggestion
			</Button>
		</div>
	{/if}
	{#if waiting}
		<Alert variant="info">
			{builder.amount(waiting.uses)} already {waiting.uses === 1 ? 'has a value' : 'have values'} under
			this handle. The field will show {waiting.uses === 1 ? 'it' : 'them'}.
		</Alert>
	{/if}
	<FixedSetting label="Type · {info?.label ?? type}" value="Set when added" />
{/if}
