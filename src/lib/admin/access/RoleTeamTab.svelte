<script lang="ts">
	import { actions } from '../../role.ts';
	import { roleHeadingClass, type RoleForm } from './role-form.svelte.ts';
	import { actionLabels, teamExtras, teamRows } from './roles.ts';
	import Card from '../ui/Card.svelte';
	import Checkbox from '../ui/Checkbox.svelte';
	import CheckboxRow from '../ui/CheckboxRow.svelte';
	import Table from '../ui/Table.svelte';
	import RoleReopen from './RoleReopen.svelte';

	let { form }: { form: RoleForm } = $props();
	/** Rights that do nothing, because their section is closed. */
	const closed = $derived(
		(['users', 'roles'] as const).filter(
			(section) =>
				!form.draft.sections[section] &&
				(section === 'users' ? ['users' as const] : (['groups', 'roles'] as const)).some(
					(team) => form.draft.team[team]?.length,
				),
		),
	);
</script>

<Card as="section" padding={6}>
	<h2 class={[roleHeadingClass, 'mb-4']}>Directory and access management</h2>
	<Table label="Directory and access management" plain>
		{#snippet head()}
			<th>Resource</th>
			{#each actions.slice(0, 4) as action (action)}<th class="w-24">
					{actionLabels[action]}
				</th>{/each}
			<th class="w-70">Additional actions</th>
		{/snippet}
		{#each teamRows as { team, label, note } (team)}
			<tr>
				<th scope="row">{label}</th>
				{#each actions.slice(0, 4) as action (action)}
					<td>
						<Checkbox
							aria-label="{label}: {actionLabels[action]}"
							disabled={form.locked}
							checked={form.hasTeam(team, action)}
							onCheckedChange={(on) => form.setTeam(team, action, on)}
						/>
					</td>
				{/each}
				<td class="text-muted-foreground">{note}</td>
			</tr>
		{/each}
	</Table>
	<div class="mt-4 grid gap-4 border-b pb-4 md:grid-cols-3">
		{#each teamExtras as { team, action, label } (action)}
			<CheckboxRow
				class="w-fit font-medium"
				disabled={form.locked}
				checked={form.hasTeam(team, action)}
				onCheckedChange={(on) => form.setTeam(team, action, on)}
			>
				{label}
			</CheckboxRow>
		{/each}
	</div>
	{#each closed as section (section)}
		<RoleReopen {form} {section} />
	{/each}
	<p class="mt-4 text-muted-foreground">
		These actions require access to the matching section. Users can always manage their own profile.
		The last administrator is protected.
	</p>
</Card>
