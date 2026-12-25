<script lang="ts">
	import { labelOf } from '../../blueprint-draft.ts';
	import { handleProblem, renameField, type Card } from './blueprint-edit.ts';
	import type { Builder } from './builder.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import { initially } from '../initially.ts';

	/** Another handle for a saved field. The parent makes a new one for every opening. */
	interface Props {
		open: boolean;
		builder: Builder;
		card: Card;
	}
	let { open = $bindable(), builder, card }: Props = $props();
	let handle = $state(initially(() => card.field.handle));
	let operation = $state(initially(() => (card.leavesValues ? 'leave' : 'migrate')));
	const uses = $derived(builder.usesOf(card));
	const leaves = $derived(uses > 0 && operation === 'leave');
	const taken = $derived(builder.view.unused.find(({ path }) => path === handle));
	const problem = $derived.by(() => {
		const next = renameField(builder.layout, card.key, handle);
		const renamed = next.cards.find(({ key }) => key === card.key)!;
		const wrong = handleProblem(next, renamed, builder.view)?.message;
		if (wrong) return wrong;
		return taken && uses > 0 && !leaves
			? `${builder.amount(taken.uses)} already under this handle. Choose another one.`
			: undefined;
	});
	function rename(event: SubmitEvent) {
		event.preventDefault();
		if (problem) return;
		// Closing takes the card away from the parent.
		if (handle !== card.field.handle || leaves !== !!card.leavesValues) {
			builder.rename(card, handle, leaves);
		}
		open = false;
	}
</script>

<Dialog bind:open title="Rename field" description={labelOf(card.field)}>
	<form id="rename-form" class="flex flex-col gap-4" onsubmit={rename} novalidate>
		<div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
			<Field id="rename-from" label="Current handle">
				{#snippet children(control)}
					<Input {...control} class="font-mono" value={card.saved} readonly />
				{/snippet}
			</Field>
			<Field id="rename-to" label="New handle" error={problem}>
				{#snippet children(control)}
					<Input
						{...control}
						class="font-mono"
						bind:value={() => handle, (next: string) => (handle = next.trim())}
						data-autofocus
						autocomplete="off"
						spellcheck={false}
					/>
				{/snippet}
			</Field>
		</div>
		{#if uses > 0}
			<Field id="rename-operation" label="Operation">
				{#snippet children(control)}
					<Select
						{...control}
						bind:value={operation}
						options={[
							{ value: 'migrate', label: 'Rename and migrate' },
							{ value: 'leave', label: 'Change handle only' },
						]}
					/>
				{/snippet}
			</Field>
			<p class="flex justify-between gap-4">
				Stored values <span class="text-xs text-muted-foreground">{builder.amount(uses)}</span>
			</p>
			<p class="text-muted-foreground" role="status">
				{leaves
					? 'The new handle starts empty. The values stay under Unused fields.'
					: 'Live versions, drafts and deleted entries get the new handle on Save.'}
			</p>
		{/if}
		<Alert variant="warning">
			Templates and other code that read the old handle need a manual change.
		</Alert>
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button type="submit" form="rename-form" disabled={problem !== undefined}>
			{leaves ? 'Change handle' : 'Rename field'}
		</Button>
	{/snippet}
</Dialog>
