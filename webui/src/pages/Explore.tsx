import { useMemo, useState } from 'react';
import { GraphCanvas, type GraphController } from '@/components/explorationPage/graph/GraphCanvas';
import type { NodeType } from '@/components/explorationPage/graph/nodeTypeColors';
import { TableType } from '@/enums/datasources';
import { ExplorationLayer } from '@/enums/exploration';
import type { ExplorationGraph } from '@/types/exploration';
import { enc, get, type DataGraphDto, type SemanticGraphDto } from '../api';
import { go, useLoad } from '../hooks';
import { fmt, t } from '../i18n';
import { ErrorBox, Loading, Status, Tag } from '../ui';

const NO_KINDS: ReadonlySet<NodeType> = new Set();
const NO_IDS: ReadonlySet<string> = new Set();
const noop = () => {};

const tableType = (v: string): TableType =>
	v === 'view' ? TableType.VIEW : v === 'materialized view' ? TableType.MATERIALIZED_VIEW : TableType.BASE_TABLE;

/** Server DTOs (snake_case) to the client shape NVIDIA's GraphCanvas draws. */
const semanticGraph = (dto: SemanticGraphDto): ExplorationGraph => ({
	nodes: dto.nodes.map((n) => ({
		id: n.id,
		name: n.name,
		description: n.description,
		synonyms: n.synonyms,
		zones: [],
		layer: ExplorationLayer.Semantic,
		nodeType: 'term',
		relationshipCount: n.relationship_count,
		columnAttributesCount: n.column_attributes_count,
		sqlAttributesCount: n.sql_attributes_count,
	})),
	links: dto.links.map((l) => ({ source: l.source, target: l.target, queries: [], relationshipTypes: l.relationship_types })),
});

const dataGraph = (dto: DataGraphDto): ExplorationGraph => ({
	nodes: dto.nodes.map((n) => ({
		id: n.id,
		name: n.name,
		description: n.description,
		layer: ExplorationLayer.Data,
		nodeType: tableType(n.table_type),
		relationshipCount: n.relationship_count,
		databaseId: n.database_id,
		databaseName: n.database_name,
		schemaId: n.schema_id,
		schemaName: n.schema_name,
		columnsCount: n.columns_count,
		sqlCount: 0,
		termsCount: n.terms_count,
		zones: [],
	})),
	links: dto.links.map((l) => ({
		source: l.source,
		target: l.target,
		queries: l.queries,
		viaForeignKey: l.via_foreign_key,
		foreignKeys: l.foreign_keys.map((f) => ({
			sourceColumn: f.source_column,
			targetColumn: f.target_column,
			sourceSampleValues: f.source_sample_values,
			targetSampleValues: f.target_sample_values,
		})),
		relationshipTypes: l.relationship_types,
	})),
});

export const Explore = ({ layer }: { layer: 'semantic' | 'data' }) => {
	const [proposed, setProposed] = useState(false);
	const [allTables, setAllTables] = useState(false);
	const [active, setActive] = useState<string | null>(null);
	const [edge, setEdge] = useState<string | null>(null);
	const [controller, setController] = useState<GraphController | null>(null);
	const sem = useLoad(
		() => (layer === 'semantic' ? get<{ data: SemanticGraphDto }>('exploration/semantic-graph', { limit: 2000 }).then((r) => r.data) : null),
		[layer],
	);
	const data = useLoad(
		() =>
			layer === 'data'
				? get<{ data: DataGraphDto }>('exploration/graph', { limit: 2000, include_proposed: proposed, all_tables: allTables }).then((r) => r.data)
				: null,
		[layer, proposed, allTables],
	);
	const graph = useMemo(
		() => (layer === 'semantic' ? (sem.data ? semanticGraph(sem.data) : null) : data.data ? dataGraph(data.data) : null),
		[layer, sem.data, data.data],
	);
	const dto = layer === 'semantic' ? sem.data : data.data;
	const error = layer === 'semantic' ? sem.error : data.error;
	const select = (id: string | null) => {
		setActive(id);
		setEdge(null);
	};
	const zoom = (factor: number) => controller && void controller.getCamera().animate({ ratio: controller.getCamera().ratio / factor }, { duration: 200 });
	const reset = () => {
		if (!controller) return;
		controller.resetExtent();
		void controller.getCamera().animatedReset({ duration: 200 });
	};
	return (
		<div className="explore">
			<div className="toolbar">
				<div className="seg">
					<button className={layer === 'semantic' ? 'on' : ''} onClick={() => (select(null), go('explore', 'semantic'))}>
						{t.semanticLayer}
					</button>
					<button className={layer === 'data' ? 'on' : ''} onClick={() => (select(null), go('explore', 'data'))}>
						{t.dataLayer}
					</button>
				</div>
				{layer === 'data' && (
					<>
						<label>
							<input type="checkbox" checked={proposed} onChange={(e) => setProposed(e.target.checked)} /> {t.includeProposed}
						</label>
						<label>
							<input type="checkbox" checked={allTables} onChange={(e) => setAllTables(e.target.checked)} /> {t.allTables}
						</label>
					</>
				)}
				<span className="muted small">{t.clickHint}</span>
				<span className="grow" />
				<button className="btn" onClick={() => zoom(1.25)} title={t.zoomIn}>
					+
				</button>
				<button className="btn" onClick={() => zoom(0.8)} title={t.zoomOut}>
					−
				</button>
				<button className="btn" onClick={reset}>
					{t.fit}
				</button>
			</div>
			<ErrorBox error={error} />
			{dto?.truncated && <div className="warn">{fmt(t.truncated, { n: dto.nodes.length, t: dto.total_nodes })}</div>}
			<div className="canvas-wrap">
				{!graph ? (
					<Loading />
				) : graph.nodes.length === 0 ? (
					<div className="muted pad">{t.emptyGraph}</div>
				) : (
					<GraphCanvas
						graph={graph}
						activeNodeId={active}
						highlightedPath={null}
						hiddenKinds={NO_KINDS}
						hiddenSchemaIds={NO_IDS}
						visibleTermIds={null}
						visibleDataIds={null}
						showDetails
						showEdges
						onSelectNode={select}
						onSelectEdge={(id) => (setEdge(id), setActive(null))}
						onClickNode={select}
						onDoubleClickNode={noop}
						onHoverNode={noop}
						onHoverEdge={noop}
						onOpenConnection={(id) => (setEdge(id), setActive(null))}
						onControllerChange={setController}
					/>
				)}
				{(active || edge) && dto && (
					<div className="side">
						<button className="close" onClick={() => select(null)}>
							×
						</button>
						{layer === 'semantic' && sem.data && <SemanticSide dto={sem.data} active={active} edge={edge} />}
						{layer === 'data' && data.data && <DataSide dto={data.data} active={active} edge={edge} />}
					</div>
				)}
			</div>
		</div>
	);
};

const SemanticSide = ({ dto, active, edge }: { dto: SemanticGraphDto; active: string | null; edge: string | null }) => {
	const byId = new Map(dto.nodes.map((n) => [n.id, n]));
	if (edge) {
		const link = dto.links.find((l) => `${l.source}:${l.target}` === edge);
		if (!link) return null;
		return (
			<div>
				<h3>
					{byId.get(link.source)?.name} — {byId.get(link.target)?.name}
				</h3>
				{link.kinds.map((k) => (
					<Tag key={k}>{t[k as 'join'] ?? k}</Tag>
				))}
				{link.relations.map((r) => (
					<div key={r.id}>
						{byId.get(r.source)?.name} <code>{r.relation}</code> {byId.get(r.target)?.name} <Status value={r.status} />
					</div>
				))}
				{link.joins.map((j) => (
					<div key={j} className="small">
						<code>{j}</code>
					</div>
				))}
			</div>
		);
	}
	const n = active ? byId.get(active) : null;
	if (!n) return null;
	const links = dto.links.filter((l) => l.source === n.id || l.target === n.id);
	return (
		<div>
			<h3>
				{n.name} <Status value={n.status} />
			</h3>
			{n.description && <p className="desc">{n.description}</p>}
			<div className="small muted">
				{t.columnAttributes} {n.column_attributes_count} · {t.sqlAttributes} {n.sql_attributes_count} · {t.relatedTerms} {n.relationship_count}
			</div>
			<ul className="plain">
				{links.map((l) => {
					const other = byId.get(l.source === n.id ? l.target : l.source);
					return (
						<li key={`${l.source}:${l.target}`}>
							{other?.name}{' '}
							{l.kinds.map((k) => (
								<Tag key={k}>{t[k as 'join'] ?? k}</Tag>
							))}
						</li>
					);
				})}
			</ul>
			<a className="btn" href={`#/terms/${enc(n.id)}`}>
				{t.openTerm}
			</a>
		</div>
	);
};

const DataSide = ({ dto, active, edge }: { dto: DataGraphDto; active: string | null; edge: string | null }) => {
	const byId = new Map(dto.nodes.map((n) => [n.id, n]));
	if (edge) {
		const link = dto.links.find((l) => `${l.source}:${l.target}` === edge);
		if (!link) return null;
		const s = byId.get(link.source);
		const tg = byId.get(link.target);
		return (
			<div>
				<h3>
					{s?.name} — {tg?.name}
				</h3>
				{link.foreign_keys.map((f) => (
					<div key={f.relationship_id} className="card">
						<code>
							{s?.name}.{f.source_column} = {tg?.name}.{f.target_column}
						</code>{' '}
						<Status value={f.status} />
					</div>
				))}
			</div>
		);
	}
	const n = active ? byId.get(active) : null;
	if (!n) return null;
	return (
		<div>
			<h3>
				{n.schema_name ? `${n.schema_name}.` : ''}
				{n.name}
			</h3>
			<div className="small muted">{n.database_name}</div>
			{n.description && <p className="desc">{n.description}</p>}
			<div className="small muted">
				{t.columns} {n.columns_count} · {t.termsCount} {n.terms_count} · {t.joins} {n.relationship_count}
			</div>
			<a className="btn" href={`#/catalog/${enc(n.database_id)}/${enc(n.schema_id)}/${enc(n.id)}`}>
				{t.openTable}
			</a>
		</div>
	);
};
