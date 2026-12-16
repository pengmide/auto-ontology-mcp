// The page is served at <prefix>/ui/ and the API at <prefix>/api/, where <prefix> is empty or
// /<token>; resolving against the page keeps whatever prefix the bookmark has.
export class ApiError extends Error {
	constructor(public status: number, message: string) {
		super(message);
	}
}

export const apiUrl = (path: string, params?: Record<string, string | number | boolean | undefined | null>) => {
	const url = new URL(`../api/${path}`, window.location.href.split('#')[0]);
	for (const [k, v] of Object.entries(params ?? {})) {
		if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
	}
	return url.toString();
};

export async function get<T>(path: string, params?: Record<string, string | number | boolean | undefined | null>): Promise<T> {
	const res = await fetch(apiUrl(path, params), { headers: { Accept: 'application/json' } });
	if (!res.ok) {
		let detail = res.statusText;
		try {
			const body = await res.json();
			detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail ?? body);
		} catch {
			/* keep statusText */
		}
		throw new ApiError(res.status, detail);
	}
	return res.json() as Promise<T>;
}

export const enc = encodeURIComponent;

// ---- response shapes (see src/auto_ontology_mcp/web_api.py)
export type TableRef = {
	id: string;
	name: string;
	schema_id: string;
	schema_name: string;
	database_id: string;
	database_name: string | null;
	table_type: string;
	relationship?: string;
};

export type TermItem = {
	id: string;
	name: string;
	description: string | null;
	synonyms: string[];
	status: string;
	kind: string;
	database_id: string;
	database_name: string | null;
	table: TableRef | null;
	schema_names: string[];
};

export type TermList = {
	terms: TermItem[];
	total: number;
	column_attribute_counts: { term_id: string; count: number }[];
	sql_attribute_counts: { term_id: string; count: number }[];
	related_counts: { term_id: string; count: number }[];
};

export type SemanticLink = {
	source: string;
	target: string;
	relationship_types: string[];
	kinds: string[];
	joins: string[];
	relations: { id: string; source: string; relation: string; target: string; status: string }[];
};

export type TermDetail = TermItem & {
	note: string | null;
	body: string | null;
	certified_at: string | null;
	created: string | null;
	modified: string | null;
	tables: TableRef[];
	related_terms: (SemanticLink & { id: string; name: string; description: string | null })[];
};

export type ColumnAttribute = {
	id: string;
	name: string;
	description: string | null;
	synonyms: string[];
	source_column: string;
	datatype: string | null;
	table_id: string;
	table_name: string | null;
	schema_name: string | null;
	sample_values: string[] | null;
	pii: boolean;
	referenced_columns: { id: string; column_name: string; table_name: string }[];
};

export type SqlAttribute = {
	id: string;
	name: string;
	description: string | null;
	expression: string;
	kind: string;
	source: string | null;
	status: string;
	validation: unknown;
	term_id: string;
	term_name: string | null;
};

export type Db = { id: string; name: string; dialect: string | null; description: string | null; pulled: string | null; num_of_schemas: number; num_of_terms: number };
export type Schema = { id: string; schema_name: string; tables_count: number; modeled_tables_count: number; columns_count: number; mapped_columns_count: number };
export type TableSummary = TableRef & { description: string | null; row_count: number | null; columns_count: number; terms_count: number; mapped_columns_count: number };
export type Column = {
	id: string;
	ordinal_position: number | null;
	column_name: string;
	data_type: string | null;
	description: string | null;
	sample_values: string[] | null;
	pii: boolean;
	is_nullable: boolean | null;
	is_unique: boolean | null;
	attributes: { id: string; term_id: string; term_name: string; display_name: string }[];
};
export type TableColumns = TableRef & { table_name: string; description: string | null; columns_count: number; columns: Column[] };

export type Relationship = {
	id: string;
	source_table_id: string;
	source_schema: string;
	source_table: string;
	source_column: string;
	target_table_id: string;
	target_schema: string;
	target_table: string;
	target_column: string;
	origin: string;
	status: string;
	confidence: number | null;
	evidence: unknown;
	cardinality: string | null;
	role: string | null;
	is_default: boolean;
};

export type TermRelation = {
	id: string;
	source_term_id: string;
	source_term: string | null;
	relation: string;
	target_term_id: string;
	target_term: string | null;
	description: string | null;
	status: string;
	evidence: unknown;
	valid_from: string | null;
	valid_until: string | null;
};

export type Change = { seq: number; at: string; entity_type: string; entity_id: string | null; action: string; subject: string; detail: unknown };

export type Meta = { version: string; revision: number; counts: Record<string, number> };

export type DataGraphDto = {
	nodes: {
		id: string;
		name: string;
		description: string | null;
		table_type: string;
		database_id: string;
		database_name: string;
		schema_id: string;
		schema_name: string;
		columns_count: number;
		terms_count: number;
		relationship_count: number;
	}[];
	links: {
		source: string;
		target: string;
		queries: string[];
		via_foreign_key: boolean;
		foreign_keys: { relationship_id: string; status: string; source_column: string; target_column: string; source_sample_values: string[] | null; target_sample_values: string[] | null }[];
		relationship_types: string[];
		statuses: string[];
	}[];
	total_nodes: number;
	truncated: boolean;
};

export type SemanticGraphDto = {
	nodes: {
		id: string;
		name: string;
		description: string | null;
		synonyms: string[];
		relationship_count: number;
		column_attributes_count: number;
		sql_attributes_count: number;
		status: string;
		kind: string;
	}[];
	links: SemanticLink[];
	total_nodes: number;
	truncated: boolean;
};
