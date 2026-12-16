// Stand-in for the graph-shape types of NVIDIA Auto Ontology's frontend/types/exploration.ts
// (same field names, so the copied GraphCanvas compiles unchanged).
import type { TableType } from '@/enums/datasources';
import type { ExplorationLayer } from '@/enums/exploration';
import type { Term, TermZone } from '@/types/terms';

export type ExplorationTermNode = Omit<Term, 'name_certified' | 'description_certified' | 'certification'> & {
	layer: ExplorationLayer.Semantic;
	nodeType: 'term';
	relationshipCount: number;
	columnAttributesCount: number;
	sqlAttributesCount: number;
};

export type ExplorationDataNode = {
	id: string;
	name: string;
	description: string | null;
	layer: ExplorationLayer.Data;
	nodeType: TableType;
	relationshipCount: number;
	databaseId: string;
	databaseName: string;
	schemaId: string;
	schemaName: string;
	columnsCount: number;
	sqlCount: number;
	termsCount: number;
	zones: TermZone[];
	tagIds?: string[];
};

export type ExplorationNode = ExplorationTermNode | ExplorationDataNode;

export type ExplorationForeignKey = {
	sourceColumn: string;
	targetColumn: string;
	sourceSampleValues: string[] | null;
	targetSampleValues: string[] | null;
};

export type ExplorationLink = {
	source: string;
	target: string;
	queries: string[];
	viaForeignKey?: boolean;
	foreignKeys?: ExplorationForeignKey[];
	relationshipTypes: string[];
};

export type ExplorationGraph = {
	nodes: ExplorationNode[];
	links: ExplorationLink[];
};
