<script lang="ts">
	import { onMount } from 'svelte';
	import { PREVIEW_MARK } from './messages.ts';

	/**
	 * For the layout of the site. Connects the page with the editor around it. Everyone else gets
	 * only these lines.
	 */
	onMount(() => {
		if (parent === window || !document.documentElement.hasAttribute(PREVIEW_MARK)) return;
		let stop: (() => void) | undefined;
		let isGone = false;
		void import('./page.ts').then(({ connect }) => {
			if (!isGone) stop = connect(parent);
		});
		return () => {
			isGone = true;
			stop?.();
		};
	});
</script>
