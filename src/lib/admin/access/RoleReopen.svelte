<script lang="ts">
	import type { Section } from '../../role.ts';
	import { sectionLabels, type RoleForm } from './role-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';

	/** Says that rights of a closed section do nothing, and opens it. */
	let { form, section }: { form: RoleForm; section: Section } = $props();
</script>

<div class="mt-4">
	<Alert variant="info">
		The section {sectionLabels.get(section)} is closed, so its permissions do nothing.
		<button
			type="button"
			class="cursor-pointer underline disabled:hidden"
			disabled={form.locked}
			onclick={() => form.setSection(section, 'view', true)}
		>
			Open the section
		</button>
	</Alert>
</div>
