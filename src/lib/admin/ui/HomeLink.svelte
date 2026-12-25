<script lang="ts">
	import { page } from '$app/state';
	import type { ClassValue } from 'svelte/elements';
	import type { AdminData } from '../../server/handle.ts';
	import Logo from './Logo.svelte';

	let { class: className }: { class?: ClassValue } = $props();
	const data = $derived(page.data as AdminData);
</script>

<a
	href="/admin"
	class={['shrink-0', className]}
	aria-label="{data.logo ? data.siteName : 'Snaga CMS'}, dashboard"
>
	<Logo />
</a>
