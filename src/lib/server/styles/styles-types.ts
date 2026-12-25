import type { SeenVersions, Versions } from '../content/entry-types.ts';
import type { ElementStyles, PartStyles } from '../../styles.ts';
import type { Policies, VariableGroup } from '../../theme.ts';

export interface StyleState {
	handle: string;
	title: string;
	/** Undefined: only the code of the site says something about it. */
	state: Versions['state'] | undefined;
	/** For the next save. */
	seen: SeenVersions;
}

/** A class with its draft, if there is one. */
interface ClassView extends StyleState {
	styles: PartStyles;
	/** Undefined: it was never published. */
	live: PartStyles | undefined;
}

/** What people have added to all elements of a component. */
export interface BaseView extends StyleState {
	styles: ElementStyles;
	live: ElementStyles | undefined;
}

export interface VariableValues {
	value: string;
	dark?: string | undefined;
}

export interface VariableView extends StyleState, VariableValues {
	group: VariableGroup;
	live: VariableValues | undefined;
	/** From `snaga.config.ts`. Undefined: people made the variable. */
	developer: VariableValues | undefined;
	/** People gave it a value over the one of the developer. */
	isChanged: boolean;
}

/** `GET /admin/api/styles`. */
export interface StyleLibrary {
	classes: ClassView[];
	/** Those that the site has parts for, by the handle of the component. */
	bases: Record<string, BaseView>;
	variables: VariableView[];
	policies: Policies;
	mayManage: boolean;
}
