<script lang="ts">
	import Button from './ui/Button.svelte';
	import Card from './ui/Card.svelte';
	import PageHeader from './ui/PageHeader.svelte';

	let {
		thing,
	}: {
		thing:
			| 'Page'
			| 'Collection'
			| 'Component'
			| 'Blueprint'
			| 'Taxonomy'
			| 'Global set'
			| 'Menu'
			| 'Template'
			| 'Shared section'
			| 'Form'
			| 'Submission'
			| 'Entry'
			| 'Role'
			| 'Group'
			| 'User'
			| 'Folder'
			| 'Checked file';
	} = $props();
	const list = $derived(
		thing === 'Page'
			? undefined
			: thing === 'Checked file'
				? { label: 'Import', path: 'import' }
				: thing === 'Form' || thing === 'Submission'
					? { label: 'Forms', path: 'forms' }
					: thing === 'Role'
						? { label: 'Roles', path: 'roles' }
						: thing === 'Group'
							? { label: 'Groups', path: 'roles?tab=groups' }
							: thing === 'User'
								? { label: 'Users', path: 'users' }
								: thing === 'Folder'
									? { label: 'Assets', path: 'assets' }
									: thing === 'Global set'
										? { label: 'Globals', path: 'globals' }
										: thing === 'Menu'
											? { label: 'Navigation', path: 'navigation' }
											: thing === 'Template'
												? { label: 'Templates', path: 'templates' }
												: thing === 'Shared section'
													? { label: 'Shared sections', path: 'sections' }
													: thing === 'Blueprint'
														? { label: 'Blueprints', path: 'blueprints' }
														: thing === 'Taxonomy'
															? { label: 'Taxonomies', path: 'taxonomies' }
															: { label: 'Collections', path: 'collections' },
	);
	const noun = $derived(thing.toLowerCase());
</script>

<!-- The same screen for something that never existed, was removed or is not allowed. -->
<PageHeader title="{thing} not found" context={list?.label}>
	<Button variant="outline" href="/admin">Back to dashboard</Button>
</PageHeader>
<Card as="section" padding={6} class="flex flex-col items-start gap-4">
	<h2 class="font-display text-2xl font-semibold">This {noun} does not exist</h2>
	<p class="text-muted-foreground">
		The link may be wrong, or the {noun} was removed permanently.
	</p>
	{#if list}<Button href="/admin/{list.path}">Open {list.label.toLowerCase()}</Button>{/if}
</Card>
