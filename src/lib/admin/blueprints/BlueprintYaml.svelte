<script lang="ts">
	import Copy from '@lucide/svelte/icons/copy';
	import Download from '@lucide/svelte/icons/download';
	import { toast } from 'svelte-sonner';
	import type { BlueprintDraft } from '../../blueprint-draft.ts';
	import type { BlueprintCheck } from '../../server/blueprints/blueprint-types.ts';
	import type { Move } from '../../server/blueprints/schema-changes.ts';
	import { api, type ApiResult } from '../api.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import Tabs from '../ui/Tabs.svelte';
	import { initially } from '../initially.ts';

	/** The file as it is and as Save would write it. */
	interface Props {
		open: boolean;
		/** Path of the file from the folder of the site. */
		file: string;
		saved: string;
		/** Undefined without edits: only the saved file is shown. */
		working?:
			{ path: `blueprints/${string}/${string}`; draft: BlueprintDraft; moves: Move[] } | undefined;
	}
	let { open = $bindable(), file, saved, working }: Props = $props();

	// The parent makes a new dialog for every opening.
	let tab = $state(initially(() => (working ? 'working' : 'saved')));
	let result = $state.raw<ApiResult<BlueprintCheck>>();
	async function load() {
		if (!working) return;
		result = undefined;
		const { path, draft, moves } = working;
		result = await api('POST', `${path}/check`, { draft, moves });
	}
	void load();
	const text = $derived(tab === 'saved' ? saved : result?.ok ? result.data.yaml : undefined);

	async function copy() {
		try {
			await navigator.clipboard.writeText(text ?? '');
			toast.success('YAML copied');
		} catch {
			toast.error('The browser did not allow copying');
		}
	}
	function download() {
		const url = URL.createObjectURL(new Blob([text ?? ''], { type: 'application/yaml' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = file.split('/').at(-1)!;
		link.click();
		URL.revokeObjectURL(url);
	}
</script>

{#snippet code()}
	{#if tab === 'working' && result && !result.ok}
		<Alert title="Unable to show the working copy">
			<p>{result.message}</p>
			<Button variant="outline" size="sm" class="mt-2" onclick={load}>Retry</Button>
		</Alert>
	{:else if text === undefined}
		<Skeleton class="h-40 w-full" />
	{:else if text === ''}
		<p class="text-muted-foreground">There is no file yet. The first save creates it.</p>
	{:else}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<pre
			tabindex="0"
			aria-label={file}
			class="max-h-[55dvh] overflow-auto border bg-secondary p-3 font-mono text-xs">{text}</pre>
	{/if}
{/snippet}

<Dialog bind:open title="YAML" description={file} class="max-w-180">
	{#if working}
		<Tabs
			label="Version"
			value={tab}
			tabs={[
				{ value: 'working', label: 'Working copy' },
				{ value: 'saved', label: 'Saved' },
			]}
			onchange={(value) => (tab = value)}
		>
			{@render code()}
		</Tabs>
	{:else}
		{@render code()}
	{/if}
	{#snippet footer()}
		<Button variant="outline" onclick={copy} disabled={!text}>
			<Copy aria-hidden="true" />
			Copy
		</Button>
		<Button variant="outline" onclick={download} disabled={!text}>
			<Download aria-hidden="true" />
			Download
		</Button>
		<Button onclick={() => (open = false)}>Close</Button>
	{/snippet}
</Dialog>
