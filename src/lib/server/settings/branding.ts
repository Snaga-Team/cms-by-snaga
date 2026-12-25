import type { DateSettings } from '../../dates.ts';
import type { Project } from '../content/entry-files.ts';
import { readYamlCached } from '../storage/files.ts';
import { datesOf, readSettings, type ProjectSettings } from './project-settings.ts';
import { findIcon } from '../assets/public-assets.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Settings');

/** What every screen of the admin needs, also before sign-in. */
export interface Branding {
	name: string;
	dates: DateSettings;
	/** Address of the picture. Undefined: the logo of Snaga. */
	logo: string | undefined;
	/** Undefined: the colors of Snaga. */
	accent: string | undefined;
}

/** Twice as wide as the place in the header. */
const LOGO = 320;
/** A broken file must not close the admin or stop an email, so then everything is as at the start. */
const read = async (root: string): Promise<ProjectSettings> =>
	readSettings(root, readYamlCached).then(
		({ data }) => data,
		(error: unknown) => {
			logError(error);
			return {};
		},
	);

export const findDates = async (root: string): Promise<DateSettings> => datesOf(await read(root));

export async function findBranding({ root, config }: Project): Promise<Branding> {
	const data = await read(root);
	const id = data.logo?.[0]?.asset;
	const logo =
		id === undefined
			? undefined
			: await findIcon({ root }, id, LOGO).catch((error: unknown) => {
					logError(error);
					return undefined;
				});
	return { name: data.name ?? config.name, dates: datesOf(data), logo, accent: data.accent };
}
