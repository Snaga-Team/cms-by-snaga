<script lang="ts">
	import { getContext, type Snippet } from 'svelte';
	import { GROUP } from './Accordion.svelte';

	/** Described in `snaga.config.ts`. */
	interface Props {
		title?: string;
		open?: boolean;
		/** The answer: any elements of the editor. */
		children: Snippet;
		styles: { root?: string; title?: string; content?: string };
		/** The page is in the visual editor, and a click chooses an element. */
		editing: boolean;
	}
	let { title, open = false, children, styles, editing }: Props = $props();

	const group = getContext<(() => string | undefined) | undefined>(GROUP);
</script>

<!-- The browser opens and closes it: it works without JavaScript and from the keyboard. A space
     typed into the title in the editor would press the summary, so the text has a span. -->
<details class={[styles.root, { editing }]} name={group?.()} {open}>
	<summary class={styles.title}><span>{title}</span></summary>
	<div class={['content', styles.content]}>{@render children()}</div>
</details>

<style>
	details {
		border-bottom: 1px solid var(--snaga-ink);
	}
	summary {
		padding-block: var(--snaga-gap);
		font-weight: 600;
		cursor: pointer;
	}
	.content {
		padding-bottom: var(--snaga-gap);
	}
	.content > :global(:first-child) {
		margin-top: 0;
	}
	/* Without it nobody could choose what a closed answer has inside. */
	.editing::details-content {
		content-visibility: visible;
		block-size: auto;
	}
</style>
