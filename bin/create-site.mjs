import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

export const TEMPLATE = 'https://github.com/Snaga-Team/snaga-site-template.git';

/** Copies the site template into a new `folder` and starts its own Git history. */
export async function createSite(folder, template = TEMPLATE) {
	const site = resolve(folder);
	const name = basename(site);
	if (!/^[a-z0-9][a-z0-9._-]*$/.test(name)) {
		throw new Error(`Use small letters, digits and dashes for the name: my-site, not ${name}`);
	}
	const inside = await readdir(site).catch((error) => {
		if (error.code === 'ENOENT') return undefined;
		throw error.code === 'ENOTDIR' ? new Error(`${site} is a file`) : error;
	});
	if (inside?.length) throw new Error(`${site} is not empty`);

	await mkdir(dirname(site), { recursive: true });
	// Next to the site, so that a download that was cut off leaves nothing in its place.
	const temporary = await mkdtemp(join(dirname(site), `.${name}-`));
	try {
		const copy = join(temporary, 'site');
		git('clone', '--quiet', '--depth=1', '--', template, copy);
		// The history of the template is not the history of the site.
		await rm(join(copy, '.git'), { recursive: true, force: true });
		const path = join(copy, 'package.json');
		const manifest = JSON.parse(await readFile(path, 'utf8'));
		await writeFile(path, `${JSON.stringify({ ...manifest, name }, null, '\t')}\n`);
		git('init', '--quiet', '--initial-branch=main', copy);
		if (inside) await rmdir(site);
		await rename(copy, site);
	} finally {
		await rm(temporary, { recursive: true, force: true });
	}
	return site;
}

function git(...args) {
	try {
		execFileSync('git', args, { encoding: 'utf8', stdio: 'pipe' });
	} catch (error) {
		if (error.code === 'ENOENT') throw new Error('Install Git first: https://git-scm.com');
		throw new Error(`git ${args[0]} failed\n${error.stderr || error.message}`);
	}
}
