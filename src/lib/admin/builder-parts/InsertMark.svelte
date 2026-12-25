<script lang="ts">
	/** Where the moved cards would land. `before` is the name of the next one, absent at the end. */
	let { before }: { before?: string | undefined } = $props();
</script>

<li
	data-mark
	aria-hidden="true"
	class="col-span-12 flex h-10 items-center justify-center border border-dashed border-primary bg-secondary font-mono text-xs uppercase"
>
	{before === undefined ? 'Insert here' : `Insert before ${before}`}
</li>
