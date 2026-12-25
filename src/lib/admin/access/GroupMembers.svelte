<script lang="ts">
	import type { GroupPerson } from '../../server/access/groups-types.ts';
	import Button from '../ui/Button.svelte';
	import Table from '../ui/Table.svelte';
	import { statuses } from './users.ts';

	interface Props {
		/** Undefined: the person may not see who they are. */
		members: GroupPerson[] | undefined;
		/** Undefined: the person may not remove anyone. */
		onremove?: (person: GroupPerson) => void;
	}
	let { members, onremove }: Props = $props();
	const labelOf = ({ name, email }: GroupPerson) => name || email || 'Invited user';
</script>

{#if !members}
	<p class="text-muted-foreground">You need permission to view the member list.</p>
{:else if members.length === 0}
	<p class="border p-6 text-center text-muted-foreground">No members yet</p>
{:else}
	<Table label="Members" plain>
		{#snippet head()}
			<th>Name</th>
			<th>Email</th>
			<th>Role</th>
			<th>Status</th>
			{#if onremove}<th class="w-24">Actions</th>{/if}
		{/snippet}
		{#each members as person (person.id)}
			<tr>
				<td class="font-medium">{person.name || (person.email ? '—' : 'Invited user')}</td>
				<td class="text-muted-foreground">{person.email ?? '—'}</td>
				<td class="text-muted-foreground">{person.roles.join(', ') || '—'}</td>
				<td class="text-muted-foreground">{statuses[person.status]}</td>
				{#if onremove}
					<td>
						<Button
							variant="outline"
							size="sm"
							aria-label="Remove {labelOf(person)}"
							onclick={() => onremove(person)}
						>
							Remove
						</Button>
					</td>
				{/if}
			</tr>
		{/each}
	</Table>
{/if}
