<script lang="ts">
	import { elementOf } from './elements.ts';
	import { count } from '../format.ts';
	import type { PageForm } from '../templates/template-form.svelte.ts';
	import type { Structure } from './structure.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Switch from '../ui/Switch.svelte';
	import MapProperties from './MapProperties.svelte';
	import MoveElement from './MoveElement.svelte';

	/** What asks before the structure of a page changes. */
	let { form, structure, title }: { form: PageForm; structure: Structure; title: string } =
		$props();
	const { removal } = $derived(structure);
	const moving = $derived(elementOf(form, structure.moving));
	const mapping = $derived(elementOf(form, structure.mapping));
	const locking = $derived(elementOf(form, structure.locking));
</script>

{#if removal}
	{const { label } = $derived(removal.element)}
	<Dialog
		bind:open={() => true, (open) => !open && (structure.removal = undefined)}
		title="Delete {label}?"
		class="max-w-96"
	>
		<div class="flex flex-col gap-3">
			{#if removal.busy.length > 0}
				<Alert variant="warning">
					{#each removal.busy as line, index (index)}<p>{line}</p>{/each}
				</Alert>
			{/if}
			{#if removal.nested > 0}<p>{count(removal.nested, 'nested element')}</p>{/if}
			{#if removal.translated > 0}<p>{count(removal.translated, 'translated field')}</p>{/if}
			<p class="text-muted-foreground">Undo brings all of it back while the page is open.</p>
		</div>
		{#snippet footer()}
			<Button variant="outline" onclick={() => (structure.removal = undefined)}>Cancel</Button>
			<Button
				variant="destructive"
				data-autofocus
				onclick={() => {
					structure.finishRemoval(removal);
				}}
			>
				Delete {label}
			</Button>
		{/snippet}
	</Dialog>
{/if}

{#if moving}
	<MoveElement {form} {structure} {title} element={moving} />
{/if}

{#if mapping}
	{#key mapping.path}<MapProperties {form} {structure} element={mapping} />{/key}
{/if}

{#if locking}
	{const { path, node, label } = $derived(locking)}
	<Dialog
		bind:open={() => true, (open) => !open && (structure.locking = undefined)}
		title="Lock {label}"
		class="max-w-96"
	>
		<div class="flex flex-col gap-4">
			<label class="flex items-start justify-between gap-4">
				<span>
					<span class="block font-medium">Personal lock</span>
					<span class="text-muted-foreground">Protects the layer from your own changes.</span>
				</span>
				<Switch
					aria-label="Personal lock"
					checked={structure.guarded.has(path)}
					onCheckedChange={() => structure.toggleGuard(path)}
				/>
			</label>
			<label class="flex items-start justify-between gap-4">
				<span>
					<span class="block font-medium">Lock structure</span>
					<span class="text-muted-foreground">
						Nobody can move or delete the layer or what is inside.
					</span>
				</span>
				<Switch
					aria-label="Lock structure"
					checked={node.locked === true}
					onCheckedChange={(on) => structure.lock(path, on)}
				/>
			</label>
			<Alert variant="info">Content inside a locked layer can still be edited.</Alert>
		</div>
		{#snippet footer()}
			<Button onclick={() => (structure.locking = undefined)}>Done</Button>
		{/snippet}
	</Dialog>
{/if}
