<script lang="ts">
	import type { SignedInData } from '../../server/handle.ts';
	import type { LeaseView, TemplateView } from '../../server/templates/templates-types.ts';
	import { isDemo } from '../demo.ts';
	import { api, type ApiResult } from '../api.ts';
	import { layoutKinds, type LayoutArea } from './layout-kinds.ts';
	import Shell from '../Shell.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import NotFound from '../NotFound.svelte';
	import TemplateEditor from './TemplateEditor.svelte';
	import { initially } from '../initially.ts';

	/** The parent makes a new one for another template, section or variant. */
	interface Props {
		data: SignedInData;
		area: LayoutArea;
		handle: string;
		variant: string;
	}
	let { data, area, handle, variant }: Props = $props();
	const kind = $derived(layoutKinds[area]);
	const path = initially(
		() => `${area}/${handle}/variants/${encodeURIComponent(variant)}` as const,
	);
	let result = $state.raw<ApiResult<{ view: TemplateView; lease: LeaseView | undefined }>>();

	async function load() {
		result = undefined;
		// Whoever opens it first edits it, but nobody edits a demo.
		const lease = isDemo()
			? undefined
			: await api('POST', `${area}/${handle}/lease`, { action: 'hold' });
		const view = await api('GET', path);
		if (!view.ok) result = view;
		// 403: this person never edits it.
		else if (lease && !lease.ok && lease.status !== 403) result = lease;
		else result = { ...view, data: { view: view.data, lease: lease?.ok ? lease.data : undefined } };
	}
	void load();
</script>

{#if result?.ok}
	<TemplateEditor {...result.data} {area} {path} user={data.user.id} />
{:else}
	<Shell {data}>
		{#if !result}
			<div class="flex flex-col gap-6" role="status" aria-label="Loading the {kind.thing}">
				<Skeleton class="h-10 w-60" />
				<Skeleton class="h-80 w-full" />
			</div>
		{:else if result.status === 404}
			<NotFound thing={kind.title} />
		{:else}
			<TableState title="Unable to load the {kind.thing}" message={result.message} onretry={load} />
		{/if}
	</Shell>
{/if}
