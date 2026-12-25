<script lang="ts">
	import { testPage, type CustomScript } from '../../scripts.ts';
	import { consentLabels } from './script-labels.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';

	/** Runs one script, as it is in the draft, on an empty page that cannot reach the CMS. */
	let { open = $bindable(), script }: { open: boolean; script: CustomScript } = $props();
	const MOST = 20;
	let approved = $state(false);
	let messages = $state.raw<string[]>([]);
	/** The script is in the frame. Before that only the empty page is. */
	let isSent = false;
	let isLoaded = $state(false);
	let frame = $state<HTMLIFrameElement>();
	const runs = $derived(approved || script.consent === 'essential');

	/** The page is not trusted: only a text of it is shown. */
	function hear({ source, data }: MessageEvent) {
		if (!frame?.contentWindow || source !== frame.contentWindow) return;
		if (data?.snagaTestReady === true && !isSent) {
			isSent = true;
			// The page has no origin of its own to name.
			frame.contentWindow.postMessage({ snagaPage: testPage(script) }, '*');
			return;
		}
		if (typeof data?.snagaTest !== 'string') return;
		if (messages.length < MOST) messages = [...messages, data.snagaTest];
	}
</script>

<svelte:window onmessage={hear} />

<Dialog
	bind:open
	title="Test preview: {script.name || 'New script'}"
	description="Only this script runs here, on an empty page without cookies, storage or access to the CMS."
	class="max-w-200"
>
	<div class="flex flex-col gap-4">
		{#if runs}
			<iframe
				bind:this={frame}
				title="Isolated page with the script"
				sandbox="allow-scripts"
				referrerpolicy="no-referrer"
				src="/admin/api/settings/script-test"
				onload={() => (isLoaded = isSent)}
				class="h-80 w-full border bg-white"
			></iframe>
			<div role="status">
				{#if messages.length > 0}
					<Alert variant="warning" title="The script reports errors">
						<ul class="font-mono text-xs wrap-anywhere">
							{#each messages as message, index (index)}<li>{message}</li>{/each}
						</ul>
						<p class="mt-2">
							What needs cookies or storage fails here and can still work on the site.
						</p>
					</Alert>
				{:else if isLoaded}
					<Alert variant="success" title="The page has loaded">No errors so far.</Alert>
				{/if}
			</div>
		{:else}
			<Alert variant="info" title="Waiting for consent">
				The script needs consent for {consentLabels[script.consent]}, as on the site. Nothing is
				loaded yet.
			</Alert>
		{/if}
	</div>
	{#snippet footer()}
		{#if !runs}<Button onclick={() => (approved = true)}>Give consent</Button>{/if}
		<Button variant="outline" onclick={() => (open = false)}>Close</Button>
	{/snippet}
</Dialog>
