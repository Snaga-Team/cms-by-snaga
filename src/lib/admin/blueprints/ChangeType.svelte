<script lang="ts">
	import FileText from '@lucide/svelte/icons/file-text';
	import { labelOf } from '../../blueprint-draft.ts';
	import { fieldTypes, infoOf, offeredTypes, type FieldType } from '../../field-types.ts';
	import type { BlueprintCheck } from '../../server/blueprints/blueprint-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import type { Card } from './blueprint-edit.ts';
	import type { Builder } from './builder.svelte.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import ChangeRow from './ChangeRow.svelte';

	/** Another type for a saved field. The parent makes a new one for every opening. */
	interface Props {
		open: boolean;
		builder: Builder;
		card: Card;
	}
	let { open = $bindable(), builder, card }: Props = $props();
	const { field } = $derived(card);
	const current = $derived(infoOf(field.type)?.label ?? field.type);
	const uses = $derived(builder.usesOf(card));
	const options = $derived(
		offeredTypes
			.filter((type) => type !== field.type && !builder.typeProblem(type))
			.map((type) => ({ value: type as string, label: fieldTypes[type].label as string })),
	);
	let type = $state('');
	let result = $state.raw<ApiResult<BlueprintCheck>>();
	let request = 0;
	let separated = false;
	async function check() {
		result = undefined;
		if (!type || uses === 0) return;
		const own = ++request;
		const draft = builder.draftWith(card, type as FieldType);
		const { moves } = builder;
		const answer = await api('POST', `${builder.path}/check`, { draft, moves });
		if (own === request) result = answer;
	}
	const path = $derived([...builder.place, field.handle].join('/'));
	const change = $derived(
		result?.ok
			? result.data.changes.find((one) => one.kind === 'type' && one.path === path)
			: undefined,
	);
	const blocked = $derived(change?.blocked ?? 0);
	/** The values are compared with the options, and those can still be written. */
	const hasOptions = $derived(['select', 'radio', 'checkboxes'].includes(type));
	const isReady = $derived(
		type !== '' && (uses === 0 || (result?.ok === true && (blocked === 0 || hasOptions))),
	);
</script>

<Dialog
	bind:open
	title="Change field type"
	description={labelOf(field)}
	onCloseAutoFocus={(event) => separated && event.preventDefault()}
>
	<div class="flex flex-col gap-4">
		<div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
			<Field id="type-current" label="Current">
				{#snippet children(control)}<Input {...control} value={current} readonly />{/snippet}
			</Field>
			<Field id="type-next" label="Proposed">
				{#snippet children(control)}
					<Select
						{...control}
						bind:value={type}
						{options}
						placeholder="Choose a type"
						onchange={() => void check()}
					/>
				{/snippet}
			</Field>
		</div>
		{#if type && uses === 0}
			<Alert variant="success">The field has no stored values.</Alert>
		{:else if type && !result}
			<Skeleton class="h-20 w-full" />
		{:else if result && !result.ok}
			<TableState title="Unable to check the values" message={result.message} onretry={check} />
		{:else if result}
			{const good = $derived((change?.uses ?? uses) - blocked)}
			{#if good > 0}
				<Alert variant="success">{builder.amount(good)} with compatible values.</Alert>
			{/if}
			{#if blocked > 0}
				{#if hasOptions}
					<Alert variant="warning">
						{count(blocked, 'value')} not among the options yet. Write the options after the change: Save
						checks them.
					</Alert>
				{:else}
					<Alert>
						{builder.amount(blocked)} with values that cannot be converted. Nothing is changed with a
						loss.
					</Alert>
				{/if}
				<ChangeRow
					icon={FileText}
					label="View affected entries"
					value={builder.amount(blocked)}
					affected={change!.affected}
					total={blocked}
				/>
				<Button
					variant="outline"
					class="self-start"
					onclick={() => {
						// Closing takes the card away from the parent.
						separated = true;
						builder.addSeparate(card, type as FieldType);
						open = false;
					}}
				>
					Create separate field
				</Button>
			{/if}
		{/if}
		<p class="text-muted-foreground">Settings that only the current type has are removed.</p>
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button
			disabled={!isReady}
			onclick={() => {
				builder.retype(card, type as FieldType);
				open = false;
			}}
		>
			Change type
		</Button>
	{/snippet}
</Dialog>
