<script lang="ts">
	import TabLinks from '../ui/TabLinks.svelte';
	interface Props {
		handle: string;
		current: 'fields' | 'settings' | 'submissions';
		mayManage: boolean;
		seesSubmissions: boolean;
	}
	let { handle, current, mayManage, seesSubmissions }: Props = $props();
	const tabs = $derived([
		{ value: 'fields', label: 'Fields', href: `/admin/forms/${handle}` },
		...(mayManage
			? [{ value: 'settings', label: 'Settings', href: `/admin/forms/${handle}/settings` }]
			: []),
		...(seesSubmissions
			? [
					{
						value: 'submissions',
						label: 'Submissions',
						href: `/admin/forms/${handle}/submissions`,
					},
				]
			: []),
	]);
</script>

<TabLinks label="Form" {tabs} {current} row />
