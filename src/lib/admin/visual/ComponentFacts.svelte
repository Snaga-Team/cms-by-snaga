<script lang="ts">
	import type { ComponentInfo } from '../../composition.ts';
	import { infoOf } from '../../field-types.ts';
	import type { Field } from '../../server/blueprints/blueprint-schema.ts';
	import { isStructure } from '../../structure.ts';
	import { count } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';

	/** What a component takes: its fields, slots and parts. */
	interface Props {
		info: ComponentInfo;
		/** Label of a component. */
		nameOf: (component: string) => string;
	}
	let { info, nameOf }: Props = $props();

	/** Fields inside of a group or a row stand under it with its name. */
	const rowsOf = (
		fields: Field[],
		around = '',
		path = '',
	): { field: Field; name: string; path: string }[] =>
		fields.flatMap((field) => {
			const row = { field, name: around + field.label, path: path + field.handle };
			return isStructure(field)
				? [row, ...rowsOf(field.fields, `${row.name} / `, `${row.path}.`)]
				: [row];
		});
	const rows = $derived(rowsOf(info.fields));
	const slots = $derived(Object.entries(info.slots));
	const parts = $derived(Object.entries(info.styles));
	const limits = ({ min, max }: { min?: number | undefined; max?: number | undefined }) =>
		[min && `at least ${count(min, 'element')}`, max && `at most ${count(max, 'element')}`]
			.filter(Boolean)
			.join(', ');
</script>

{#snippet item(name: string, handle: string, text: string)}
	<li class="border-t py-2 first:border-t-0">
		<div class="flex flex-wrap items-baseline justify-between gap-x-3">
			<span class="font-medium wrap-anywhere">{name}</span>
			<code class="text-xs text-muted-foreground">{handle}</code>
		</div>
		{#if text}<p class="text-muted-foreground">{text}</p>{/if}
	</li>
{/snippet}

<Card as="section" padding={4} aria-labelledby="demo-facts" class="flex flex-col gap-4">
	<h2 id="demo-facts" class="text-lg font-semibold">What it takes</h2>
	{#if info.parents}
		<p>Stands only inside {info.parents.map(nameOf).join(', ')}.</p>
	{/if}
	<section>
		<Caption as="h3" class="mb-1">Fields</Caption>
		<ul>
			{#each rows as { field, name, path } (path)}
				{@render item(
					name,
					path,
					[
						infoOf(field.type)?.label ?? field.type,
						field.required && 'required',
						field.instructions,
					]
						.filter(Boolean)
						.join(' · '),
				)}
			{:else}<li class="text-muted-foreground">None</li>{/each}
		</ul>
	</section>
	<section>
		<Caption as="h3" class="mb-1">Slots</Caption>
		<ul>
			{#each slots as [handle, slot] (handle)}
				{@render item(
					slot.label,
					handle,
					[slot.accepts ? slot.accepts.map(nameOf).join(', ') : 'Any element', limits(slot)]
						.filter(Boolean)
						.join(' · '),
				)}
			{:else}<li class="text-muted-foreground">None</li>{/each}
		</ul>
	</section>
	<section>
		<Caption as="h3" class="mb-1">Parts with styles</Caption>
		<ul>
			{#each parts as [handle, label] (handle)}
				{@render item(label, handle, '')}
			{:else}<li class="text-muted-foreground">None</li>{/each}
		</ul>
	</section>
</Card>
