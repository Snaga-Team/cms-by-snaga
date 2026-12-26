<script lang="ts">
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import { api } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import Button from '../ui/Button.svelte';

	/** The open page: moving to another one is a good moment to look again. */
	let { path }: { path: string } = $props();

	/** Undefined: Git is not ready, and the section says why. */
	let ahead = $state<number>();
	let latest = 0;
	async function load() {
		const id = ++latest;
		const result = await api('GET', 'git/ahead');
		if (id === latest && result.ok) ahead = result.data.ahead;
	}
	$effect(() => {
		if (path !== undefined && changes.git >= 0) void load();
	});
</script>

{#if ahead !== undefined}
	<Button variant="outline" size="sm" href="/admin/git" class="mr-2 max-sm:hidden">
		<GitBranch aria-hidden="true" />
		{ahead} unpushed
	</Button>
{/if}
