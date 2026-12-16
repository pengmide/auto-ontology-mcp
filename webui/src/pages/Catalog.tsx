import {
  enc,
  get,
  type Db,
  type Relationship,
  type Schema,
  type TableColumns,
  type TableSummary,
} from "../api";
import { go, useLoad } from "../hooks";
import { t } from "../i18n";
import {
  ErrorBox,
  Json,
  Loading,
  Description,
  Empty,
  Samples,
  Section,
  Status,
  Tag,
} from "../ui";

const pct = (a: number, b: number) =>
  b ? `${Math.round((100 * a) / b)}%` : "—";

export const Catalog = ({
  dbId,
  schemaId: requestedSchemaId,
  tableId: requestedTableId,
}: {
  dbId?: string;
  schemaId?: string;
  tableId?: string;
}) => {
  const dbs = useLoad(
    () => get<{ data: Db[] }>("datasources/dbs").then((r) => r.data),
    [],
  );
  const db = dbId ?? dbs.data?.[0]?.id;
  const schemas = useLoad(
    () =>
      db
        ? get<{ schemas: Schema[] }>(`datasources/schemas/${enc(db)}`).then(
            (r) => r.schemas,
          )
        : null,
    [db],
  );
  const schemaId = requestedSchemaId ?? schemas.data?.[0]?.id;
  const tables = useLoad(
    () =>
      schemaId
        ? get<{ data: TableSummary[] }>(
            `datasources/tables/${enc(schemaId)}`,
          ).then((r) => r.data)
        : null,
    [schemaId],
  );
  const tableId = requestedTableId ?? tables.data?.[0]?.id;
  return (
    <div className="catalog">
      <aside className="list-pane narrow">
        <div className="filters">
          <select
            aria-label={t.allSources}
            value={db ?? ""}
            onChange={(e) => go("catalog", e.target.value)}
          >
            {dbs.data?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.dialect})
              </option>
            ))}
          </select>
        </div>
        <ErrorBox error={dbs.error ?? schemas.error} />
        <div className="muted small pad-x">{t.schemas}</div>
        <ul className="items">
          {schemas.data?.map((s) => (
            <li
              key={s.id}
              role="button"
              tabIndex={0}
              aria-pressed={s.id === schemaId}
              className={s.id === schemaId ? "selected" : ""}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  go("catalog", db!, s.id);
                }
              }}
              onClick={() => go("catalog", db!, s.id)}
            >
              <div className="item-title">{s.schema_name || "(default)"}</div>
              <div className="item-sub muted">
                {t.modeled} {s.modeled_tables_count}/{s.tables_count} ·{" "}
                {t.mappedColumns} {pct(s.mapped_columns_count, s.columns_count)}
              </div>
              <div className="bar">
                <span
                  style={{ width: pct(s.modeled_tables_count, s.tables_count) }}
                />
              </div>
            </li>
          ))}
        </ul>
      </aside>
      <aside className="list-pane">
        {!schemaId && <div className="muted pad">{t.pickSchema}</div>}
        <ErrorBox error={tables.error} />
        <ul className="items">
          {tables.data?.map((tb) => (
            <li
              key={tb.id}
              role="button"
              tabIndex={0}
              aria-pressed={tb.id === tableId}
              className={tb.id === tableId ? "selected" : ""}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  go("catalog", db!, schemaId!, tb.id);
                }
              }}
              onClick={() => go("catalog", db!, schemaId!, tb.id)}
            >
              <div className="item-title">
                {tb.name}{" "}
                {tb.table_type !== "base table" && (
                  <Tag>{tb.table_type === "view" ? "视图" : "物化视图"}</Tag>
                )}
                {tb.terms_count > 0 && (
                  <span className="dot" title={t.modeled} />
                )}
              </div>
              <div className="item-sub muted">
                {t.columns} {tb.columns_count} · {t.termsCount} {tb.terms_count}{" "}
                · {t.mappedColumns} {tb.mapped_columns_count}
              </div>
            </li>
          ))}
        </ul>
      </aside>
      <section className="detail-pane">
        {tableId ? (
          <TableView key={tableId} id={tableId} />
        ) : (
          <Empty title={schemaId ? t.pickTable : t.pickSchema}>
            {t.catalogIntro}
          </Empty>
        )}
      </section>
    </div>
  );
};

const TableView = ({ id }: { id: string }) => {
  const cols = useLoad(
    () =>
      get<{ data: TableColumns }>(`datasources/columns/${enc(id)}`).then(
        (r) => r.data,
      ),
    [id],
  );
  const rels = useLoad(
    () =>
      get<{ data: Relationship[] }>("x/relationships", { table_id: id }).then(
        (r) => r.data,
      ),
    [id],
  );
  const details = useLoad(
    () =>
      get<{
        data: {
          terms: {
            id: string;
            name: string;
            status: string;
            relationship: string;
          }[];
        };
      }>(`exploration/tables/${enc(id)}/details`).then((r) => r.data),
    [id],
  );
  if (cols.error) return <ErrorBox error={cols.error} />;
  if (!cols.data) return <Loading />;
  const d = cols.data;
  return (
    <div className="detail">
      <h2>
        {d.table_name} <Tag>{d.table_type}</Tag>
      </h2>
      <div className="muted small">
        {d.database_name} <span aria-hidden="true"> / </span> {d.schema_name}
      </div>
      {d.description && <Description text={d.description} />}
      {(details.data?.terms.length ?? 0) > 0 && (
        <p>
          <b>{t.terms}: </b>
          {details.data!.terms.map((x) => (
            <a key={x.id} className="link" href={`#/terms/${enc(x.id)}`}>
              {x.name}
              {x.relationship === "REPRESENTS" ? " ★" : ""}
            </a>
          ))}
        </p>
      )}
      <Section title={t.columns} count={d.columns_count}>
        <table className="grid">
          <thead>
            <tr>
              <th>#</th>
              <th>{t.column}</th>
              <th>{t.type}</th>
              <th>{t.description}</th>
              <th>{t.samples}</th>
              <th>{t.columnAttributes}</th>
            </tr>
          </thead>
          <tbody>
            {d.columns.map((c) => (
              <tr key={c.id}>
                <td className="muted">{c.ordinal_position}</td>
                <td>
                  <code>{c.column_name}</code>
                  {c.is_unique ? <Tag>唯一</Tag> : null}
                </td>
                <td>{c.data_type}</td>
                <td>{c.description}</td>
                <td>
                  <Samples values={c.sample_values} pii={c.pii} />
                </td>
                <td>
                  {c.attributes.map((a) => (
                    <a
                      key={a.id}
                      className="link"
                      href={`#/terms/${enc(a.term_id)}`}
                    >
                      {a.term_name}.{a.display_name}
                    </a>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title={t.joins} count={rels.data?.length}>
        <table className="grid">
          <thead>
            <tr>
              <th>{t.joins}</th>
              <th>{t.status}</th>
              <th>{t.origin}</th>
              <th>{t.confidence}</th>
              <th>{t.via}</th>
            </tr>
          </thead>
          <tbody>
            {rels.data?.map((r) => (
              <tr key={r.id}>
                <td>
                  <code>
                    {r.source_table}.{r.source_column} → {r.target_table}.
                    {r.target_column}
                  </code>
                  {r.role ? <Tag>{r.role}</Tag> : null}
                </td>
                <td>
                  <Status value={r.status} />
                </td>
                <td>{r.origin}</td>
                <td>{r.confidence ?? "—"}</td>
                <td>
                  <Json value={r.evidence} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </div>
  );
};
