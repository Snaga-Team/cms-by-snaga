<script lang="ts">
	import Circle from '@lucide/svelte/icons/circle';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import type { SetupView } from '../../server/dashboard/dashboard-types.ts';
	import type { SetupStep } from '../../widgets.ts';
	import { joinNames, siteName } from '../access/roles.ts';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import CodeBlock from '../ui/CodeBlock.svelte';
	import Dialog from '../ui/Dialog.svelte';

	interface Props {
		setup: SetupView;
		busy: boolean;
		onskip: (step: SetupStep) => void;
		onhide: () => void;
	}
	let { setup, busy, onskip, onhide }: Props = $props();

	const done = $derived(setup.steps.filter(({ done }) => done).length);
	const steps = $derived({
		languages: {
			title: 'Choose languages',
			text:
				setup.locales.length > 1
					? `${joinNames(setup.locales.map(siteName))} are added.`
					: `${siteName(setup.locales[0]!)} is added. Add other languages before you create content.`,
			action: 'Set languages',
		},
		domain: {
			title: 'Connect a domain',
			text: `The site opens at ${setup.host}.`,
			action: 'Add domain',
		},
		email: {
			title: 'Set up email',
			text: 'Without it, invitations and form notifications are not sent.',
			action: 'Set up email',
		},
	});

	/** These are set on the server, so the CMS can only tell how. */
	const guides = {
		domain: {
			text: 'Point the domain to the server. Then set its address in the .env file and restart the site.',
			lines: 'ORIGIN=https://www.example.com\n',
		},
		email: {
			text: 'Set the mail server in the .env file and restart the site.',
			lines:
				'SMTP_URL=smtp://user:password@smtp.example.com:587\nSMTP_FROM=Studio <hello@example.com>\n',
		},
	};
	let guide = $state<keyof typeof guides>('domain');
	let open = $state(false);
</script>

<!-- The filled side sets it apart from the widgets: it comes before them. -->
<Card
	as="section"
	padding={0}
	aria-labelledby="setup-title"
	class="mb-5 grid lg:grid-cols-[18rem_minmax(0,1fr)]"
>
	<div
		class="flex flex-col justify-between gap-6 bg-brand-secondary p-6 text-brand-secondary-foreground"
	>
		<h2 id="setup-title" class="font-display text-2xl font-semibold">Set up your site</h2>
		<div>
			<p class="font-medium">{done} of {setup.steps.length} done</p>
			<div class="mt-2 flex gap-1" aria-hidden="true">
				{#each setup.steps as { step }, index (step)}
					<span
						class={[
							'h-1.5 flex-1 border border-current',
							index < done && 'bg-brand-secondary-foreground',
						]}
					></span>
				{/each}
			</div>
		</div>
	</div>
	<div class="min-w-0 p-6">
		<div class="flex items-center justify-between gap-4">
			<p class="text-muted-foreground">You can skip these steps and do them later.</p>
			<Button variant="ghost" size="sm" disabled={busy} onclick={onhide}>Hide</Button>
		</div>
		<ul class="mt-4">
			{#each setup.steps as { step, done } (step)}
				{const { title, text, action } = $derived(steps[step])}
				<li class="flex flex-wrap items-center gap-3 border-t py-3.5 last:pb-0">
					{#if done}
						<CircleCheck class="size-5 shrink-0 text-success-text" aria-label="Done" />
					{:else}
						<Circle class="size-5 shrink-0" aria-label="Not done" />
					{/if}
					<div class="min-w-0 flex-1">
						<h3 class="text-base font-medium">{title}</h3>
						<p class="text-muted-foreground">{text}</p>
					</div>
					{#if !done}
						<Button
							variant="ghost"
							size="sm"
							aria-label="Skip: {title}"
							disabled={busy}
							onclick={() => onskip(step)}
						>
							Skip
						</Button>
						{#if step === 'languages'}
							<Button variant="outline" size="sm" href="/admin/settings/sites">{action}</Button>
						{:else}
							<Button
								variant="outline"
								size="sm"
								onclick={() => {
									guide = step;
									open = true;
								}}
							>
								{action}
							</Button>
						{/if}
					{/if}
				</li>
			{/each}
		</ul>
	</div>
</Card>

<Dialog bind:open title={steps[guide].title} description={guides[guide].text}>
	<CodeBlock name=".env" text={guides[guide].lines} />
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Close</Button>
	{/snippet}
</Dialog>
