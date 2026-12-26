<script lang="ts">
	import Redo2 from '@lucide/svelte/icons/redo-2';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import type { PageForm } from '../templates/template-form.svelte.ts';
	import Button from '../ui/Button.svelte';

	let { form }: { form: PageForm } = $props();
</script>

<div class="flex max-sm:hidden">
	<Button
		variant="ghost"
		size="icon"
		aria-label="Undo"
		title="Undo"
		disabled={!form.canUndo}
		onclick={form.undo}
	>
		<Undo2 aria-hidden="true" />
	</Button>
	<Button
		variant="ghost"
		size="icon"
		aria-label="Redo"
		title="Redo"
		disabled={!form.canRedo}
		onclick={form.redo}
	>
		<Redo2 aria-hidden="true" />
	</Button>
</div>
