<script lang="ts">
	import type { Snippet } from 'svelte';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import type { ImportRow } from '../../server/import/import-types.ts';
	import Button from '../ui/Button.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Steps from '../ui/Steps.svelte';
	import { stepsOf, type ImportStepId, type StepLinks } from './import-steps.ts';

	/** One step of an import: where it stands in the way, its content, and the way back and on. */
	interface Props {
		source: ImportRow['source'];
		step: ImportStepId;
		/** Other steps that can be opened from here. */
		links?: StepLinks;
		title: string;
		note?: string | undefined;
		/** Rare actions, such as Delete. */
		actions?: Snippet | undefined;
		/** The previous step. Without it the way back is to the list of imports. */
		back?: { href: string; label: string } | undefined;
		/** The main action, last on the screen. */
		next?: Snippet | undefined;
		children: Snippet;
	}
	let {
		source,
		step,
		links,
		title,
		note,
		actions,
		back = { href: '/admin/import', label: 'All imports' },
		next,
		children,
	}: Props = $props();
</script>

<div data-full-height class="flex grow flex-col">
	<div class="mx-auto w-full max-w-400 grow">
		<Steps label="Steps of the import" steps={stepsOf(source, step, links)} />
		<PageHeader
			{title}
			{note}
			context={source === 'csv' ? 'Import from a CSV file' : 'Import from WordPress'}
			back="/admin/import"
			children={actions}
		/>
		{@render children()}
	</div>
	<!-- It stands at the bottom of the screen on every step, and long lists scroll behind it. -->
	<div
		class="sticky -bottom-6 z-10 -mx-6 mt-8 -mb-6 border-t bg-page px-6 py-4 lg:-bottom-10 lg:-mx-10 lg:-mb-10 lg:px-10"
	>
		<nav
			aria-label="Way through the import"
			class="mx-auto flex max-w-400 flex-wrap items-center justify-between gap-2"
		>
			<Button variant="outline" size="lg" href={back.href}>
				<ArrowLeft aria-hidden="true" />
				{back.label}
			</Button>
			{#if next}<div class="ml-auto flex flex-wrap gap-2">{@render next()}</div>{/if}
		</nav>
	</div>
</div>
