<script lang="ts">
	import Folder from '@lucide/svelte/icons/folder';
	import { pathsIn, type RawFieldset } from '../../blueprint-draft.ts';
	import { fieldsetIn, handleProblem, insertProblem, takenBy, unique } from './blueprint-edit.ts';
	import type { Builder } from './builder.svelte.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import FieldPaths from './FieldPaths.svelte';

	/** The parent makes a new dialog for every opening. */
	interface Props {
		open: boolean;
		builder: Builder;
		/** The instance needs a handle: it is not for a group that has one. */
		asks: boolean;
		oninsert: (fieldset: RawFieldset, handle: string) => void;
	}
	let { open = $bindable(), builder, asks, oninsert }: Props = $props();
	const { layout, view } = $derived(builder);
	const all = $derived(view.fieldsets);

	let search = $state('');
	let chosen = $state.raw<RawFieldset>();
	let handle = $state('');
	let refused = $state.raw<{ message: string; trail: string[] }>();
	let inserted = false;
	const found = $derived(
		all.filter(({ title, handle }) =>
			`${title}\n${handle}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);
	function choose(fieldset: RawFieldset) {
		const problem = insertProblem(all, fieldset.handle, {
			depth: builder.depth,
			fieldset: builder.isFieldset ? view.owner : undefined,
		});
		if (problem) return void (refused = problem);
		chosen = fieldset;
		const taken = [...layout.cards.map(({ field }) => field.handle), ...takenBy(view)];
		handle = unique(fieldset.handle, taken);
	}
	const problem = $derived(
		asks && chosen
			? handleProblem(
					layout,
					{
						key: '',
						saved: undefined,
						ownHandle: true,
						placed: false,
						field: { handle, type: 'group', label: chosen.title },
					},
					view,
				)?.message
			: undefined,
	);
	const paths = $derived(
		chosen
			? pathsIn(chosen.fields, (one) => fieldsetIn(all, one)).map((path) =>
					[...builder.place, ...(asks ? [handle] : []), path].join('.'),
				)
			: [],
	);
	function insert(event: SubmitEvent) {
		event.preventDefault();
		if (!chosen || problem) return;
		inserted = true;
		oninsert(chosen, handle);
		open = false;
	}
</script>

{#if refused}
	{const { message, trail } = $derived(refused)}
	<Dialog bind:open title="Cannot insert fieldset">
		<div class="flex flex-col gap-4">
			<Alert>{message}</Alert>
			{#if trail.length > 0}
				<section aria-label="Reference path" class="border p-3">
					<h3 class="mb-2 font-medium">Reference path</h3>
					<ol class="flex flex-col gap-1">
						{#each trail as title, index (index)}
							<li>
								{#if index > 0}<span aria-hidden="true" class="text-muted-foreground">→ </span>{/if}
								{title}
							</li>
						{/each}
					</ol>
				</section>
			{/if}
		</div>
		{#snippet footer()}
			<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
			<Button onclick={() => (refused = undefined)}>Choose another fieldset</Button>
		{/snippet}
	</Dialog>
{:else}
	<Dialog
		bind:open
		title="Insert fieldset"
		onCloseAutoFocus={(event) => inserted && event.preventDefault()}
	>
		<form id="insert-form" class="flex flex-col gap-4" onsubmit={insert} novalidate>
			{#if all.length === 0}
				<p class="text-muted-foreground">
					There are no fieldsets yet. Create one in the list of fieldsets or from selected fields.
				</p>
			{:else}
				<Input
					type="search"
					aria-label="Search fieldsets"
					placeholder="Search fieldsets…"
					bind:value={search}
					data-autofocus
					autocomplete="off"
				/>
				<ul class="flex max-h-56 flex-col gap-1 overflow-y-auto p-1" aria-label="Fieldsets">
					{#each found as fieldset (fieldset.handle)}
						<li>
							<button
								type="button"
								aria-pressed={chosen?.handle === fieldset.handle}
								onclick={() => choose(fieldset)}
								class="flex min-h-10 w-full cursor-pointer items-center gap-2 border px-3 text-left hover:bg-muted aria-pressed:border-primary aria-pressed:bg-accent"
							>
								<Folder class="size-4 shrink-0" aria-hidden="true" />
								<span class="min-w-0 flex-1 truncate">{fieldset.title}</span>
								<span class="text-xs text-muted-foreground">
									{count(fieldset.fields.length, 'field')}
								</span>
							</button>
						</li>
					{:else}
						<li class="py-2 text-muted-foreground" role="status">No matching fieldsets.</li>
					{/each}
				</ul>
			{/if}
			{#if chosen}
				{#if asks}
					<Field
						id="instance-handle"
						label="Instance handle"
						hint="Its own name in this place."
						error={problem}
					>
						{#snippet children(control)}
							<Input
								{...control}
								class="font-mono"
								bind:value={() => handle, (next: string) => (handle = next.trim())}
								autocomplete="off"
								spellcheck={false}
							/>
						{/snippet}
					</Field>
				{/if}
				<FieldPaths {paths} />
			{/if}
		</form>
		{#snippet footer()}
			<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
			<Button type="submit" form="insert-form" disabled={!chosen || problem !== undefined}>
				Insert fieldset
			</Button>
		{/snippet}
	</Dialog>
{/if}
