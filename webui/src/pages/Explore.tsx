import { useEffect, useMemo, useRef, useState } from "react";
import {
  GraphCanvas,
  type GraphController,
  type ExpansionNodeInput,
  type ExpansionEdgeInput,
  type HoveredNode,
} from "@/components/explorationPage/graph/GraphCanvas";
import {
  NODE_TYPE_ACCENT_COLOR,
  type NodeType,
} from "@/components/explorationPage/graph/nodeTypeColors";
import { TableType } from "@/enums/datasources";
import { ExplorationLayer } from "@/enums/exploration";
import type { ExplorationGraph } from "@/types/exploration";
import {
  enc,
  get,
  type DataGraphDto,
  type SemanticGraphDto,
  type TermDetail,
  type TableColumns,
  type ColumnAttribute,
  type SqlAttribute,
} from "../api";
import { go, useLoad } from "../hooks";
import { fmt, t } from "../i18n";
import { ErrorBox, Loading, Description, Status, Tag } from "../ui";

const NO_IDS: ReadonlySet<string> = new Set();
type ObjectInfo = {
  id: string;
  name: string;
  kind: NodeType;
  description?: string | null;
  href?: string;
  synonyms?: string[];
};
const kindLabel = (kind: NodeType) =>
  ({
    term: t.terms,
    table: t.tablesCol,
    view: t.view,
    materializedView: t.materializedView,
    schema: t.schema,
    column: t.column,
    columnAttribute: t.columnAttribute,
    sqlAttribute: t.sqlAttribute,
    sql: t.expression,
    customAnalysis: t.kind,
  })[kind];

const tableType = (v: string): TableType =>
  v === "view"
    ? TableType.VIEW
    : v === "materialized view"
      ? TableType.MATERIALIZED_VIEW
      : TableType.BASE_TABLE;

/** Server DTOs (snake_case) to the client shape NVIDIA's GraphCanvas draws. */
const semanticGraph = (dto: SemanticGraphDto): ExplorationGraph => ({
  nodes: dto.nodes.map((n) => ({
    id: n.id,
    name: n.name,
    description: n.description,
    synonyms: n.synonyms,
    zones: [],
    layer: ExplorationLayer.Semantic,
    nodeType: "term",
    relationshipCount: n.relationship_count,
    columnAttributesCount: n.column_attributes_count,
    sqlAttributesCount: n.sql_attributes_count,
  })),
  links: dto.links.map((l) => ({
    source: l.source,
    target: l.target,
    queries: [],
    relationshipTypes: l.relationship_types,
  })),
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

export const Explore = ({ layer }: { layer: "semantic" | "data" }) => {
  const [query, setQuery] = useState("");
  const [hiddenKinds, setHiddenKinds] = useState<ReadonlySet<NodeType>>(
    new Set(),
  );
  const [showEdges, setShowEdges] = useState(true);
  const [hover, setHover] = useState<HoveredNode | null>(null);
  const [extra, setExtra] = useState<Record<string, ObjectInfo>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [expandError, setExpandError] = useState<string | null>(null);
  const expansionEdges = useRef(new Map<string, ExpansionEdgeInput>());
  const pending = useRef(new Map<string, symbol>());
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [proposed, setProposed] = useState(false);
  const [allTables, setAllTables] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [edge, setEdge] = useState<string | null>(null);
  const [controller, setController] = useState<GraphController | null>(null);
  const sem = useLoad(
    () =>
      layer === "semantic"
        ? get<{ data: SemanticGraphDto }>("exploration/semantic-graph", {
            limit: 2000,
          }).then((r) => r.data)
        : null,
    [layer],
  );
  const data = useLoad(
    () =>
      layer === "data"
        ? get<{ data: DataGraphDto }>("exploration/graph", {
            limit: 2000,
            include_proposed: proposed,
            all_tables: allTables,
          }).then((r) => r.data)
        : null,
    [layer, proposed, allTables],
  );
  const graph = useMemo(
    () =>
      layer === "semantic"
        ? sem.data
          ? semanticGraph(sem.data)
          : null
        : data.data
          ? dataGraph(data.data)
          : null,
    [layer, sem.data, data.data],
  );
  const objects = useMemo(() => {
    const map: Record<string, ObjectInfo> = {};
    for (const n of sem.data?.nodes ?? [])
      map[n.id] = { ...n, kind: "term", href: `#/terms/${enc(n.id)}` };
    for (const n of data.data?.nodes ?? [])
      map[n.id] = {
        ...n,
        kind:
          tableType(n.table_type) === TableType.BASE_TABLE
            ? "table"
            : n.table_type === "view"
              ? "view"
              : "materializedView",
        href: `#/catalog/${enc(n.database_id)}/${enc(n.schema_id)}/${enc(n.id)}`,
      };
    return { ...map, ...extra };
  }, [sem.data, data.data, extra]);
  useEffect(() => {
    pending.current.clear();
    if (clickTimer.current) clearTimeout(clickTimer.current);
    expansionEdges.current.clear();
    setExpanded(new Set());
    setExtra({});
    setActive(null);
    setEdge(null);
    setHover(null);
  }, [graph]);
  useEffect(
    () => () => {
      pending.current.clear();
      if (clickTimer.current) clearTimeout(clickTimer.current);
    },
    [],
  );
  const toggleExpansion = async (id: string) => {
    if (!controller) return;
    if (expanded.has(id)) {
      pending.current.delete(id);
      const dropped = controller.removeExpansion(id) ?? [];
      setExpanded((old) => {
        const n = new Set(old);
        n.delete(id);
        return n;
      });
      setExtra((old) =>
        Object.fromEntries(
          Object.entries(old).filter(([key]) => !dropped.includes(key)),
        ),
      );
      if (dropped.includes(active ?? "")) setActive(id);
      return;
    }
    const object = objects[id];
    if (
      !object ||
      !["term", "table", "view", "materializedView"].includes(object.kind)
    )
      return;
    const ticket = Symbol();
    pending.current.set(id, ticket);
    setExpanded((old) => new Set(old).add(id));
    setExpandError(null);
    try {
      const nodes: ExpansionNodeInput[] = [];
      const edges: ExpansionEdgeInput[] = [];
      const info: Record<string, ObjectInfo> = {};
      const add = (o: ObjectInfo, from = id) => {
        info[o.id] = o;
        nodes.push({ id: o.id, kind: o.kind, label: o.name });
        edges.push({ source: from, target: o.id });
      };
      if (object.kind === "term") {
        const [term, attrs, sqls] = await Promise.all([
          get<{ data: TermDetail }>(`terms/${enc(id)}`).then((r) => r.data),
          get<{ data: ColumnAttribute[] }>(
            `terms/${enc(id)}/column-attributes`,
          ).then((r) => r.data),
          get<{ data: SqlAttribute[] }>(`terms/${enc(id)}/sql-attributes`).then(
            (r) => r.data,
          ),
        ]);
        term.tables.forEach((tb) =>
          add({
            id: tb.id,
            name: tb.name,
            kind:
              tb.table_type === "view"
                ? "view"
                : tb.table_type === "materialized view"
                  ? "materializedView"
                  : "table",
            href: `#/catalog/${enc(tb.database_id)}/${enc(tb.schema_id)}/${enc(tb.id)}`,
          }),
        );
        term.related_terms.forEach((r) =>
          add({
            id: r.id,
            name: r.name,
            kind: "term",
            description: r.description,
            href: `#/terms/${enc(r.id)}`,
          }),
        );
        attrs.forEach((a) =>
          add({
            id: `attribute:${a.id}`,
            name: a.name,
            kind: "columnAttribute",
            description: a.description,
            href: `#/terms/${enc(id)}`,
          }),
        );
        sqls.forEach((a) =>
          add({
            id: `sql:${a.id}`,
            name: a.name,
            kind: "sqlAttribute",
            description: a.description,
            href: `#/terms/${enc(id)}`,
          }),
        );
      } else {
        const [table, details] = await Promise.all([
          get<{ data: TableColumns }>(`datasources/columns/${enc(id)}`).then(
            (r) => r.data,
          ),
          get<{
            data: {
              terms: { id: string; name: string; description: string | null }[];
              terms_total: number;
            };
          }>(`exploration/tables/${enc(id)}/details`).then(
            (r) => r.data,
          ),
        ]);
        const href = `#/catalog/${enc(table.database_id)}/${enc(table.schema_id)}/${enc(id)}`;
        add({
          id: `schema:${table.schema_id}`,
          name: table.schema_name || "(default)",
          kind: "schema",
          href: `#/catalog/${enc(table.database_id)}/${enc(table.schema_id)}`,
        });
        table.columns.forEach((c) =>
          add({
            id: `column:${c.id}`,
            name: c.column_name,
            kind: "column",
            description: c.description,
            href,
          }),
        );
        details.terms.forEach((term) =>
          add({ ...term, kind: "term", href: `#/terms/${enc(term.id)}` }),
        );
      }
      if (pending.current.get(id) !== ticket) return;
      controller.addExpansion(id, nodes, edges);
      // The canvas follows the growing extent; release a previous search zoom.

      void controller.getCamera().animatedReset({ duration: 350 });
      edges.forEach((e) =>
        expansionEdges.current.set(`${e.source}:${e.target}`, e),
      );
      setExtra((old) => ({ ...old, ...info }));
      pending.current.delete(id);
    } catch (e) {
      if (pending.current.get(id) !== ticket) return;
      pending.current.delete(id);
      setExpanded((old) => {
        const n = new Set(old);
        n.delete(id);
        return n;
      });
      setExpandError(
        `${t.graphError}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  };
  const results = query.trim()
    ? Object.values(objects)
        .filter(
          (n) =>
            !hiddenKinds.has(n.kind) &&
            [n.name, ...(n.synonyms ?? [])].some((x) =>
              x.toLowerCase().includes(query.trim().toLowerCase()),
            ),
        )
        .slice(0, 12)
    : [];
  const kinds = [...new Set(Object.values(objects).map((n) => n.kind))];
  const dto = layer === "semantic" ? sem.data : data.data;
  const error = layer === "semantic" ? sem.error : data.error;
  const select = (id: string | null) => {
    if (clickTimer.current) clearTimeout(clickTimer.current);
    setQuery("");
    setHover(null);
    setActive(id);
    setEdge(null);
  };
  const clickNode = (id: string) => {
    if (clickTimer.current) clearTimeout(clickTimer.current);
    // Opening the side panel resizes the canvas. Wait for the double-click
    // window so the node does not move out from under the second click.
    clickTimer.current = setTimeout(() => select(id), 350);
  };
  const doubleClickNode = (id: string) => {
    if (clickTimer.current) clearTimeout(clickTimer.current);
    select(id);
    void toggleExpansion(id);
  };
  const selectEdge = (id: string) => {
    setEdge(id);
    setActive(null);
    setHover(null);
  };
  const baseLink = graph?.links.find((l) => `${l.source}:${l.target}` === edge);
  const selectedLink =
    baseLink ??
    (edge ? expansionEdges.current.get(edge) : undefined);
  const highlightedPath = selectedLink
    ? { nodeIds: [selectedLink.source, selectedLink.target], edgeKeys: [edge!] }
    : null;
  const zoom = (factor: number) =>
    controller &&
    void controller
      .getCamera()
      .animate(
        { ratio: controller.getCamera().ratio / factor },
        { duration: 200 },
      );
  const reset = () => {
    if (!controller) return;
    controller.resetExtent();
    void controller.getCamera().animatedReset({ duration: 200 });
  };
  return (
    <div className="explore">
      <div className="toolbar">
        <div className="seg">
          <button
            className={layer === "semantic" ? "on" : ""}
            onClick={() => (select(null), go("explore", "semantic"))}
          >
            {t.semanticLayer}
          </button>
          <button
            className={layer === "data" ? "on" : ""}
            onClick={() => (select(null), go("explore", "data"))}
          >
            {t.dataLayer}
          </button>
        </div>
        {layer === "data" && (
          <>
            <label>
              <input
                type="checkbox"
                checked={proposed}
                onChange={(e) => setProposed(e.target.checked)}
              />{" "}
              {t.includeProposed}
            </label>
            <label>
              <input
                type="checkbox"
                checked={allTables}
                onChange={(e) => setAllTables(e.target.checked)}
              />{" "}
              {t.allTables}
            </label>
          </>
        )}
        <div className="graph-search">
          <input
            aria-label={t.locate}
            placeholder={t.locate}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <div
              className="search-results"
              role="listbox"
              aria-label={t.results}
            >
              {results.length ? (
                results.map((n) => (
                  <button
                    key={n.id}
                    role="option"
                    aria-selected={active === n.id}
                    onClick={() => {
                      select(n.id);
                      controller?.focusNode(n.id);
                    }}
                  >
                    <span
                      className="kind-swatch"
                      style={{ background: NODE_TYPE_ACCENT_COLOR[n.kind] }}
                    />
                    <span>
                      {n.name}
                      <small>{kindLabel(n.kind)}</small>
                    </span>
                  </button>
                ))
              ) : (
                <p className="muted small">{t.noItems}</p>
              )}
            </div>
          )}
        </div>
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
      <ErrorBox error={error ?? expandError} />
      {dto?.truncated && (
        <div className="warn">
          {fmt(t.truncated, { n: dto.nodes.length, t: dto.total_nodes })}
        </div>
      )}
      <div className="graph-legend">
        <span>{t.legend}</span>
        {kinds.map((kind) => (
          <button
            key={kind}
            className={hiddenKinds.has(kind) ? "off" : ""}
            aria-pressed={!hiddenKinds.has(kind)}
            onClick={() =>
              setHiddenKinds((old) => {
                const n = new Set(old);
                if (n.has(kind)) n.delete(kind);
                else n.add(kind);
                return n;
              })
            }
          >
            <span
              className="kind-swatch"
              style={{ background: NODE_TYPE_ACCENT_COLOR[kind] }}
            />
            {kindLabel(kind)}
          </button>
        ))}
        <span className="grow" />
        <label>
          <input
            type="checkbox"
            checked={showEdges}
            onChange={(e) => setShowEdges(e.target.checked)}
          />
          {t.showEdges}
        </label>
        {expanded.size > 0 && (
          <button
            onClick={() => {
              for (const id of expanded) controller?.removeExpansion(id);
              pending.current.clear();
              expansionEdges.current.clear();
              setExtra({});
              setExpanded(new Set());
              select(null);
            }}
          >
            {t.resetGraph} ({expanded.size})
          </button>
        )}
      </div>
      <div className={`canvas-wrap ${active || edge ? "has-selection" : ""}`}>
        <div className="graph-caption">
          <span className="eyebrow">
            {layer === "semantic" ? "SEMANTIC NETWORK" : "DATA NETWORK"}
          </span>
          <strong>
            {graph?.nodes.length ?? 0}{" "}
            {layer === "semantic" ? t.terms : t.tablesCol}{" "}
            <span>
              {" "}
              / {graph?.links.length ?? 0} {t.joins}
            </span>
          </strong>
        </div>
        <div className="graph-help">{t.graphHint}</div>
        {!graph ? (
          <Loading />
        ) : graph.nodes.length === 0 ? (
          <div className="muted pad">{t.emptyGraph}</div>
        ) : (
          <GraphCanvas
            graph={graph}
            activeNodeId={active}
            highlightedPath={highlightedPath}
            hiddenKinds={hiddenKinds}
            hiddenSchemaIds={NO_IDS}
            visibleTermIds={null}
            visibleDataIds={null}
            showDetails
            showEdges={showEdges}
            onSelectNode={select}
            onSelectEdge={selectEdge}
            onClickNode={clickNode}
            onDoubleClickNode={doubleClickNode}
            onHoverNode={setHover}
            onHoverEdge={setHover}
            onOpenConnection={selectEdge}
            onControllerChange={setController}
          />
        )}
        {hover && !active && !edge && (
          <div
            className="hover-card"
            style={{
              left: `max(12px, min(${hover.x + 56}px, calc(100% - 262px)))`,
              top: `max(12px, min(${hover.y + 48}px, calc(100% - 190px)))`,
            }}
          >
            <span className="eyebrow">
              {objects[hover.id] ? kindLabel(objects[hover.id].kind) : t.joins}
            </span>
            <strong>
              {objects[hover.id]?.name ??
                graph?.links
                  .filter((l) => `${l.source}:${l.target}` === hover.id)
                  .map(
                    (l) =>
                      `${objects[l.source]?.name} → ${objects[l.target]?.name}`,
                  )
                  .join("")}
            </strong>
            {objects[hover.id]?.description && (
              <p>
                {objects[hover.id].description!.slice(0, 120)}
                {objects[hover.id].description!.length > 120 ? "…" : ""}
              </p>
            )}
          </div>
        )}
        {(active || edge) && dto && (
          <div className="side">
            <button
              aria-label={t.clear}
              className="close"
              onClick={() => select(null)}
            >
              ×
            </button>
            {edge &&
              selectedLink &&
              !baseLink && (
                <>
                  <div className="eyebrow">{t.joins}</div>
                  <h3>
                    {objects[selectedLink.source]?.name} →{" "}
                    {objects[selectedLink.target]?.name}
                  </h3>
                  <p className="muted small">
                    {kindLabel(objects[selectedLink.source]?.kind ?? "term")} →{" "}
                    {kindLabel(objects[selectedLink.target]?.kind ?? "column")}
                  </p>
                </>
              )}
            {active &&
              objects[active] &&
              !dto.nodes.some((n) => n.id === active) && (
                <>
                  <div className="eyebrow">
                    {kindLabel(objects[active].kind)}
                  </div>
                  <h3>{objects[active].name}</h3>
                  {objects[active].description && (
                    <Description
                      key={active}
                      compact
                      text={objects[active].description!}
                    />
                  )}
                  {objects[active].href && (
                    <a className="btn" href={objects[active].href}>
                      {objects[active].kind === "term" ||
                      objects[active].kind.endsWith("Attribute")
                        ? t.openTerm
                        : t.openTable}{" "}
                      ↗
                    </a>
                  )}
                </>
              )}
            {active &&
              objects[active] &&
              ["term", "table", "view", "materializedView"].includes(
                objects[active].kind,
              ) && (
                <button
                  className="btn expand-button"
                  onClick={() => void toggleExpansion(active)}
                >
                  {expanded.has(active) ? t.collapseNode : t.expand}{" "}
                  {expanded.has(active) ? "−" : "+"}
                </button>
              )}
            {layer === "semantic" && sem.data && (
              <SemanticSide dto={sem.data} active={active} edge={edge} />
            )}
            {layer === "data" && data.data && (
              <DataSide dto={data.data} active={active} edge={edge} />
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const SemanticSide = ({
  dto,
  active,
  edge,
}: {
  dto: SemanticGraphDto;
  active: string | null;
  edge: string | null;
}) => {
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
          <Tag key={k}>{t[k as "join"] ?? k}</Tag>
        ))}
        {link.relations.map((r) => (
          <div key={r.id}>
            {byId.get(r.source)?.name} <code>{r.relation}</code>{" "}
            {byId.get(r.target)?.name} <Status value={r.status} />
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
      {n.description && <Description key={n.id} compact text={n.description} />}
      <div className="node-metrics small muted">
        {t.columnAttributes} {n.column_attributes_count} · {t.sqlAttributes}{" "}
        {n.sql_attributes_count} · {t.relatedTerms} {n.relationship_count}
      </div>
      <ul className="plain">
        {links.map((l) => {
          const other = byId.get(l.source === n.id ? l.target : l.source);
          return (
            <li key={`${l.source}:${l.target}`}>
              {other?.name}{" "}
              {l.kinds.map((k) => (
                <Tag key={k}>{t[k as "join"] ?? k}</Tag>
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

const DataSide = ({
  dto,
  active,
  edge,
}: {
  dto: DataGraphDto;
  active: string | null;
  edge: string | null;
}) => {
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
            </code>{" "}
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
        {n.schema_name ? `${n.schema_name}.` : ""}
        {n.name}
      </h3>
      <div className="small muted">{n.database_name}</div>
      {n.description && <Description key={n.id} compact text={n.description} />}
      <div className="small muted">
        {t.columns} {n.columns_count} · {t.termsCount} {n.terms_count} ·{" "}
        {t.joins} {n.relationship_count}
      </div>
      <a
        className="btn"
        href={`#/catalog/${enc(n.database_id)}/${enc(n.schema_id)}/${enc(n.id)}`}
      >
        {t.openTable}
      </a>
    </div>
  );
};
