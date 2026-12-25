import type { ApiContext } from '../api-context.ts';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { json } from '@sveltejs/kit';
import { stringify } from 'yaml';
import { z } from 'zod';
import { normalizeRole, type Role } from '../../role.ts';
import { slugify } from '../../slug.ts';
import { ADMIN, canTeam, givesMoreThan, roleHandlePattern, roleSchema } from './access.ts';
import type { Auth } from './auth.ts';
import { listCollections } from '../storage/collections.ts';
import { inWriteQueue, listFiles, readYaml, writeFileAtomic } from '../storage/files.ts';
import type { StoredFile } from '../storage/files-types.ts';
import { apiError, diskError, forbidden, notFound, readBody } from '../responses.ts';
import type { RoleList, RoleRights, RoleRow, RoleUser, RoleView } from './roles-types.ts';

export const adminRole: Role = {
	title: 'Admin',
	description: 'Full access. Built in, cannot be changed or deleted.',
	sites: 'all',
	sections: {},
	collections: {},
	team: {},
	seo: [],
	submissions: [],
	settings: [],
};

const createSchema = roleSchema
	.pick({ title: true, description: true })
	.extend({ copyOf: z.string().optional() });
const saveSchema = roleSchema.extend({ seen: z.string() });
const deleteSchema = z.strictObject({ seen: z.string() });

const pathOf = (root: string, handle: string) => join(root, 'roles', `${handle}.yaml`);

/** Always the file as it is now, never a cached copy: decisions about rights depend on it. */
export async function readRole(
	root: string,
	handle: string,
): Promise<StoredFile<Role> | undefined> {
	if (handle === ADMIN || !roleHandlePattern.test(handle)) return undefined;
	return readYaml(pathOf(root, handle), roleSchema);
}

export async function readRoles(root: string): Promise<(StoredFile<Role> & { handle: string })[]> {
	const roles = [];
	for (const name of await listFiles(join(root, 'roles'))) {
		if (!name.endsWith('.yaml')) continue;
		const handle = name.slice(0, -'.yaml'.length);
		const file = await readRole(root, handle);
		if (file) roles.push({ handle, ...file });
	}
	return roles.sort((a, b) => a.data.title.localeCompare(b.data.title, 'en'));
}

/** A role without a file keeps its handle as the name. */
export function nameRoles(roles: { handle: string; data: Role }[]) {
	const titles = new Map([[ADMIN, adminRole.title]]);
	for (const { handle, data } of roles) titles.set(handle, data.title);
	return (handle: string) => ({ handle, title: titles.get(handle) ?? handle });
}

async function writeRole(root: string, handle: string, role: Role): Promise<void> {
	const { title, description, sites, ...rights } = normalizeRole(role);
	const filled = Object.entries(rights).filter(([, value]) => Object.keys(value).length > 0);
	const data = { title, ...(description && { description }), sites, ...Object.fromEntries(filled) };
	await writeFileAtomic(pathOf(root, handle), stringify(data, { lineWidth: 0 }));
}

const conflict = () => apiError(409, 'conflict', 'The role changed after you opened it');

/** Answers `/admin/api/roles…`. The session is already checked, the rights are not. */
export async function handleRolesApi({
	project: { root, config },
	auth,
	access,
	request,
	path,
}: Pick<ApiContext, 'project' | 'access' | 'request' | 'path'> & {
	auth: Pick<Auth, 'assignedTo'>;
}): Promise<Response> {
	const [, handle, action, ...rest] = path.split('/');
	const { method } = request;
	if (rest.length > 0 || !canTeam(access, 'roles', 'view')) return notFound();

	const locales = config.sites.map(({ locale }) => locale);
	const mayEdit = canTeam(access, 'roles', 'edit');
	const mayPermit = canTeam(access, 'roles', 'edit-permissions');
	const may: RoleRights = {
		create: canTeam(access, 'roles', 'create'),
		copy: canTeam(access, 'roles', 'create') && mayPermit,
		remove: canTeam(access, 'roles', 'delete'),
		viewUsers: canTeam(access, 'roles', 'view-users'),
	};
	const countUsers = (role: string) => (may.viewUsers ? auth.assignedTo(role).length : undefined);

	const titleTaken = async (title: string, except?: string) => {
		const same = (other: string) => other.toLowerCase() === title.toLowerCase();
		if (!same(adminRole.title)) {
			const others = (await readRoles(root)).filter((role) => role.handle !== except);
			if (!others.some(({ data }) => same(data.title))) return undefined;
		}
		const message = 'Another role already has this name';
		return apiError(422, 'invalid', message, { errors: [{ handle: 'title', message }] });
	};

	async function view(handle: string): Promise<Response> {
		const builtIn = handle === ADMIN;
		const file = builtIn ? undefined : await readRole(root, handle);
		if (!file && !builtIn) return notFound();
		const role = normalizeRole(file?.data ?? adminRole);
		const collections = await listCollections(root);
		return json({
			handle,
			builtIn,
			role,
			seen: file?.version ?? '',
			users: countUsers(handle),
			sites: config.sites,
			// Someone who only reads the role learns about the collections it mentions, not about all.
			collections: collections
				.filter((collection) => mayPermit || Object.hasOwn(role.collections, collection.handle))
				.map(({ handle, title }) => ({ handle, title })),
			may: { ...may, edit: mayEdit && !builtIn, permissions: mayPermit && !builtIn },
		} satisfies RoleView);
	}

	async function create({ title, description, copyOf }: z.infer<typeof createSchema>) {
		let role: Role = { ...adminRole, sites: [], title, description };
		if (copyOf !== undefined) {
			const source = await readRole(root, copyOf);
			if (!source) return notFound();
			role = { ...source.data, title, description };
			if (givesMoreThan(access, role, undefined, locales)) return tooMuch();
		}
		const taken = await titleTaken(title);
		if (taken) return taken;
		const base = slugify(title)
			.replace(/[^a-z0-9]+/g, '_')
			.replace(/^_|_$/g, '');
		// A file removed by hand leaves its users behind. They must not get the rights of a new role.
		const files = new Set(await listFiles(join(root, 'roles')));
		const isFree = (name: string) =>
			name !== ADMIN && !files.has(`${name}.yaml`) && auth.assignedTo(name).length === 0;
		let handle = base || 'role';
		for (let n = 2; !isFree(handle); n++) handle = `${base || 'role'}_${n}`;
		await writeRole(root, handle, role);
		return json({ handle }, { status: 201 });
	}

	async function save(handle: string, { seen, ...role }: z.infer<typeof saveSchema>) {
		const file = await readRole(root, handle);
		if (!file) return handle === ADMIN ? forbidden() : notFound();
		if (file.version !== seen) return conflict();
		const { title, description, ...rights } = normalizeRole(role);
		const { title: oldTitle, description: oldDescription, ...oldRights } = normalizeRole(file.data);
		if ((title !== oldTitle || description !== oldDescription) && !mayEdit) return forbidden();
		if (!isDeepStrictEqual(rights, oldRights)) {
			if (!mayPermit) return forbidden();
			if (givesMoreThan(access, role, file.data, locales)) return tooMuch();
		}
		const taken = title === oldTitle ? undefined : await titleTaken(title, handle);
		if (taken) return taken;
		await writeRole(root, handle, role);
		return view(handle);
	}

	async function remove(handle: string, seen: string) {
		const file = await readRole(root, handle);
		if (!file) return handle === ADMIN ? forbidden() : notFound();
		if (file.version !== seen) return conflict();
		if (auth.assignedTo(handle).length > 0) {
			return apiError(
				409,
				'in-use',
				'Reassign the users of this role and revoke its invitations before deleting it',
				{
					users: countUsers(handle),
				},
			);
		}
		await rm(pathOf(root, handle));
		return json({ deleted: true });
	}

	if (handle === undefined) {
		if (method === 'GET') {
			const roles = (await readRoles(root)).map(({ handle, data, modified }): RoleRow => ({
				handle,
				title: data.title,
				description: data.description,
				builtIn: false,
				users: countUsers(handle),
				updated: new Date(modified).toISOString(),
			}));
			const { title, description } = adminRole;
			const admin = { handle: ADMIN, title, description, builtIn: true, updated: undefined };
			const rows = [{ ...admin, users: countUsers(ADMIN) }, ...roles];
			const groups = canTeam(access, 'groups', 'view');
			return json({ rows, may: { ...may, groups } } satisfies RoleList);
		}
		if (method !== 'POST') return notFound();
		if (!may.create) return forbidden();
		const body = await readBody(request, createSchema);
		if (body.response) return body.response;
		if (body.data.copyOf !== undefined && !may.copy) return forbidden();
		return change(() => create(body.data));
	}

	if (action === 'users' && method === 'GET') {
		if (handle !== ADMIN && !(await readRole(root, handle))) return notFound();
		return may.viewUsers ? json(auth.assignedTo(handle) satisfies RoleUser[]) : forbidden();
	}
	if (action !== undefined) return notFound();
	if (method === 'GET') return view(handle);
	if (method === 'PUT') {
		if (!mayEdit && !mayPermit) return forbidden();
		const body = await readBody(request, saveSchema);
		return body.response ?? change(() => save(handle, body.data));
	}
	if (method === 'DELETE') {
		if (!may.remove) return forbidden();
		const body = await readBody(request, deleteSchema);
		return body.response ?? change(() => remove(handle, body.data.seen));
	}
	return notFound();
}

const tooMuch = () => forbidden('You can only give permissions that you have yourself');

export async function change(action: () => Promise<Response>): Promise<Response> {
	try {
		return await inWriteQueue(action);
	} catch (error) {
		return diskError(error);
	}
}
