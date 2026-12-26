<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { labelOf, type RawField } from '../../blueprint-draft.ts';
	import {
		isGroup,
		conditionActions,
		type Condition,
		type ConditionAction,
		type Operator,
		type Rule,
		type RuleGroup,
	} from '../../conditions.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import MultiSelect from '../ui/MultiSelect.svelte';
	import Select from '../ui/Select.svelte';

	/** Rules that show, hide, require or lock a field or a section. */
	interface Props {
		conditions: Condition[];
		/** Fields that a rule can look at. */
		fields: RawField[];
		/** Such as `field` or `section`. */
		thing: string;
		readonly: boolean;
		/** What a rule can do. Everything when missing. */
		allowed?: readonly ConditionAction[];
		/** Undefined when nothing is left. */
		onchange: (conditions: Condition[] | undefined) => void;
	}
	let {
		conditions,
		fields,
		thing,
		readonly,
		allowed = conditionActions,
		onchange,
	}: Props = $props();
	const id = $props.id();

	const actions = $derived(
		(
			[
				['show', `Show ${thing}`],
				['hide', `Hide ${thing}`],
				['require', 'Make required'],
				['lock', 'Make read only'],
			] satisfies [ConditionAction, string][]
		)
			.filter(([value]) => allowed.includes(value))
			.map(([value, label]) => ({ value, label })),
	);
	const matchOptions = [
		{ value: 'all', label: 'All conditions' },
		{ value: 'any', label: 'Any condition' },
	];
	const operatorLabels: Record<Operator, string> = {
		equals: 'Equals',
		differs: 'Differs from',
		contains: 'Contains',
		not_contains: 'Does not contain',
		empty: 'Is empty',
		not_empty: 'Is not empty',
		greater: 'Greater than',
		less: 'Less than',
		one_of: 'One of',
		none_of: 'None of',
	};
	const presence: Operator[] = ['empty', 'not_empty'];
	const sourceOf = (handle: string) => fields.find((field) => field.handle === handle);
	const isList = (operator: Operator) => operator === 'one_of' || operator === 'none_of';
	const optionsOf = (field: RawField | undefined) =>
		field && Array.isArray(field.options)
			? (field.options as { value: string; label: string }[])
			: undefined;
	function operatorsFor(field: RawField | undefined): Operator[] {
		switch (field?.type) {
			case 'toggle':
				return ['equals', 'differs'];
			case 'number':
			case 'date':
			case 'time':
			case 'datetime':
				return ['equals', 'differs', 'greater', 'less', ...presence];
			case 'select':
			case 'radio':
				return field.multiple
					? ['contains', 'not_contains', 'one_of', 'none_of', ...presence]
					: ['equals', 'differs', 'one_of', 'none_of', ...presence];
			case 'checkboxes':
				return ['contains', 'not_contains', 'one_of', 'none_of', ...presence];
			case 'text':
			case 'textarea':
			case 'color':
			case 'code':
			case 'json':
				return ['equals', 'differs', 'contains', 'not_contains', 'one_of', 'none_of', ...presence];
			case 'rich_text':
				return ['contains', 'not_contains', ...presence];
			default:
				return presence;
		}
	}
	const inputTypes: Record<string, string> = {
		number: 'number',
		date: 'date',
		time: 'time',
		datetime: 'datetime-local',
	};

	function ruleFor(handle: string): Rule {
		const field = sourceOf(handle);
		const [operator] = operatorsFor(field);
		return field?.type === 'toggle'
			? { field: handle, operator: 'equals', value: true }
			: { field: handle, operator: operator! };
	}
	const newRule = () => ruleFor(fields[0]?.handle ?? '');
	const set = (index: number, next: Condition | undefined) => {
		const all = next ? conditions.with(index, next) : conditions.toSpliced(index, 1);
		onchange(all.length > 0 ? all : undefined);
	};
	/** A group without rules goes away. */
	function without(group: RuleGroup, index: number, onset: (next: RuleGroup | undefined) => void) {
		const rules = group.rules.toSpliced(index, 1);
		onset(rules.length > 0 ? { ...group, rules } : undefined);
	}
	const textOf = (value: Rule['value']) =>
		Array.isArray(value) ? value.join(', ') : value === undefined ? '' : String(value);
</script>

{#snippet rules(
	group: RuleGroup,
	onset: (next: RuleGroup | undefined) => void,
	path: string,
	depth: number,
)}
	{#each group.rules as rule, index (index)}
		{const place = $derived(`${path}-${index}`)}
		{const replace = (next: Rule | RuleGroup) =>
			onset({ ...group, rules: group.rules.with(index, next) })}
		{#if isGroup(rule)}
			<div class="border-l-2 pl-3">
				<div class="mb-3 flex items-center justify-between gap-2">
					<Caption>
						{group.match === 'all' ? 'And' : 'Or'} / {rule.match === 'all'
							? 'all conditions'
							: 'any condition'}
					</Caption>
					<Select
						aria-label="Match of the group"
						class="w-36!"
						value={rule.match}
						onchange={(match) => replace({ ...rule, match: match as RuleGroup['match'] })}
						options={matchOptions}
						disabled={readonly}
					/>
				</div>
				<div class="flex flex-col gap-4">
					{@render rules(
						rule,
						(next) => (next ? replace(next) : without(group, index, onset)),
						place,
						depth + 1,
					)}
				</div>
			</div>
		{:else}
			{const source = $derived(sourceOf(rule.field))}
			{const options = $derived(optionsOf(source))}
			{const known = $derived(operatorsFor(source))}
			<div class="flex flex-col gap-3 border p-3">
				<Field id="{place}-field" label="Field">
					{#snippet children(control)}
						<div class="flex gap-1">
							<Select
								{...control}
								value={rule.field}
								onchange={(field) => replace(ruleFor(field))}
								options={fields.map((field) => ({ value: field.handle, label: labelOf(field) }))}
								placeholder="Choose a field…"
								disabled={readonly}
							/>
							{#if !readonly}
								<Button
									variant="ghost"
									size="icon"
									aria-label="Remove condition on {source ? labelOf(source) : rule.field}"
									onclick={() => without(group, index, onset)}
								>
									<X aria-hidden="true" />
								</Button>
							{/if}
						</div>
					{/snippet}
				</Field>
				<div class="grid grid-cols-2 gap-3">
					<Field id="{place}-operator" label="Operator">
						{#snippet children(control)}
							<Select
								{...control}
								value={rule.operator}
								onchange={(next) => {
									const operator = next as Operator;
									const keeps = isList(operator) === isList(rule.operator);
									replace({
										field: rule.field,
										operator,
										...(!presence.includes(operator) && keeps && { value: rule.value }),
									});
								}}
								options={[...new Set([...known, rule.operator])].map((value) => ({
									value,
									label: operatorLabels[value],
								}))}
								disabled={readonly}
							/>
						{/snippet}
					</Field>
					{#if !presence.includes(rule.operator)}
						<Field id="{place}-value" label="Value">
							{#snippet children(control)}
								{#if source?.type === 'toggle'}
									<Select
										{...control}
										value={String(rule.value ?? '')}
										onchange={(next) => replace({ ...rule, value: next === 'true' })}
										options={[
											{ value: 'true', label: 'On' },
											{ value: 'false', label: 'Off' },
										]}
										disabled={readonly}
									/>
								{:else if options && isList(rule.operator)}
									<MultiSelect
										{...control}
										bind:value={
											() => (Array.isArray(rule.value) ? rule.value.map(String) : []),
											(value) => replace({ ...rule, value })
										}
										{options}
										disabled={readonly}
									/>
								{:else if options}
									<Select
										{...control}
										value={textOf(rule.value)}
										onchange={(value) => replace({ ...rule, value })}
										{options}
										disabled={readonly}
									/>
								{:else if isList(rule.operator)}
									<Input
										{...control}
										value={textOf(rule.value)}
										placeholder="one, two"
										{readonly}
										autocomplete="off"
										onchange={(event) =>
											replace({
												...rule,
												value: event.currentTarget.value
													.split(',')
													.map((part) => part.trim())
													.filter(Boolean),
											})}
									/>
								{:else}
									<Input
										{...control}
										type={inputTypes[source?.type ?? ''] ?? 'text'}
										step="any"
										bind:value={
											() => rule.value ?? '',
											(value) =>
												replace({
													...rule,
													value: value === null || value === '' ? undefined : value,
												})
										}
										{readonly}
										autocomplete="off"
									/>
								{/if}
							{/snippet}
						</Field>
					{/if}
				</div>
			</div>
		{/if}
	{/each}
	{#if !readonly}
		<div class="flex flex-wrap gap-2">
			<Button
				variant="outline"
				size="sm"
				onclick={() => onset({ ...group, rules: [...group.rules, newRule()] })}
			>
				Add condition
			</Button>
			{#if depth < 2}
				<Button
					variant="outline"
					size="sm"
					onclick={() =>
						onset({ ...group, rules: [...group.rules, { match: 'any', rules: [newRule()] }] })}
				>
					Add group
				</Button>
			{/if}
		</div>
	{/if}
{/snippet}

<div class="flex flex-col gap-6">
	{#each conditions as condition, index (index)}
		<fieldset class="flex flex-col gap-4 not-first:border-t not-first:pt-6">
			<legend class="sr-only">Rule {index + 1}</legend>
			<Field id="{id}-{index}-action" label="Action">
				{#snippet children(control)}
					<Select
						{...control}
						value={condition.action}
						onchange={(action) => set(index, { ...condition, action: action as ConditionAction })}
						options={actions}
						disabled={readonly}
					/>
				{/snippet}
			</Field>
			<Field id="{id}-{index}-match" label="Match">
				{#snippet children(control)}
					<Select
						{...control}
						value={condition.match}
						onchange={(match) => set(index, { ...condition, match: match as RuleGroup['match'] })}
						options={matchOptions}
						disabled={readonly}
					/>
				{/snippet}
			</Field>
			{@render rules(
				condition,
				(next) => set(index, next && { ...next, action: condition.action }),
				`${id}-${index}`,
				0,
			)}
			{#if !readonly}
				<Button
					variant="ghost"
					size="sm"
					class="self-start text-danger-text"
					onclick={() => set(index, undefined)}
				>
					Remove rule
				</Button>
			{/if}
		</fieldset>
	{:else}
		<p class="text-muted-foreground">
			{fields.length > 0
				? `The ${thing} is always in the form.`
				: 'Conditions look at other fields. Add one first.'}
		</p>
	{/each}
	{#if !readonly && fields.length > 0}
		<Button
			variant="outline"
			class="self-start"
			onclick={() =>
				onchange([...conditions, { action: 'show', match: 'all', rules: [newRule()] }])}
		>
			{conditions.length > 0 ? 'Add another rule' : 'Add rule'}
		</Button>
	{/if}
</div>
