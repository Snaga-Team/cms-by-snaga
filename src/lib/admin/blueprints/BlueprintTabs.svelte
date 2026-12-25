<script lang="ts">
	import TabLinks from '../ui/TabLinks.svelte';
	let { current }: { current: 'blueprints' | 'fieldsets' } = $props();
	const tabs = [
		{ value: 'blueprints', label: 'Blueprints', href: '/admin/blueprints' },
		{ value: 'fieldsets', label: 'Fieldsets', href: '/admin/blueprints/fieldsets' },
	];
</script>

<TabLinks label="Blueprints and fieldsets" {tabs} {current} />
