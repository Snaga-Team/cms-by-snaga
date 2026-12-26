<script lang="ts">
	import Folder from '@lucide/svelte/icons/folder';
	import Layers from '@lucide/svelte/icons/layers';
	import LinkIcon from '@lucide/svelte/icons/link';
	import { isNested, labelOf, pathsIn } from '../../blueprint-draft.ts';
	import { infoOf } from '../../field-types.ts';
	import { fieldsetIn, type Card } from './blueprint-edit.ts';
	import { builderPath } from './blueprint-place.ts';
	import type { Builder } from './builder.svelte.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import FieldPaths from './FieldPaths.svelte';
	import FieldsetUsage from './FieldsetUsage.svelte';
	import InspectorRow from '../InspectorRow.svelte';

	/** What is inside a group or a repeater: fields of its own or a fieldset. */
	interface Props {
		builder: Builder;
		card: Card;
		oninsert: () => void;
	}
	let { builder, card, oninsert }: Props = $props();
	const { mayEdit, file } = $derived(builder);
	const field = $derived(card.field);
	const source = $derived(builder.fieldsetOf(card));
	const own = $derived(field.fields ?? []);
	const error = $derived(builder.errorOf(field.handle, 'fieldset'));
	const paths = $derived(
		pathsIn([field], (handle) => fieldsetIn(file.fieldsets, handle)).map((path) =>
			[...builder.place, path].join('.'),
		),
	);
	let detaching = $state(false);
	let usage = $state(false);
</script>

{#if error}<Alert>{error}</Alert>{/if}
{#if field.fieldset !== undefined}
	<section id="linked-fieldset" tabindex="-1" aria-labelledby="linked-title" class="border p-3">
		<div class="flex items-center gap-2">
			<LinkIcon class="size-4 shrink-0" aria-hidden="true" />
			<h3 id="linked-title" class="min-w-0 flex-1 truncate font-medium">
				{source?.title ?? field.fieldset}
			</h3>
			<span class="text-xs text-muted-foreground">Linked</span>
		</div>
		{#if source}
			<ul class="mt-2 max-h-48 overflow-y-auto border-t pt-2">
				{#each source.fields as one (one.handle)}
					<li class="flex min-h-7 items-center justify-between gap-3">
						<span class="truncate">{labelOf(one)}</span>
						<span class="text-xs text-muted-foreground">
							{isNested(one) && one.fieldset !== undefined
								? 'Linked'
								: (infoOf(one.type)?.label ?? one.type)}
						</span>
					</li>
				{:else}
					<li class="text-muted-foreground">No fields yet.</li>
				{/each}
			</ul>
		{:else}
			<p class="mt-2 text-danger-text">There is no such fieldset, or its file has mistakes.</p>
		{/if}
		<div class="mt-3 flex flex-wrap gap-2">
			<Button variant="outline" size="sm" href={builderPath('fieldsets', field.fieldset)}>
				Edit source
			</Button>
			<Button variant="outline" size="sm" onclick={() => (usage = true)}>View usage</Button>
			{#if mayEdit}
				<Button variant="outline" size="sm" disabled={!source} onclick={() => (detaching = true)}>
					Detach
				</Button>
			{/if}
		</div>
	</section>
{:else}
	<InspectorRow
		id="edit-fields"
		icon={field.type === 'repeater' ? Layers : Folder}
		label={mayEdit ? 'Edit fields' : 'Open fields'}
		value={count(own.length, 'field')}
		onclick={() => builder.enter(card)}
	/>
	{#if mayEdit && own.length === 0}
		<Button variant="outline" class="self-start" onclick={oninsert}>Insert fieldset</Button>
	{/if}
{/if}

{#if usage && field.fieldset !== undefined}
	<FieldsetUsage bind:open={usage} handle={field.fieldset} />
{/if}
{#if detaching}
	<Dialog
		bind:open={detaching}
		title="Detach {labelOf(field)}"
		description="Later changes of {source?.title} will not reach these fields."
		onCloseAutoFocus={(event) => {
			// After detaching, the focus is on the fields.
			if (field.fieldset === undefined) event.preventDefault();
		}}
	>
		<div class="flex flex-col gap-4">
			<Alert variant="info">
				{paths.length === 1
					? 'The path and its values are preserved.'
					: `All ${paths.length} paths and values are preserved.`}
			</Alert>
			<FieldPaths {paths} />
		</div>
		{#snippet footer()}
			<Button variant="outline" onclick={() => (detaching = false)}>Cancel</Button>
			<Button
				onclick={() => {
					detaching = false;
					builder.detach(card);
				}}
			>
				Detach
			</Button>
		{/snippet}
	</Dialog>
{/if}
