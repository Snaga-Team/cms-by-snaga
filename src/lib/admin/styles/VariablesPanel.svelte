<script lang="ts">
	import Lock from '@lucide/svelte/icons/lock';
	import type { StyleLibrary } from '../../server/styles/styles-types.ts';
	import { breakpoints } from '../../styles.ts';
	import { policies, variableGroups, type VariableGroup } from '../../theme.ts';
	import type { SharedStyles } from './shared-styles.svelte.ts';
	import Button from '../ui/Button.svelte';
	import SearchInput from '../ui/SearchInput.svelte';
	import VariableValue from './VariableValue.svelte';

	/** Variables of the theme of the site. The CMS has a look of its own. */
	let { shared, library }: { shared: SharedStyles; library: StyleLibrary } = $props();

	let search = $state('');
	const words = $derived(search.trim().toLowerCase());
	const groups = $derived(
		variableGroups.flatMap((group) => {
			const variables = [...shared.variables.values()].filter(
				(one) => one.group === group.handle && one.title.toLowerCase().includes(words),
			);
			return words && variables.length === 0 ? [] : [{ ...group, variables }];
		}),
	);
	const policyOf = (group: VariableGroup) =>
		policies.find(({ handle }) => handle === library.policies[group])!;
</script>

<section
	class="flex min-h-0 flex-col border-r bg-card text-card-foreground"
	aria-labelledby="variables"
>
	<div class="flex min-h-13 shrink-0 items-center justify-between gap-2 border-b px-4">
		<h2 id="variables" class="text-base font-bold">Site variables</h2>
		<Button variant="ghost" size="sm" href="/admin/theme">Open Theme</Button>
	</div>
	<div class="min-h-0 flex-1 overflow-y-auto p-3">
		<SearchInput
			class="mb-3"
			aria-label="Search variables"
			placeholder="Search variables"
			bind:value={search}
		/>
		{#each groups as { handle, label, variables } (handle)}
			{const policy = $derived(policyOf(handle))}
			<section class="mb-4" aria-labelledby="variables-{handle}">
				<div class="flex items-baseline justify-between gap-2 px-1">
					<h3 id="variables-{handle}" class="font-semibold">{label}</h3>
					<span class="text-xs text-muted-foreground" title={policy.hint}>{policy.label}</span>
				</div>
				<ul class="mt-1">
					{#each variables as one (one.handle)}
						<li>
							<button
								type="button"
								class="flex min-h-9 w-full cursor-pointer items-center gap-2 px-1 text-left hover:bg-accent"
								onclick={() => (shared.asked = { handle: one.handle })}
							>
								<span class="min-w-0 flex-1">
									<span class="block truncate">{one.title}</span>
									{#if one.seen.draft}
										<span class="block text-xs text-muted-foreground">Draft</span>
									{/if}
								</span>
								<VariableValue variable={one} />
							</button>
						</li>
					{:else}
						<li class="px-1 text-muted-foreground">None yet</li>
					{/each}
				</ul>
			</section>
		{:else}
			<p class="px-1 text-muted-foreground">No variable is called “{search.trim()}”.</p>
		{/each}
		<div class="px-1 text-muted-foreground">
			<p class="flex items-center gap-1.5">
				<Lock class="size-3.5 shrink-0" aria-hidden="true" />
				Breakpoints · Theme
			</p>
			<p class="mt-1 text-xs">
				{breakpoints
					.filter(({ from }) => from > 0)
					.map(({ label, from }) => `${label} from ${from} px`)
					.join(', ')}. Set in the code.
			</p>
		</div>
	</div>
	{#if library.mayManage}
		<div class="border-t p-3">
			<Button variant="outline" onclick={() => (shared.asked = {})}>New variable</Button>
		</div>
	{/if}
</section>
