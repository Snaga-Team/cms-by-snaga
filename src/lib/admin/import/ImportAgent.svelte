<script lang="ts">
	import Button from '../ui/Button.svelte';
	import { copyPrompt } from './agent-text.ts';

	/** The text for an AI agent, as the server made it. */
	let { text }: { text: string } = $props();
</script>

<section aria-labelledby="import-agent" class="mt-8">
	<h2 id="import-agent" class="font-medium">Design with an AI agent</h2>
	<p class="mt-1 mb-3 text-muted-foreground">
		The look of the old site does not move. Copy this text to an AI agent, such as Claude Code or
		Codex. Do not give it the export file: it has the emails of the authors, comments and closed
		entries. A person checks the result.
	</p>
	<Button variant="outline" onclick={() => copyPrompt(text)}>Copy prompt for an AI agent</Button>
	<pre
		class="mt-3 border bg-card p-4 font-mono text-sm break-words whitespace-pre-wrap text-card-foreground">{text}</pre>
</section>
