import { partsOf } from '../../composition.ts';
import type { CopyPerson } from '../../server/visual/copy-types.ts';
import type { Activity } from '../../server/visual/working-copies-types.ts';

/** Colors of a person: of the square with the initials, of a frame and of the arrow of the pointer. */
interface Tone {
	face: string;
	line: string;
	arrow: string;
}
// Not the violet of `brand-secondary`: on the canvas it is one's own choice.
const tones: Tone[] = [
	{ face: 'bg-success text-success-foreground', line: 'outline-success', arrow: 'text-success' },
	{ face: 'bg-info text-info-foreground', line: 'outline-info', arrow: 'text-info' },
	{ face: 'bg-warning text-warning-foreground', line: 'outline-warning', arrow: 'text-warning' },
];
/** The same for everyone who looks at this person. */
export const toneOf = (id: string): Tone =>
	tones[[...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % tones.length]!;

export const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** What a person is at: the field with their cursor, or else what they have chosen. */
export const spotOf = ({ editing, selected }: Pick<CopyPerson, 'editing' | 'selected'>) =>
	editing ?? selected;
/** What there is a frame around on the page: the element, or a field of the entry. */
export function framedBy(path: string, isPage: (field: string) => boolean): string | undefined {
	const { field, id } = partsOf(path);
	if (!isPage(field)) return path;
	return id === undefined ? undefined : `${field}.${id}`;
}

const settings = ['selections', 'names'] as const;
/** Kept in the browser. */
type OwnSettings = Record<(typeof settings)[number], boolean>;
export interface PresenceSettings extends OwnSettings {
	/** From the preferences of the account. */
	cursors: boolean;
}
/** Everything is shown until the person decides. */
export function readPresence(text: string | null): OwnSettings {
	let saved: Partial<Record<string, unknown>> = {};
	try {
		saved = (JSON.parse(text ?? '{}') as typeof saved | null) ?? {};
	} catch {
		// As if nothing was saved.
	}
	return Object.fromEntries(settings.map((name) => [name, saved[name] !== false])) as OwnSettings;
}

const verbs: Record<Activity['kind'], string> = {
	joined: 'Joined the session',
	changed: 'Changed',
	styled: 'Updated the style of',
	added: 'Added',
	removed: 'Removed',
	moved: 'Moved',
	renamed: 'Renamed',
	locked: 'Locked',
	unlocked: 'Unlocked',
	saved: 'Saved the draft',
	resolved: 'Combined the draft with the file',
	restored: 'Restored an earlier version',
	published: 'Published the entry',
};
/** `Changed Button · Label`. */
export const tellActivity = ({ kind, label }: Pick<Activity, 'kind' | 'label'>) =>
	[verbs[kind], label].filter(Boolean).join(' ');
