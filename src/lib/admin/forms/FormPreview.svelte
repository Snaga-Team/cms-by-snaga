<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { labelOf } from '../../blueprint-draft.ts';
	import { statesOf } from '../../conditions.ts';
	import { asRaw, isTick, widthOfField, type FormField } from '../../form-fields.ts';
	import type { FormCheck } from '../../server/forms/forms-types.ts';
	import { toast } from 'svelte-sonner';
	import { isDemo } from '../demo.ts';
	import { api, type FieldError } from '../api.ts';
	import { spanOf } from '../spans.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Checkbox from '../ui/Checkbox.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import MultiSelect from '../ui/MultiSelect.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Select from '../ui/Select.svelte';
	import Switch from '../ui/Switch.svelte';
	import Textarea from '../ui/Textarea.svelte';
	import OptionsField from '../content/OptionsField.svelte';

	/** The form as a visitor fills it in. Nothing typed here is ever saved or sent. */
	interface Props {
		/** Of the saved form. */
		handle: string;
		title: string;
		fields: readonly FormField[];
		dirty: boolean;
		onclose: () => void;
	}
	let { handle, title, fields, dirty, onclose }: Props = $props();

	let values = $state<Record<string, unknown>>({});
	let errors = $state.raw<FieldError[]>([]);
	/** Mistakes of the draft itself. */
	let problems = $state.raw<FieldError[]>([]);
	let message = $state('');
	let done = $state(false);
	let busy = $state(false);

	const states = $derived(
		statesOf(
			{ fields: fields.map((field) => ({ ...field, required: field.required === true })) },
			values,
		),
	);
	const shown = $derived(fields.filter((one) => !states.get(one.handle)?.hidden));
	const errorOf = (name: string) => errors.find((error) => error.handle === name)?.message;
	const text = (name: string) => (typeof values[name] === 'string' ? values[name] : '');
	const optionsOf = (field: FormField) => field.options as { value: string; label: string }[];
	const set = (name: string, value: unknown) => {
		values[name] = value;
		errors = errors.filter((error) => error.handle !== name);
	};
	const describe = ({ handle, message }: FieldError) => {
		const [, index, setting] = handle.split('.');
		const field = fields[Number(index)];
		return `${field ? labelOf(field) || field.handle : 'Form'}, ${setting}: ${message}`;
	};
	const inputTypes: Record<string, string> = { phone: 'tel', url: 'url', email: 'email' };

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		if (isDemo()) {
			toast('This is a demo', { description: 'Here forms are not tested. Try one on the site.' });
			return;
		}
		busy = true;
		message = '';
		const result = await api('POST', `forms/${handle}/check`, {
			fields,
			values: $state.snapshot(values),
		});
		busy = false;
		if (!result.ok) return void (message = result.message);
		problems = result.data.errors;
		errors = result.data.valueErrors;
		done = problems.length === 0 && errors.length === 0;
		const [first] = errors;
		if (first) document.getElementById(`test-${first.handle}`)?.focus();
	}
	function restart() {
		values = {};
		done = false;
	}
</script>

<PageHeader
	title="Preview"
	context={title || 'Form'}
	onback={onclose}
	note={dirty ? 'Unsaved draft' : 'Saved form'}
/>
<Card as="section" padding={6} aria-label="Test submission" class="@container mx-auto max-w-205">
	<h2 class="font-display text-2xl font-semibold wrap-anywhere">{title || 'Form'}</h2>
	<Badge class="mt-3 border-transparent bg-secondary">Preview only · No email or record</Badge>
	<div class="mt-3 flex flex-col gap-3 empty:hidden">
		{#if message}<Alert>{message}</Alert>{/if}
		{#if problems.length > 0}
			<Alert title="The form cannot be tested yet">
				<ul class="list-disc pl-4">
					{#each problems as problem, index (index)}<li>{describe(problem)}</li>{/each}
				</ul>
			</Alert>
		{/if}
		{#if done}
			<Alert variant="success" title="The form would be sent">
				All answers are accepted. Nothing was saved, and no email was sent.
			</Alert>
		{/if}
	</div>
	<form class="mt-4" onsubmit={submit} novalidate>
		<div class="grid grid-cols-12 gap-x-4 gap-y-4">
			{#each shown as field (field.id)}
				<div class={['col-span-12', spanOf({ type: field.type, width: widthOfField(field) })]}>
					{@render input(field)}
				</div>
			{:else}
				<p class="col-span-12 text-muted-foreground">This form has no fields yet.</p>
			{/each}
		</div>
		{#if fields.length > 0}
			<div class="mt-4">
				{#if done}
					<Button variant="outline" onclick={restart}>Test again</Button>
				{:else}
					<Button type="submit" disabled={busy}>Test submission</Button>
				{/if}
			</div>
		{/if}
	</form>
</Card>

{#snippet input(field: FormField)}
	{const name = $derived(field.handle)}
	{const required = $derived(states.get(name)?.required === true)}
	{const error = $derived(errorOf(name))}
	{const id = $derived(`test-${name}`)}
	{#if isTick(field)}
		{const note = $derived(error ?? field.instructions)}
		<div class="flex min-h-6 items-center gap-3">
			{#if field.type === 'consent'}
				<Checkbox
					{id}
					bind:checked={() => values[name] === true, (on) => set(name, on)}
					disabled={done}
					aria-invalid={error ? true : undefined}
					aria-describedby={note ? `${id}-note` : undefined}
				/>
			{:else}
				<Switch
					{id}
					bind:checked={() => values[name] === true, (on) => set(name, on)}
					disabled={done}
					aria-invalid={error ? true : undefined}
					aria-describedby={note ? `${id}-note` : undefined}
				/>
			{/if}
			<label for={id}>{labelOf(field)}{required ? ' *' : ''}</label>
		</div>
		{#if note}
			<p id="{id}-note" class={['mt-1', error ? 'text-danger-text' : 'text-muted-foreground']}>
				{note}
			</p>
		{/if}
	{:else}
		<Field
			{id}
			label={labelOf(field)}
			{required}
			{...field.instructions ? { hint: field.instructions } : {}}
			{...error ? { error } : {}}
		>
			{#snippet children(control)}
				{#if field.type === 'textarea'}
					<Textarea
						{...control}
						rows={Number(field.rows ?? 3)}
						bind:value={() => text(name), (next) => set(name, next)}
						placeholder={field.placeholder}
						readonly={done}
					/>
				{:else if field.type === 'number'}
					<Input
						{...control}
						type="number"
						step={(field.step as number | undefined) ?? (field.integer ? 1 : 'any')}
						bind:value={
							() => (values[name] as number | undefined) ?? '',
							(next: unknown) => set(name, typeof next === 'number' ? next : undefined)
						}
						placeholder={field.placeholder}
						readonly={done}
					/>
				{:else if field.type === 'radio' || field.type === 'checkboxes'}
					<OptionsField
						field={{ ...asRaw(field), label: labelOf(field), required } as ComponentProps<
							typeof OptionsField
						>['field']}
						bind:value={() => values[name], (next) => set(name, next)}
						readonly={done}
						{control}
					/>
				{:else if field.type === 'select' && field.multiple}
					<MultiSelect
						{...control}
						bind:value={
							() => (values[name] as string[] | undefined) ?? [],
							(next) => set(name, next.length > 0 ? next : undefined)
						}
						options={optionsOf(field)}
						placeholder={field.placeholder}
						disabled={done}
					/>
				{:else if field.type === 'select'}
					<Select
						{...control}
						bind:value={() => text(name), (next) => set(name, next)}
						options={optionsOf(field)}
						{...field.placeholder ? { placeholder: field.placeholder } : {}}
						{...!required ? { emptyLabel: 'None' } : {}}
						disabled={done}
					/>
				{:else}
					<Input
						{...control}
						type={inputTypes[String(asRaw(field).format)] ?? 'text'}
						bind:value={() => text(name), (next) => set(name, next)}
						placeholder={field.placeholder}
						readonly={done}
						autocomplete="off"
					/>
				{/if}
			{/snippet}
		</Field>
	{/if}
{/snippet}
