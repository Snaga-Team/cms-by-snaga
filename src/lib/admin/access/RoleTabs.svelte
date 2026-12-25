<script lang="ts">
	import TabLinks from '../ui/TabLinks.svelte';
	let { current }: { current: 'roles' | 'groups' } = $props();
	const tabs = [
		{ value: 'roles', label: 'Roles', href: '/admin/roles?tab=roles' },
		{ value: 'groups', label: 'Groups', href: '/admin/roles?tab=groups' },
	];
</script>

<TabLinks label="Roles and groups" {tabs} {current} />
