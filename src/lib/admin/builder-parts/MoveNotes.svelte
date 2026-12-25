<script lang="ts">
	/** How to move a card, and where it is now, for people who do not see the mark. */
	let { spoken }: { spoken: string } = $props();
</script>

<p id="move-help" class="sr-only">Press Enter to pick the field up, then move it with arrows.</p>
<p class="sr-only" aria-live="assertive">{spoken}</p>
