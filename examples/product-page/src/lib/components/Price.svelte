<script lang="ts">
	import { page } from '$app/state';

	/** Described in `snaga.config.ts`. */
	interface Props {
		amount?: number;
		styles: { root?: string };
	}
	let { amount, styles }: Props = $props();

	const format = $derived(
		new Intl.NumberFormat(page.data.locale, { style: 'currency', currency: 'EUR' }),
	);
</script>

{#if amount !== undefined}<p class={styles.root}>{format.format(amount)}</p>{/if}
