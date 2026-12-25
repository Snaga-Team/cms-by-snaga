import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { canTeam } from './access.ts';
import type { Auth } from './auth.ts';
import { versionOf, type Group } from './groups.ts';
import { apiError, forbidden, notFound, readBody } from '../responses.ts';
import { nameRoles, readRoles } from './roles-api.ts';
import { listPeople, seesPrivate } from './users-api.ts';
import type { GroupList, GroupPerson, GroupRow, GroupView } from './groups-types.ts';
import { managesMembers } from './access.ts';

const detailsSchema = z.strictObject({
	name: z.string().trim().min(1, 'Group name is required').max(60, 'Group name is too long'),
	description: z.string().trim().max(200, 'Description is too long'),
});
const saveSchema = detailsSchema.extend({
	members: z.array(z.string()).optional(),
	seen: z.string(),
});
const deleteSchema = z.strictObject({ seen: z.string() });

/** Answers `/admin/api/groups…`. The session is already checked, the rights are not. */
export async function handleGroupsApi({
	project: { root },
	auth,
	access,
	request,
	path,
}: Pick<ApiContext, 'project' | 'access' | 'request' | 'path'> & {
	auth: Pick<Auth, 'groups' | 'users' | 'invitations'>;
}): Promise<Response> {
	const [, handle, ...rest] = path.split('/');
	const { method } = request;
	if (rest.length > 0 || !canTeam(access, 'groups', 'view')) return notFound();
	const { groups } = auth;
	const may = {
		create: canTeam(access, 'groups', 'create'),
		remove: canTeam(access, 'groups', 'delete'),
	};
	const mayEdit = canTeam(access, 'groups', 'edit');
	const mayManage = managesMembers(access);

	/** Nothing is awaited after this, so a check and the change after it cannot be split. */
	const named = nameRoles(await readRoles(root));
	const allPeople = (): GroupPerson[] =>
		listPeople(auth).map(({ id, name, email, status, roles }) => ({
			id,
			name,
			email: seesPrivate(access) ? email : undefined,
			status,
			roles: roles.map((role) => named(role).title),
		}));

	function rowOf({ handle, name, description, updated }: Group, members: GroupPerson[]): GroupRow {
		const roles = [...new Set(members.flatMap(({ roles }) => roles))].sort();
		return { handle, name, description, updated, users: members.length, roles };
	}
	const membersIn = (group: Group, people: GroupPerson[]) => {
		const ids = new Set(groups.membersOf(group.handle));
		return people.filter(({ id }) => ids.has(id));
	};
	const seenOf = (group: Group) => versionOf(group, groups.membersOf(group.handle));

	function view(handle: string): Response {
		const group = groups.get(handle);
		if (!group) return notFound();
		const people = allPeople();
		const members = membersIn(group, people);
		return json({
			...rowOf(group, members),
			seen: seenOf(group),
			members: canTeam(access, 'users', 'view') ? members : undefined,
			people: mayManage ? people : undefined,
			may: { ...may, edit: mayEdit },
		} satisfies GroupView);
	}

	function refuseName(name: string, except?: string): Response | undefined {
		const same = (group: Group) =>
			group.handle !== except && group.name.toLowerCase() === name.toLowerCase();
		if (!groups.list().some(same)) return undefined;
		const message = 'Another group already has this name';
		return apiError(422, 'invalid', message, { errors: [{ handle: 'name', message }] });
	}

	if (handle === undefined) {
		if (method === 'GET') {
			const people = allPeople();
			return json({
				rows: groups.list().map((group) => rowOf(group, membersIn(group, people))),
				may: { ...may, roles: canTeam(access, 'roles', 'view') },
			} satisfies GroupList);
		}
		if (method !== 'POST') return notFound();
		if (!may.create) return forbidden();
		const body = await readBody(request, detailsSchema);
		if (body.response) return body.response;
		const { name, description } = body.data;
		return refuseName(name) ?? json({ handle: groups.create(name, description) }, { status: 201 });
	}

	if (method === 'GET') return view(handle);
	if (method === 'PUT') {
		if (!mayEdit && !mayManage) return forbidden();
		const body = await readBody(request, saveSchema);
		if (body.response) return body.response;
		const { name, description, members, seen } = body.data;
		const group = groups.get(handle);
		if (!group) return notFound();
		const renamed = name !== group.name;
		if ((renamed || description !== group.description) && !mayEdit) return forbidden();
		if (members && !mayManage) return forbidden();
		if (seenOf(group) !== seen) return conflict();
		const refused = renamed ? refuseName(name, handle) : undefined;
		if (refused) return refused;
		groups.save(handle, name, description, members);
		return view(handle);
	}
	if (method === 'DELETE') {
		if (!may.remove) return forbidden();
		const body = await readBody(request, deleteSchema);
		if (body.response) return body.response;
		const group = groups.get(handle);
		if (!group) return notFound();
		// The person confirmed a number of members. It must be the current one.
		if (seenOf(group) !== body.data.seen) return conflict();
		groups.remove(handle);
		return json({ deleted: true });
	}
	return notFound();
}

const conflict = () => apiError(409, 'conflict', 'The group changed after you opened it');
