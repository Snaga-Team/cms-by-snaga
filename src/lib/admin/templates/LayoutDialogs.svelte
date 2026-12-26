<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Layers from '@lucide/svelte/icons/layers';
	import Palette from '@lucide/svelte/icons/palette';
	import { labelOfNode } from '../../composition.ts';
	import { labelOfProperty } from '../../style-properties.ts';
	import { showValue } from '../../merge.ts';
	import { localeName } from '../content/draft-form.svelte.ts';
	import type { EditorField } from '../visual/elements.ts';
	import { count } from '../format.ts';
	import type { Structure } from '../visual/structure.svelte.ts';
	import type { PageForm } from './template-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';

	/** A translation leaves the layout of the origin, or comes back to it. */
	interface Props {
		form: PageForm;
		structure: Structure;
		originLocale: string;
	}
	let { form, structure, originLocale }: Props = $props();
	const name = $derived(localeName(form.locale));
	let isReviewing = $state(false);
	const wordsOf = (field: EditorField, prop: string) =>
		Object.values(field.components)
			.flatMap(({ fields }) => fields)
			.find(({ handle }) => handle === prop)?.label ?? prop;
</script>

{#if structure.customizing}
	{const field = $derived(structure.customizing)}
	<Dialog
		bind:open={() => true, (open) => !open && (structure.customizing = undefined)}
		title="Customize {name} layout"
		class="max-w-96"
	>
		<div class="flex flex-col gap-4">
			<Alert variant="warning">
				This layout follows {form.originName}. Editing the structure requires a separate {name} layout.
			</Alert>
			<ul class="flex flex-col gap-3 font-medium">
				{#each ['Keep all existing translations', 'Keep bindings and classes'] as line (line)}
					<li class="flex items-center gap-2">
						<Check class="size-4 shrink-0" aria-hidden="true" />
						{line}
					</li>
				{/each}
			</ul>
			<p class="text-muted-foreground">
				Future structural edits in {form.originName} will no longer carry over.
			</p>
		</div>
		{#snippet footer()}
			<Button data-autofocus onclick={() => structure.customize(field)}>Customize</Button>
			<Button variant="outline" href="?locale={originLocale}">Edit original</Button>
		{/snippet}
	</Dialog>
{/if}

{#if structure.restoring}
	{const field = $derived(structure.restoring)}
	{const found = $derived(structure.restoringOf(field))}
	{const lines = $derived([
		...found.local.map((node) => `Only in ${name}: ${labelOfNode(field.components, node)}`),
		...found.missing.map(
			(node) => `Only in ${form.originName}: ${labelOfNode(field.components, node)}`,
		),
		...found.moved.map((node) => `In another place: ${labelOfNode(field.components, node)}`),
		...found.changed.map(
			(node) => `Other classes, bindings or name: ${labelOfNode(field.components, node)}`,
		),
		...found.styles.map(
			({ node, entry }) =>
				`${labelOfNode(field.components, node)} · ${labelOfProperty(entry.property)}: ${showValue(entry.value, form.names)}`,
		),
		...found.unmatched.map(
			({ prop, value }) => `Kept: ${wordsOf(field, prop)}: ${showValue(value, form.names)}`,
		),
	])}
	<Dialog
		bind:open={
			() => true,
			(open) => {
				if (open) return;
				structure.restoring = undefined;
				isReviewing = false;
			}
		}
		title="Restore inherited layout"
		class="max-w-96"
	>
		<div class="flex flex-col gap-4">
			<ul class="flex flex-col gap-3 font-medium">
				<li class="flex items-center gap-2">
					<Layers class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					{count(found.local.length, 'local component')}
				</li>
				<li class="flex items-center gap-2">
					<Palette class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					{count(found.styles.length, 'style override')}
				</li>
			</ul>
			<p class="text-muted-foreground">
				They go away, and every element takes its place from {form.originName}. Undo brings the
				layout back while the page is open.
			</p>
			{#if found.unmatched.length > 0}
				<Alert variant="warning">
					{count(found.unmatched.length, 'translated text')}
					{found.unmatched.length === 1
						? 'has no match. It will stay available for recovery.'
						: 'have no match. They will stay available for recovery.'}
				</Alert>
			{/if}
			{#if lines.length > 0}
				<Button
					variant="outline"
					class="self-start"
					aria-expanded={isReviewing}
					aria-controls="layout-differences"
					onclick={() => (isReviewing = !isReviewing)}
				>
					{isReviewing ? 'Hide differences' : 'Review differences'}
				</Button>
			{/if}
			<!-- A scrolled box has to work from the keyboard. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<ul
				id="layout-differences"
				hidden={!isReviewing}
				tabindex="0"
				class="max-h-60 overflow-y-auto border p-3"
			>
				{#each lines as line, index (index)}<li class="py-1 wrap-anywhere">{line}</li>{/each}
			</ul>
		</div>
		{#snippet footer()}
			<Button variant="outline" onclick={() => (structure.restoring = undefined)}>Cancel</Button>
			<Button
				data-autofocus
				onclick={() => {
					isReviewing = false;
					structure.restore(field);
				}}
			>
				Restore layout
			</Button>
		{/snippet}
	</Dialog>
{/if}
