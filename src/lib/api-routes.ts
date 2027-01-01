/**
 * What `/admin/api` answers with, by method and address. Types only.
 *
 * In a key, `*` stands for a part of the address that is known only at run time: a handle, an id.
 * The query is not part of the key. A route whose answer nobody reads is not listed.
 */
import type {
	PublicKeyCredentialCreationOptionsJSON,
	PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import type { OwnerArea } from './blueprint-draft.ts';
import type { AllEntries } from './server/dashboard/all-entries.ts';
import type { AssetDescription } from './server/assets/asset-details-types.ts';
import type { DuplicateRow, VersionRow } from './server/assets/asset-images-types.ts';
import type { DeletedAssetList } from './server/assets/asset-uses-types.ts';
import type { AssetList, AssetRow } from './server/assets/assets-types.ts';
import type {
	BlueprintCheck,
	BlueprintList,
	BlueprintView,
	FieldsetList,
	FieldsetUsage,
} from './server/blueprints/blueprint-types.ts';
import type { CollectionSettings } from './server/content/collection-changes.ts';
import type { ContainerSettings } from './server/assets/container-changes.ts';
import type {
	CollectionList,
	CreatedCollection,
	EntryList,
	EntryReview,
	EntryVersions,
	EntryView,
	PageChecks,
	PageSeo,
	PageTree,
} from './server/content/content-types.ts';
import type {
	ActivityAnswer,
	CopyState,
	EditAnswer,
	InsideAnswer,
} from './server/visual/copy-types.ts';
import type { DashboardView } from './server/dashboard/dashboard-types.ts';
import type { DeletedList, DeletedRow } from './server/content/deleted-types.ts';
import type { FormCheck, FormList, FormView } from './server/forms/forms-types.ts';
import type { GitFile, GitPush, GitRefresh, GitView } from './server/git/git-types.ts';
import type {
	ImportList,
	ImportReport,
	ImportTemplate,
	ImportView,
	ReportEntries,
	ReportLog,
	UndoReview,
} from './server/import/import-types.ts';
import type {
	WpChoiceView,
	WpEntries,
	WpImportList,
	WpImportView,
} from './server/import/wordpress/wordpress-types.ts';
import type { Impact } from './server/globals/global-impact-types.ts';
import type {
	GlobalList,
	GlobalReview,
	GlobalView,
	SampleChoices,
	SetPreview,
} from './server/globals/globals-types.ts';
import type { GroupList, GroupView } from './server/access/groups-types.ts';
import type { MenuList, MenuView, TargetChoices } from './server/navigation/menus-types.ts';
import type { EntryChoices, LayoutChoices } from './server/content/related-types.ts';
import type { NotificationView } from './server/content/notifications-types.ts';
import type { PreviewAddress } from './server/visual/preview.ts';
import type { Reviewer, ReviewView } from './server/content/review-types.ts';
import type { RoleList, RoleUser, RoleView } from './server/access/roles-types.ts';
import type { SearchData } from './server/search/search-types.ts';
import type { SectionUsage } from './server/templates/section-impact.ts';
import type { SeoDefaultsView, SeoOwnerList } from './server/seo/seo-defaults-types.ts';
import type { SeoPreview } from './server/seo/seo-preview.ts';
import type {
	PageChoices,
	RedirectList,
	RobotsView,
	SeoOwner,
	SeoSettingsView,
} from './server/seo/seo-types.ts';
import type { SettingsView } from './server/settings/settings-types.ts';
import type { CreatedShare, ShareView } from './server/visual/share-types.ts';
import type { ComponentList, ComponentView, DemoPreview } from './server/visual/demo-types.ts';
import type { StyleReview, StyleUsage, VariablesReview } from './server/styles/style-impact.ts';
import type { StyleLibrary, StyleTrial } from './server/styles/styles-types.ts';
import type {
	DeliveryState,
	ErasePlan,
	PreparedExport,
	SubmissionList,
	SubmissionView,
} from './server/forms/submissions-types.ts';
import type {
	DeletedThings,
	TaxonomyList,
	TermList,
	TermRow,
} from './server/taxonomies/taxonomies-types.ts';
import type { TemplateUsage } from './server/templates/template-impact.ts';
import type {
	LeaseView,
	SourcesView,
	TemplateList,
	TemplatePreview,
	TemplateSamples,
	TemplateView,
	VariantReview,
} from './server/templates/templates-types.ts';
import type { StyleKind } from './server/styles/shared-styles.ts';
import type { UpdateView } from './server/utilities/updates-types.ts';
import type {
	InvitationLink,
	ProfileView,
	UserEntries,
	UserList,
	UserView,
} from './server/access/users-types.ts';
import type { Uses } from './server/assets/uses.ts';
import type { LogPage, SessionRow, UtilitiesView } from './server/utilities/utilities-types.ts';

type SetArea = 'globals' | 'navigation';
type LayoutArea = 'templates' | 'sections';
type BlueprintOwner = OwnerArea | 'fieldsets' | '*';
type SeoKind = SeoOwner['kind'];

/*
 * Addresses that are passed around. A variable that holds one has such a type, or is `as const`:
 * an address that is only a `string` has no answer.
 */
export type EntryAddress = `collections/${string}/entries/${string}`;
export type VariantAddress = `${LayoutArea}/${string}/variants/${string}`;
/** What has a draft that people edit: an entry, a global set, a variant of a layout. */
export type DraftAddress = EntryAddress | `${SetArea}/${string}` | VariantAddress;
export type AssetAddress = `assets/${string}/files/${string}`;
/** Where one asks who edits something that only one person edits. */
export type LeaseAddress =
	'seo/settings/lease' | `${LayoutArea}/${string}/lease` | `styles/${StyleKind}/${string}/lease`;

export type ApiMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

interface Fixed {
	'GET import': ImportList;
	'GET import/csv': ImportTemplate;
	'GET import/wordpress': WpImportList;
	'GET import/wordpress/*': WpImportView;
	'GET import/wordpress/*/entries': WpEntries;
	'GET import/wordpress/*/choice': WpChoiceView;
	'GET import/*': ImportView;
	'GET import/*/report': ImportReport;
	'GET import/*/undo': UndoReview;
	'GET import/*/entries': ReportEntries;
	'GET import/*/log': ReportLog;
	'GET import/*/reviewers': Reviewer[];

	'POST auth/sign-in/email': { twoFactorRedirect?: boolean };
	'GET auth/passkey/generate-authenticate-options': PublicKeyCredentialRequestOptionsJSON;
	'GET auth/passkey/generate-register-options': PublicKeyCredentialCreationOptionsJSON;
	'POST auth/two-factor/enable': { totpURI: string; backupCodes: string[] };
	'POST auth/two-factor/generate-backup-codes': { backupCodes: string[] };

	'POST invite': { email: string };
	'POST invite/passkey': PublicKeyCredentialCreationOptionsJSON;
	'POST shared': { href: string };
	'POST sso': { url: string };

	'GET assets': AssetList;
	'POST assets': { handle: string };
	'PUT assets/*': { handle: string };
	'GET assets/*': ContainerSettings;
	'GET assets/*/duplicates': DuplicateRow[][];
	'POST assets/*/folders': { folder: string };
	'PUT assets/*/folders': { folder: string };
	'POST assets/*/move': { moved: AssetRow[] };
	'GET assets/*/files/*/uses': Uses;
	'POST assets/*/files/*/rename': AssetRow;
	'POST assets/*/files/*/copy': AssetRow;
	'PUT assets/*/files/*/edit': AssetRow;
	'GET assets/*/files/*/versions': VersionRow[];
	'GET assets/*/files/*/description': AssetDescription;
	'PUT assets/*/files/*/description': AssetDescription;
	'GET assets/deleted': DeletedAssetList;
	'POST assets/deleted/*/restore': AssetRow;

	'GET blueprints': BlueprintList;
	'GET blueprints/fieldsets': FieldsetList;
	'POST blueprints/fieldsets': BlueprintView;
	'GET blueprints/fieldsets/*': BlueprintView;
	'PUT blueprints/fieldsets/*': BlueprintView;
	'GET blueprints/fieldsets/*/usage': FieldsetUsage;
	'POST blueprints/fieldsets/*/check': BlueprintCheck;

	'GET collections': CollectionList;
	'POST collections': CreatedCollection;
	'GET collections/pages/tree': PageTree;
	'GET collections/pages/layouts': LayoutChoices;
	'GET collections/*/settings': CollectionSettings;
	'PUT collections/*/settings': CollectionSettings;
	'GET collections/*/entries': EntryList;
	'POST collections/*/entries': { key: string };
	'GET collections/*/entries/*': EntryView;
	'GET collections/*/entries/*/preview': PreviewAddress;
	'GET collections/*/entries/*/seo': PageSeo;
	'GET collections/*/entries/*/checks': PageChecks;
	'GET collections/*/entries/*/review': EntryReview;
	'GET collections/*/entries/*/reviewers': Reviewer[];
	'GET collections/*/entries/*/shares': ShareView[];
	'POST collections/*/entries/*/shares': CreatedShare;
	'DELETE collections/*/entries/*/shares': ShareView[];
	'POST collections/*/entries/*/apply': EntryVersions;
	'POST collections/*/entries/*/publish-reviewed': EntryVersions;
	'POST collections/*/entries/*/refresh-review': { review: ReviewView };
	'POST collections/*/entries/*/request-review': { review: ReviewView };
	'POST collections/*/entries/*/decide-review': { review?: ReviewView };
	'POST collections/*/entries/*/withdraw-review': { review?: ReviewView };
	'GET collections/*/deleted': DeletedList;
	'GET collections/*/deleted/*': DeletedRow;

	'GET dashboard': DashboardView;
	'PUT dashboard': DashboardView;
	'POST dashboard/setup': DashboardView;
	'GET entries': AllEntries;

	'GET forms': FormList;
	'GET forms/*': FormView;
	'PUT forms/*': FormView;
	'GET forms/*/usage': Uses;
	'POST forms/*/check': FormCheck;
	'GET forms/*/submissions': SubmissionList;
	'GET forms/*/submissions/*': SubmissionView;
	'POST forms/*/submissions/export': PreparedExport;
	'POST forms/*/submissions/change': { changed: number };
	'GET forms/*/submissions/*/erase': ErasePlan;
	'POST forms/*/submissions/*/erase': { erased: number };
	'POST forms/*/submissions/*/retry': { delivery: DeliveryState };

	'GET git': GitView;
	'GET git/ahead': { ahead?: number };
	'POST git/commit': GitPush;
	'POST git/push': GitPush;
	'POST git/refresh': GitRefresh;

	'GET groups': GroupList;
	'POST groups': { handle: string };
	'GET groups/*': GroupView;
	'PUT groups/*': GroupView;

	'GET git/file': GitFile;
	'GET roles': RoleList;
	'GET roles/*/users': RoleUser[];

	'GET notifications': NotificationView[];
	'GET profile': ProfileView;
	'PUT profile': { name: string };
	'POST roles': { handle: string };
	'GET roles/*': RoleView;
	'PUT roles/*': RoleView;
	'GET search': SearchData;
	'GET settings': SettingsView;
	'PUT settings': SettingsView;
	'DELETE settings/deleted-sites/*': SettingsView;
	'GET sources': SourcesView;

	'GET seo/settings': SeoSettingsView;
	'POST seo/settings/lease': LeaseView;
	'POST seo/settings/robots': RobotsView;
	'POST seo/settings/preview': SeoPreview;
	'GET seo/owners': SeoOwnerList;
	'GET seo/redirects': RedirectList;

	'GET styles': StyleLibrary;
	'GET styles/samples': SampleChoices;
	'GET styles/drafts': VariablesReview;
	'POST styles/drafts/publish': StyleLibrary;

	'GET taxonomies': TaxonomyList;
	'GET taxonomies/*': TermList;
	'GET taxonomies/*/uses': Uses;
	'GET taxonomies/*/terms/*/uses': Uses;
	'POST taxonomies/*/terms': TermRow;
	'PUT taxonomies/*/terms/*': TermRow;
	'POST taxonomies/*/seo': Record<string, PageSeo>;

	'GET users': UserList;
	'POST users/invitations': InvitationLink;
	'POST users/invitations/*': InvitationLink;
	'GET users/*': UserView;
	'PUT users/*': UserView;
	'GET users/*/entries': UserEntries;
	'POST users/*/enable': UserView;
	'POST users/*/disable': UserView;
	'POST users/*/end-sessions': UserView;

	'GET components': ComponentList;
	'GET components/*': ComponentView;
	'GET components/*/usage': StyleUsage;
	'POST components/*/preview': DemoPreview;
	'GET utilities': UtilitiesView;
	'POST utilities/cache': UtilitiesView;
	'GET utilities/logs': LogPage;
	'GET utilities/sessions': SessionRow[];
	'DELETE utilities/sessions/*': SessionRow[];
	'GET utilities/updates': UpdateView;
}

/** Routes that are the same for globals and menus, for both kinds of layouts or of styles. */
type Areas = {
	[Area in SetArea as `GET ${Area}/*/impact`]: Impact;
} & {
	[Area in SetArea as `GET ${Area}/*/review`]: GlobalReview;
} & {
	[Area in SetArea as `POST ${Area}/*/apply`]: EntryVersions;
} & {
	[Area in LayoutArea as `GET ${Area}`]: TemplateList;
} & {
	[Area in LayoutArea as `POST ${Area}/*/lease`]: LeaseView;
} & {
	[Area in LayoutArea as `GET ${Area}/*/samples`]: TemplateSamples;
} & {
	[Area in LayoutArea as `GET ${Area}/*/variants/*`]: TemplateView;
} & {
	[Area in LayoutArea as `GET ${Area}/*/variants/*/review`]: VariantReview;
} & {
	[Area in LayoutArea as `POST ${Area}/*/variants/*/preview`]: TemplatePreview;
} & {
	[
		Kind in StyleKind as
			| `PUT styles/${Kind}/*`
			| `POST styles/${Kind}/*`
			| `DELETE styles/${Kind}/*`
			| `DELETE styles/${Kind}/*/draft`
			| `POST styles/${Kind}/*/publish`
	]: StyleLibrary;
} & {
	[Kind in StyleKind as `POST styles/${Kind}/*/review`]: StyleReview;
} & {
	[Kind in StyleKind as `GET styles/${Kind}/*/usage`]: StyleUsage;
} & {
	[Kind in StyleKind as `POST styles/${Kind}/*/preview`]: StyleTrial;
} & {
	[Kind in StyleKind as `POST styles/${Kind}/*/lease`]: LeaseView;
};

type Owners = {
	[
		Area in Exclude<BlueprintOwner, 'fieldsets'> as
			`GET blueprints/${Area}/*` | `PUT blueprints/${Area}/*`
	]: BlueprintView;
} & {
	[
		Area in Exclude<BlueprintOwner, 'fieldsets'> as `POST blueprints/${Area}/*/check`
	]: BlueprintCheck;
} & {
	[Kind in SeoKind as `GET seo/${Kind}/*` | `PUT seo/${Kind}/*`]: SeoDefaultsView;
} & {
	[Kind in SeoKind as `POST seo/${Kind}/*/preview`]: SeoPreview;
};

/** Parts of the addresses of what has a draft. */
type Draft = 'collections/*/entries/*' | `${SetArea}/*` | `${LayoutArea}/*/variants/*`;

type Drafts = {
	[
		Place in Draft as `PUT ${Place}` | `DELETE ${Place}/draft` | `POST ${Place}/publish`
	]: EntryVersions;
} & {
	[Place in Draft as `POST ${Place}/live`]: EditAnswer;
} & {
	[Place in Draft as `GET ${Place}/activity`]: ActivityAnswer;
} & {
	[Place in Draft as `GET ${Place}/inside`]: InsideAnswer;
} & {
	[
		Place in Draft as
			`POST ${Place}/save-copy` | `POST ${Place}/resolve-copy` | `POST ${Place}/restore-copy`
	]: CopyState;
};

interface Sets {
	'GET templates/*/usage': TemplateUsage;
	'GET templates/*/variants/*/usage': TemplateUsage;
	'GET sections/*/usage': SectionUsage;
	'GET sections/*/variants/*/usage': SectionUsage;
	'GET globals': GlobalList;
	'GET navigation': MenuList;
	'GET globals/*': GlobalView;
	'GET navigation/*': MenuView;
	'GET entries/choices': EntryChoices;
	'GET navigation/*/targets': TargetChoices;
	'GET globals/*/samples': SampleChoices;
	'POST globals/*/preview': SetPreview;
	'POST navigation/*/preview': SetPreview;
}

export type ApiRoutes = Fixed & Areas & Drafts & Owners & Sets;

/** A part that is not one fixed text, such as a handle, becomes `*`. */
type Part<Text extends string> = {} extends Record<Text, 1> ? '*' : Text;

type Parts<Address extends string> = Address extends `${infer Head}/${infer Rest}`
	? `${Part<Head>}/${Parts<Rest>}`
	: Part<Address>;

type Key<Address extends string> = Address extends `${infer Before}?${string}`
	? Parts<Before>
	: Parts<Address>;

type Listed<Route extends string> = Route extends keyof ApiRoutes ? ApiRoutes[Route] : unknown;

/**
 * What the server answers. `unknown` where the route is not listed or the address is only a
 * `string`: such an address needs `as const` or a type of its own, like `EntryAddress`.
 */
export type ApiAnswer<
	Method extends ApiMethod,
	Address extends string,
> = Listed<`${Method} ${Key<Address>}`>;
