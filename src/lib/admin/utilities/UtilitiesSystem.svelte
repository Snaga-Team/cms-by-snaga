<script lang="ts">
	import type { UpdateView } from '../../server/utilities/updates-types.ts';
	import type { UtilitiesView } from '../../server/utilities/utilities-types.ts';
	import { api } from '../api.ts';
	import { formatMoment } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import CodeBlock from '../ui/CodeBlock.svelte';
	import Dialog from '../ui/Dialog.svelte';

	let { view }: { view: UtilitiesView } = $props();

	let update = $state.raw<UpdateView>();
	let message = $state('');
	let busy = $state(false);
	let open = $state(false);

	/** On its own: GitHub can take its time, and the rest of the screen does not need it. */
	async function check(again = false) {
		busy = true;
		const result = await api('GET', `utilities/updates${again ? '?again' : ''}`);
		busy = false;
		message = result.ok ? '' : result.message;
		if (result.ok) update = result.data;
	}
	void check();

	const environments = {
		production: 'Production',
		staging: 'Staging',
		development: 'Development',
	};
	const status = $derived.by(() => {
		if (!update) return message ? 'Could not check' : 'Checking…';
		if (update.state === 'unreleased') return 'Not released yet';
		if (update.state === 'unknown') return 'Could not check';
		return update.isNewer ? `${update.latest} is available` : 'Up to date';
	});
	const facts = $derived([
		{ label: 'Version', value: `Snaga CMS ${view.version}` },
		{
			label: 'Update',
			value: status,
			note: update?.state === 'known' && update.isOld ? 'May be outdated' : undefined,
		},
		{ label: 'Runtime', value: `Node.js ${view.node}` },
		{ label: 'Environment', value: environments[view.environment] },
	]);
</script>

<Card as="section" aria-labelledby="system-title">
	<h2 id="system-title" class="text-base font-semibold">System</h2>
	<dl class="mt-4 grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-4">
		{#each facts as { label, value, note } (label)}
			<div>
				<dt class="text-muted-foreground">{label}</dt>
				<dd class="mt-2" aria-live={label === 'Update' ? 'polite' : undefined}>
					{value}
					{#if note}<span class="block text-warning-text">{note}</span>{/if}
				</dd>
			</div>
		{/each}
	</dl>
	<Button variant="outline" class="mt-4" onclick={() => (open = true)}>Updates</Button>
</Card>

<Dialog bind:open title="Updates" description="The CMS is updated in the code of the site.">
	<div class="flex flex-col gap-4">
		{#if message}
			<Alert>{message}</Alert>
		{:else if update?.isOld}
			<Alert variant="warning" title="GitHub does not answer">
				{update.checked
					? `This is what was known on ${formatMoment(update.checked)}. There can be a newer version.`
					: 'The newest version is not known. Everything else works as usual.'}
			</Alert>
		{/if}
		<dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
			<dt class="text-muted-foreground">Installed</dt>
			<dd>{view.version}</dd>
			{#if update?.latest}
				<dt class="text-muted-foreground">Newest</dt>
				<dd>{update.latest}</dd>
			{/if}
			{#if update?.checked}
				<dt class="text-muted-foreground">Checked</dt>
				<dd>{formatMoment(update.checked)}</dd>
			{/if}
		</dl>
		{#if update?.state === 'unreleased'}
			<p>There is no release to compare this version with.</p>
		{:else if update?.command}
			<p>
				<a href={update.release} target="_blank" rel="noreferrer" class="underline">
					What is new in {update.latest}
				</a>
			</p>
			<p>
				First copy the <code>data</code> folder of the site: going back to an older version does not bring
				the old database back. Then a developer runs this in the project of the site, builds it and deploys
				it again.
			</p>
			<CodeBlock name="Command" text={update.command} />
		{:else if update?.state === 'known' && !update.isOld}
			<p>This is the newest version.</p>
		{/if}
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Close</Button>
		{#if update?.state !== 'unreleased'}
			<Button variant="outline" disabled={busy} onclick={() => check(true)}>
				{busy ? 'Checking…' : 'Check again'}
			</Button>
		{/if}
	{/snippet}
</Dialog>
