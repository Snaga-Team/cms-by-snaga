<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import { termIds, textIn } from '../../taxonomy.ts';
	import type { Field as FieldDefinition } from '../../server/blueprints/blueprint-schema.ts';
	import type { TermName } from '../../server/content/content-types.ts';
	import type {
		TermForm as TermFormData,
		TermList,
		TermRow,
	} from '../../server/taxonomies/taxonomies-types.ts';
	import { api } from '../api.ts';
	import Button from '../ui/Button.svelte';
	import CheckboxRow from '../ui/CheckboxRow.svelte';
	import MultiSelect from '../ui/MultiSelect.svelte';
	import Select from '../ui/Select.svelte';
	import TermForm from './TermForm.svelte';

	interface Props {
		field: Extract<FieldDefinition, { type: 'taxonomy' }>;
		value: unknown;
		/** Names by id. A term that is not here is gone. */
		terms: Record<string, TermName>;
		/** Terms to choose from, by taxonomy. Undefined without the right to see them. */
		choices: Record<string, TermName[]> | undefined;
		mayCreate: boolean;
		locale: string;
		readonly: boolean;
		/** Tells about a term that was created here. */
		onterm: (taxonomy: string, term: TermName) => void;
		/** Shown while nothing is chosen. */
		placeholder: string | undefined;
		/** Attributes that link the field to its messages. */
		control: { id: string; 'aria-describedby': string | undefined; 'aria-invalid'?: true };
	}
	let {
		field,
		value = $bindable(),
		terms,
		choices,
		mayCreate,
		locale,
		readonly,
		onterm,
		placeholder,
		control,
	}: Props = $props();

	const ids = $derived(termIds(value));
	const single = $derived(field.max === 1);
	const nameOf = (id: string) => terms[id]?.name ?? 'Missing term';
	const available = $derived(choices?.[field.taxonomy]);
	const options = $derived([
		...(available ?? []).map(({ id, name }) => ({ value: id, label: name })),
		// Still in the entry, so the person can take it out.
		...ids
			.filter((id) => !available?.some((term) => term.id === id))
			.map((id) => ({ value: id, label: nameOf(id) })),
	]);

	const set = (next: string[]) =>
		(value = next.length > 0 ? next.map((term) => ({ term })) : undefined);

	let group = $state<HTMLElement>();
	function remove(id: string) {
		set(ids.filter((other) => other !== id));
		// The pressed button is gone.
		group?.focus();
	}

	let creating = $state.raw<TermFormData>();
	let failure = $state('');
	async function create() {
		failure = '';
		const result = await api('GET', `taxonomies/${field.taxonomy}`);
		if (result.ok) creating = result.data;
		else failure = result.message;
	}
	function created({ id, texts }: TermRow) {
		const name = textIn(texts.title, locale, creating!.locales[0]!);
		onterm(field.taxonomy, { id, name });
		set(single ? [id] : [...ids, id]);
	}
</script>

{#if !available || readonly}
	<div
		id={control.id}
		aria-describedby={control['aria-describedby']}
		bind:this={group}
		role="group"
		aria-label={field.label}
		tabindex="-1"
		class="flex flex-col gap-2"
	>
		{#if ids.length > 0}
			<ul class="flex flex-wrap gap-2">
				{#each ids as id (id)}
					<li class="flex min-h-8 items-center gap-1 border bg-secondary px-2">
						{nameOf(id)}
						{#if !readonly}
							<Button
								variant="ghost"
								size="icon-sm"
								aria-label="Remove {nameOf(id)}"
								onclick={() => remove(id)}
							>
								<X aria-hidden="true" />
							</Button>
						{/if}
					</li>
				{/each}
			</ul>
		{:else}
			<p class="text-muted-foreground">None</p>
		{/if}
		{#if !readonly}
			<p class="text-muted-foreground">
				{choices
					? `The taxonomy “${field.taxonomy}” does not exist.`
					: 'Your role does not open the list of terms.'}
			</p>
		{/if}
	</div>
{:else}
	<div class="flex flex-col items-start gap-2">
		{#if single}
			<Select
				{...control}
				class="h-10!"
				bind:value={() => ids[0] ?? '', (id) => set(id ? [id] : [])}
				{options}
				{placeholder}
				emptyLabel="None"
			/>
		{:else if field.display === 'select'}
			<MultiSelect {...control} class="h-10!" bind:value={() => ids, set} {options} {placeholder} />
		{:else}
			<div
				id={control.id}
				aria-describedby={control['aria-describedby']}
				role="group"
				aria-label={field.label}
				tabindex="-1"
				class="flex flex-wrap gap-x-6 gap-y-2"
			>
				{#each options as option (option.value)}
					<CheckboxRow
						class="min-h-6"
						checked={ids.includes(option.value)}
						onCheckedChange={(on) =>
							set(on ? [...ids, option.value] : ids.filter((id) => id !== option.value))}
					>
						{option.label}
					</CheckboxRow>
				{:else}
					<p class="text-muted-foreground">No terms yet</p>
				{/each}
			</div>
		{/if}
		{#if field.create && mayCreate}
			<Button variant="ghost" size="sm" onclick={create}>
				<Plus aria-hidden="true" />
				New term
			</Button>
		{/if}
		{#if failure}<p class="text-danger-text" role="alert">{failure}</p>{/if}
	</div>
{/if}
{#if creating}
	<TermForm
		bind:open={() => creating !== undefined, (open) => !open && (creating = undefined)}
		taxonomy={creating}
		onsaved={created}
	/>
{/if}
