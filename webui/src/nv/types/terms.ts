// Stand-in for the parts of NVIDIA Auto Ontology's frontend/types/terms.ts the graph types use.
export type TermZone = {
	id: string;
	name: string;
	color: string | null;
	enabled: boolean;
};

export type Term = {
	id: string;
	name: string;
	description: string | null;
	synonyms: string[];
	zones: TermZone[];
	name_certified: boolean;
	description_certified: boolean;
	certification: string;
};
