<script lang="ts" module>
	export interface Step {
		id: string;
		label: string;
		state: 'done' | 'current' | 'next';
		/** Where the step can be seen again. Without it the person cannot go there now. */
		href?: string | undefined;
	}
</script>

<script lang="ts">
	import Check from '@lucide/svelte/icons/check';

	/** The way through a long task: what is behind, where the person is and what comes next. */
	let { label, steps }: { label: string; steps: readonly Step[] } = $props();
</script>

<nav aria-label={label} class="mb-8 overflow-x-auto border-b pb-4">
	<ol class="flex min-w-max items-center gap-3">
		{#each steps as step, index (step.id)}
			<li
				class="flex items-center gap-3 not-last:flex-1"
				aria-current={step.state === 'current' ? 'step' : undefined}
			>
				<svelte:element
					this={step.href && step.state !== 'current' ? 'a' : 'span'}
					href={step.state === 'current' ? undefined : step.href}
					class={[
						'flex items-center gap-2 whitespace-nowrap',
						step.state === 'current' ? 'font-medium text-foreground' : 'text-muted-foreground',
						step.href && step.state !== 'current' && 'hover:text-foreground hover:underline',
					]}
				>
					<span
						aria-hidden="true"
						class={[
							'flex size-6 shrink-0 items-center justify-center border font-mono text-xs',
							step.state === 'current' && 'border-primary bg-primary text-primary-foreground',
							step.state === 'done' && 'border-foreground text-foreground',
						]}
					>
						{#if step.state === 'done'}<Check class="size-3.5" />{:else}{index + 1}{/if}
					</span>
					{step.label}
					{#if step.state === 'done'}<span class="sr-only">, done</span>{/if}
				</svelte:element>
				{#if index < steps.length - 1}
					<span
						aria-hidden="true"
						class={['h-px min-w-6 flex-1', step.state === 'done' ? 'bg-foreground' : 'bg-border']}
					></span>
				{/if}
			</li>
		{/each}
	</ol>
</nav>
