<script lang="ts">
	import Copy from '@lucide/svelte/icons/copy';
	import Download from '@lucide/svelte/icons/download';
	import Button from '../ui/Button.svelte';

	let { codes }: { codes: string[] } = $props();
	let copied = $state('');

	const text = $derived(
		`Snaga CMS recovery codes for ${location.host}\nEach code works once.\n\n${codes.join('\n')}\n`,
	);
	async function copy() {
		copied = await navigator.clipboard.writeText(text).then(
			() => 'Copied',
			() => 'Copying failed. Select the codes and copy them.',
		);
	}
	function download() {
		const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = 'snaga-recovery-codes.txt';
		link.click();
		URL.revokeObjectURL(url);
	}
</script>

<div class="flex flex-col gap-4">
	<ol class="grid grid-cols-2 border-t border-l font-mono" aria-label="Recovery codes">
		{#each codes as code, index (code)}
			<li class="flex gap-3 border-r border-b px-3 py-2">
				<span class="text-muted-foreground" aria-hidden="true">
					{String(index + 1).padStart(2, '0')}
				</span>
				<span class="uppercase">{code}</span>
			</li>
		{/each}
	</ol>
	<div class="grid grid-cols-2 gap-3">
		<Button variant="outline" onclick={download}>
			<Download aria-hidden="true" />
			Download .txt
		</Button>
		<Button variant="outline" onclick={copy}>
			<Copy aria-hidden="true" />
			Copy
		</Button>
	</div>
	<p class="text-muted-foreground empty:hidden" role="status">{copied}</p>
</div>
