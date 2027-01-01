<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import type {
		ImportView,
		LogStep,
		LogType,
		ReportLog,
	} from '../../server/import/import-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { useFilters } from '../filters.svelte.ts';
	import { formatMoment } from '../format.ts';
	import Button from '../ui/Button.svelte';
	import CodeBlock from '../ui/CodeBlock.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import TableToolbar from '../ui/TableToolbar.svelte';

	/** `changed`: another value means that there may be new lines. */
	let { view, changed }: { view: ImportView; changed: unknown } = $props();

	const filters = useFilters(['search', 'type', 'step']);
	let result = $state.raw<ApiResult<ReportLog>>();
	let busy = $state(false);
	let latest = 0;

	async function load(query = filters.query) {
		const request = ++latest;
		busy = true;
		const next = await api('GET', `import/${view.id}/log?${query}`);
		if (request !== latest) return;
		result = next;
		busy = false;
	}
	$effect(() => {
		void changed;
		void load(filters.query);
	});
	const list = $derived(result?.ok ? result.data : undefined);

	const types: Record<LogType, string> = { info: 'Info', warning: 'Warning', error: 'Error' };
	const steps: Record<LogStep, string> = {
		start: 'Start',
		structure: 'Collections and taxonomies',
		terms: 'Terms',
		files: 'Files',
		entries: 'Entries',
		redirects: 'Redirects',
		finish: 'Finish',
		publish: 'Publish',
		undo: 'Undo',
	};
	const text = $derived(
		(list?.rows ?? [])
			.map(({ time, step, type, message }) =>
				[formatMoment(time), type.toUpperCase().padEnd(7), steps[step], message].join('  '),
			)
			.join('\n'),
	);
	const optionsOf = (names: Record<string, string>) =>
		Object.entries(names).map(([value, label]) => ({ value, label }));
</script>

<TableToolbar search={filters.typed} placeholder="Search log…" onsearch={filters.search}>
	<Select
		class="w-35!"
		aria-label="Type"
		placeholder="All types"
		emptyLabel="All types"
		value={filters.get('type')}
		options={optionsOf(types)}
		onchange={(type) => void filters.show({ type })}
	/>
	<Select
		class="w-35!"
		aria-label="Step"
		placeholder="All steps"
		emptyLabel="All steps"
		value={filters.get('step')}
		options={optionsOf(steps)}
		onchange={(step) => void filters.show({ step })}
	/>
	<Button variant="outline" class="sm:ml-auto" href="/admin/api/import/{view.id}/log-file" download>
		<Download aria-hidden="true" />
		Download log
	</Button>
</TableToolbar>

<div aria-busy={busy}>
	{#if result?.ok === false}
		<TableState
			title="The log could not be loaded"
			message={result.message}
			onretry={() => void load()}
		/>
	{:else if !list}
		<Skeleton class="h-24 w-full" />
	{:else if list.rows.length === 0}
		<div class="flex flex-wrap items-center gap-3 border bg-secondary p-3">
			<p class="text-muted-foreground" role="status">Nothing was logged with these filters.</p>
			{#if filters.active}
				<Button variant="outline" size="sm" onclick={filters.clear}>Clear filters</Button>
			{/if}
		</div>
	{:else}
		<CodeBlock name="Log" {text} plain />
	{/if}
</div>
