<script lang="ts">
	import type { SchemaView } from '../../server/seo/schema-sources-types.ts';
	import type { SchemaMap, SchemaSource } from '../../server/seo/structured-data-types.ts';
	import { schemaKey } from './schema-map.ts';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';

	/** Properties of a schema, each with the field that gives its value. */
	interface Props {
		/** Name of the schema in errors: `organization`. */
		area: string;
		schema: SchemaView;
		map: SchemaMap;
		sources: readonly SchemaSource[];
		errors: Readonly<Record<string, string>>;
		readonly: boolean;
		onset: (property: string, source: string) => void;
	}
	let { area, schema, map, sources, errors, readonly, onset }: Props = $props();
</script>

{#each schema.properties as { name, label, kind, isRequired } (name)}
	{const key = $derived(schemaKey(area, name))}
	{const options = $derived(sources.filter(({ kinds }) => kinds.includes(kind)))}
	<Field
		id="seo-{key.replace(/[./]/g, '-')}"
		{label}
		required={isRequired}
		error={errors[key]}
		hint={options.length === 0 && !map[name] ? 'There is no field for it yet.' : undefined}
	>
		{#snippet children(control)}
			<Select
				{...control}
				bind:value={() => map[name] ?? '', (source) => onset(name, source)}
				{options}
				placeholder="Choose field"
				emptyLabel="Not connected"
				disabled={readonly}
			/>
		{/snippet}
	</Field>
{/each}
