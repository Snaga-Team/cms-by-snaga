<script lang="ts">
	import type { EditorView } from './editor-view.svelte.ts';

	let { frame }: { frame: EditorView } = $props();
</script>

<div
	role="group"
	aria-label="View"
	class={['ml-auto flex h-9 bg-muted p-1 max-lg:hidden', frame.menu.opened && 'invisible']}
>
	{#each frame.modes as [value, label] (value)}
		<button
			type="button"
			aria-pressed={frame.mode === value}
			onclick={() => frame.setView(value)}
			class="w-17 cursor-pointer text-muted-foreground hover:text-foreground aria-pressed:bg-background aria-pressed:font-medium aria-pressed:text-foreground"
		>
			{label}
		</button>
	{/each}
</div>
