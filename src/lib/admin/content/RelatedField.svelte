<script lang="ts">
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import X from '@lucide/svelte/icons/x';
	import { tick } from 'svelte';
	import { entryIds, formIds, userIds } from '../../relations.ts';
	import type { Field as FieldDefinition } from '../../server/blueprints/blueprint-schema.ts';
	import type { EntryName, FormName, PersonName } from '../../server/content/related-types.ts';
	import type { Names } from '../../merge.ts';
	import Button from '../ui/Button.svelte';
	import Select from '../ui/Select.svelte';
	import { EntryLookup } from './entry-names.svelte.ts';
	import EntrySearch from './EntrySearch.svelte';

	/** Entries, people or public forms in their order. */
	interface Props {
		field: Extract<FieldDefinition, { type: 'entries' | 'users' | 'forms' }>;
		value: unknown;
		names: Names;
		/** The first ones. The rest are found by typing. */
		entries: EntryName[];
		locale: string;
		onentries?: ((entries: EntryName[]) => void) | undefined;
		/** Undefined without the right to Users. */
		people: PersonName[] | undefined;
		/** Undefined without the right to Forms. */
		forms: FormName[] | undefined;
		readonly: boolean;
		control: { id: string; 'aria-describedby': string | undefined; 'aria-invalid'?: true };
	}
	let {
		field,
		value = $bindable(),
		names,
		entries,
		locale,
		onentries,
		people,
		forms,
		readonly,
		control,
	}: Props = $props();

	/** How the field of each type names one thing, and what it says to people. */
	const kinds = {
		entries: {
			ids: entryIds,
			use: (id: string) => ({ entry: id }),
			unknown: 'Missing entry',
			add: 'Add an entry…',
			none: 'There are no entries to choose yet.',
		},
		users: {
			ids: userIds,
			use: (id: string) => ({ user: id }),
			unknown: 'Unknown person',
			add: 'Add a person…',
			none: 'Nobody to choose.',
		},
		forms: {
			ids: formIds,
			use: (id: string) => ({ form: id }),
			unknown: 'Deleted form',
			add: 'Add a form…',
			none: 'There are no forms to choose yet.',
		},
	};
	const kind = $derived(kinds[field.type]);
	const isClosed = $derived(field.type === 'forms' && forms === undefined);
	const ids = $derived(kind.ids(value));
	const single = $derived(field.max === 1);
	const lookup = new EntryLookup({
		ids: () => (field.type === 'entries' ? ids : []),
		names: () => names,
		locale: () => locale,
		onentries: (found) => onentries?.(found),
	});
	const nameOf = (id: string) =>
		names[id]?.name ??
		(lookup.isWaiting(id) ? 'Loading…' : isClosed ? 'Form closed to your role' : kind.unknown);
	const options = $derived.by(() => {
		if (field.type === 'users') {
			return (people ?? []).map(({ id, name }) => ({ value: id, label: name ?? 'Unknown person' }));
		}
		if (field.type === 'forms') {
			const allowed = field.forms;
			return (forms ?? [])
				.filter(({ id }) => allowed?.includes(id) ?? true)
				.map(({ id, title }) => ({ value: id, label: title }));
		}
		const sources = field.collections;
		return entries
			.filter(({ id }) => sources.includes(id.split('/')[0]!))
			.map(({ id, title, collection }) => ({
				value: id,
				label: sources.length > 1 ? `${title} · ${collection}` : title!,
			}));
	});
	const left = $derived(options.filter((option) => !ids.includes(option.value)));
	/** Chosen entries are not offered, but there can be more than the first ones. */
	const hasMore = $derived(field.type === 'entries' ? options.length > 0 : left.length > 0);
	const isFull = $derived(field.max !== undefined && ids.length >= field.max);

	const set = (next: string[]) =>
		(value = next.length > 0 ? next.map((id) => kind.use(id)) : undefined);

	function choose(entry: EntryName) {
		onentries?.([entry]);
		set(single ? [entry.id] : [...ids, entry.id]);
	}

	let group = $state<HTMLElement>();
	function remove(index: number) {
		set(ids.toSpliced(index, 1));
		// The pressed button is gone.
		group?.focus();
	}
	async function move(index: number, by: 1 | -1) {
		const next = [...ids];
		next.splice(index + by, 0, ...next.splice(index, 1));
		set(next);
		await tick();
		const at = index + by;
		const isEnd = at === (by === 1 ? ids.length - 1 : 0);
		document.getElementById(`${control.id}-move-${at}-${isEnd ? -by : by}`)?.focus();
	}
</script>

{#if single && !readonly && field.type === 'entries'}
	<EntrySearch
		{...control}
		value={ids[0] ?? ''}
		label={ids[0] ? nameOf(ids[0]) : ''}
		{locale}
		collections={field.collections}
		showCollection={field.collections.length > 1}
		placeholder="None"
		onchoose={choose}
		onclear={() => set([])}
		clearLabel="Clear {field.label}"
	/>
{:else if single && !readonly}
	<Select
		{...control}
		class="h-10!"
		bind:value={() => ids[0] ?? '', (id) => set(id ? [id] : [])}
		options={ids[0] && !options.some((option) => option.value === ids[0])
			? [{ value: ids[0], label: nameOf(ids[0]) }, ...options]
			: options}
		emptyLabel="None"
	/>
{:else}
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
			<ul class="flex flex-col border">
				{#each ids as id, index (id)}
					<li class="flex min-h-10 items-center gap-1 px-3 not-first:border-t">
						<span class="min-w-0 flex-1 truncate">{nameOf(id)}</span>
						{#if !readonly}
							{#if ids.length > 1}
								<Button
									variant="ghost"
									size="icon-sm"
									id="{control.id}-move-{index}--1"
									aria-label="Move {nameOf(id)} up"
									disabled={index === 0}
									onclick={() => move(index, -1)}
								>
									<ArrowUp aria-hidden="true" />
								</Button>
								<Button
									variant="ghost"
									size="icon-sm"
									id="{control.id}-move-{index}-1"
									aria-label="Move {nameOf(id)} down"
									disabled={index === ids.length - 1}
									onclick={() => move(index, 1)}
								>
									<ArrowDown aria-hidden="true" />
								</Button>
							{/if}
							<Button
								variant="ghost"
								size="icon-sm"
								aria-label="Remove {nameOf(id)}"
								onclick={() => remove(index)}
							>
								<X aria-hidden="true" />
							</Button>
						{/if}
					</li>
				{/each}
			</ul>
		{:else if readonly}
			<p class="text-muted-foreground">None</p>
		{/if}
		{#if !readonly}
			{#if hasMore && !isFull && field.type === 'entries'}
				<EntrySearch
					id="{control.id}-add"
					aria-label="Add to {field.label}"
					value=""
					label=""
					{locale}
					collections={field.collections}
					showCollection={field.collections.length > 1}
					without={ids}
					placeholder={kind.add}
					onchoose={choose}
				/>
			{:else if hasMore && !isFull}
				<Select
					aria-label="Add to {field.label}"
					class="h-10!"
					bind:value={() => '', (id) => id && set([...ids, id])}
					options={left}
					placeholder={kind.add}
				/>
			{:else if ids.length === 0}
				<p class="text-muted-foreground">
					{isClosed ? 'Your role cannot choose forms.' : kind.none}
				</p>
			{/if}
		{/if}
	</div>
{/if}
