<script lang="ts">
	import Lock from '@lucide/svelte/icons/lock';
	import { infoOf } from '../../field-types.ts';
	import type { UnusedValues } from '../../server/blueprints/schema-changes-types.ts';
	import { FLAT, handleProblem } from './blueprint-edit.ts';
	import type { Builder } from './builder.svelte.ts';
	import { iconOf } from './field-icons.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import InspectorRow from '../InspectorRow.svelte';

	/** Values that no field shows, and the way to get a field back. */
	let { open = $bindable(), builder }: { open: boolean; builder: Builder } = $props();
	const { unused, layout, mayEdit } = $derived(builder);
	let chosen = $state.raw<UnusedValues>();
	/** A fieldset keeps the fields of this place. */
	let isElsewhere = $state(false);
	let type = $state('');
	let section = $state('');
	let restored = false;

	const nameOf = ({ path }: UnusedValues) => path.replaceAll('/', '.');
	const labelFor = (name: string) => infoOf(name)?.label ?? name;
	const places = $derived(
		layout.tabs.flatMap((tab) =>
			tab.sections.map(({ handle, label }) => ({
				value: handle,
				label: builder.view.isInside ? label : `${tab.label} / ${label}`,
			})),
		),
	);
	function choose(one: UnusedValues) {
		isElsewhere = !builder.openUnused(one);
		type = one.fields[0]?.type ?? '';
		section = builder.sections[0]?.handle ?? places[0]?.value ?? FLAT;
		chosen = one;
	}
	const field = $derived(chosen?.fields.find((one) => one.type === type));
	const problem = $derived(
		field &&
			handleProblem(
				layout,
				{ key: '', saved: undefined, ownHandle: true, placed: false, field },
				builder.view,
			)?.message,
	);
	function restore() {
		if (!field) return;
		restored = true;
		builder.restore(field, section);
		open = false;
	}
</script>

{#if !chosen}
	<Dialog
		bind:open
		title="Unused fields"
		description="Stored values without a field. They stay in the files."
	>
		{#if unused.length === 0}
			<p class="text-muted-foreground">Every stored value has its field.</p>
		{:else}
			<ul class="flex flex-col gap-1">
				{#each unused as one (one.path)}
					{const first = $derived(one.fields[0]?.type)}
					<li>
						<InspectorRow
							icon={first ? iconOf(first) : Lock}
							label="{nameOf(one)} · {first ? labelFor(first) : 'Mixed values'}"
							value={builder.amount(one.uses)}
							onclick={() => choose(one)}
						/>
					</li>
				{/each}
			</ul>
		{/if}
		{#snippet footer()}
			<Button variant="outline" onclick={() => (open = false)}>Close</Button>
		{/snippet}
	</Dialog>
{:else}
	<Dialog
		bind:open
		title="Restore {nameOf(chosen)}"
		onCloseAutoFocus={(event) => restored && event.preventDefault()}
	>
		<div class="flex flex-col gap-4">
			<p class="flex min-h-6 items-center gap-2">
				<Lock class="size-4 shrink-0" aria-hidden="true" />
				<span class="min-w-0 flex-1 truncate">Handle · {nameOf(chosen)}</span>
				<span class="text-xs text-muted-foreground">{builder.amount(chosen.uses)}</span>
			</p>
			{#if isElsewhere}
				<Alert variant="info">
					A fieldset has the fields of this place. Restore the field in it.
				</Alert>
			{:else if chosen.fields.length === 0}
				<Alert variant="info">
					No single type fits all of these values. They stay in the files as they are.
				</Alert>
			{:else}
				{#if problem}<Alert>{problem}</Alert>{/if}
				<Field id="restore-type" label="Type" hint="All stored values fit these types.">
					{#snippet children(control)}
						<Select
							{...control}
							bind:value={type}
							options={chosen!.fields.map((one) => ({
								value: one.type,
								label: labelFor(one.type),
							}))}
						/>
					{/snippet}
				</Field>
				{#if places.length > 0}
					<Field id="restore-section" label="Destination">
						{#snippet children(control)}
							<Select {...control} bind:value={section} options={places} />
						{/snippet}
					</Field>
				{/if}
				<p class="border p-3">
					The form will show the saved values of {builder.amount(chosen.uses)}.
				</p>
			{/if}
		</div>
		{#snippet footer()}
			<Button variant="outline" onclick={() => (chosen = undefined)}>Back</Button>
			{#if mayEdit && field && !isElsewhere}
				<Button disabled={problem !== undefined} onclick={restore}>Restore field</Button>
			{/if}
		{/snippet}
	</Dialog>
{/if}
