import { useEffect, useState } from "react";
import {
  enc,
  get,
  type ColumnAttribute,
  type Db,
  type SqlAttribute,
  type TermDetail,
  type TermList,
} from "../api";
import { go, useLoad } from "../hooks";
import { t } from "../i18n";
import {
  ErrorBox,
  Json,
  Loading,
  Description,
  Empty,
  Section,
  Status,
  Tag,
} from "../ui";

const STATUSES = ["draft", "certified", "deprecated"];

export const Terms = ({ termId }: { termId?: string }) => {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState("");
  const [db, setDb] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setDebounced(query), 200);
    return () => clearTimeout(id);
  }, [query]);
  const dbs = useLoad(
    () => get<{ data: Db[] }>("datasources/dbs").then((r) => r.data),
    [],
  );
  const list = useLoad(
    () =>
      get<TermList>("terms", {
        query: debounced,
        filter_certifications: status,
        database_id: db,
      }),
    [debounced, status, db],
  );
  const selectedId = termId ?? list.data?.terms[0]?.id;
  const colCount = new Map(
    list.data?.column_attribute_counts.map((c) => [c.term_id, c.count]),
  );
  const relCount = new Map(
    list.data?.related_counts.map((c) => [c.term_id, c.count]),
  );
  return (
    <div className="split">
      <aside className="list-pane">
        <div className="filters">
          <input
            aria-label={t.search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.search}
          />
          <div className="row">
            <select
              aria-label={t.status}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">{t.allStatuses}</option>
              {STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            {(dbs.data?.length ?? 0) > 1 && (
              <select value={db} onChange={(e) => setDb(e.target.value)}>
                <option value="">{t.allSources}</option>
                {dbs.data!.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
        <ErrorBox error={list.error} />
        {list.data && (
          <div className="muted small pad-x">{list.data.total}</div>
        )}
        <ul className="items">
          {list.data?.terms.map((term) => (
            <li
              key={term.id}
              role="button"
              tabIndex={0}
              aria-pressed={term.id === selectedId}
              className={term.id === selectedId ? "selected" : ""}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  go("terms", term.id);
                }
              }}
              onClick={() => go("terms", term.id)}
            >
              <div className="item-title">
                {term.name} <Status value={term.status} />
              </div>
              <div className="item-sub muted">
                {term.table
                  ? `${term.table.schema_name ? term.table.schema_name + "." : ""}${term.table.name}`
                  : term.kind}
                {" · "}
                {t.columnAttributes} {colCount.get(term.id) ?? 0} ·{" "}
                {t.relatedTerms} {relCount.get(term.id) ?? 0}
              </div>
            </li>
          ))}
          {list.data && list.data.terms.length === 0 && (
            <li className="muted">{t.noTerms}</li>
          )}
        </ul>
      </aside>
      <section className="detail-pane">
        {selectedId ? (
          <TermView key={selectedId} id={selectedId} />
        ) : (
          <Empty title={t.pickTerm}>{t.termsIntro}</Empty>
        )}
      </section>
    </div>
  );
};

const TermView = ({ id }: { id: string }) => {
  const [attributeQuery, setAttributeQuery] = useState("");
  const [allAttributes, setAllAttributes] = useState(false);
  const term = useLoad(
    () => get<{ data: TermDetail }>(`terms/${enc(id)}`).then((r) => r.data),
    [id],
  );
  const cols = useLoad(
    () =>
      get<{ data: ColumnAttribute[] }>(
        `terms/${enc(id)}/column-attributes`,
      ).then((r) => r.data),
    [id],
  );
  const sqls = useLoad(
    () =>
      get<{ data: SqlAttribute[] }>(`terms/${enc(id)}/sql-attributes`).then(
        (r) => r.data,
      ),
    [id],
  );
  const sources = useLoad(
    () =>
      get<{ data: Record<string, unknown>[] }>(
        `x/terms/${enc(id)}/sources`,
      ).then((r) => r.data),
    [id],
  );
  if (term.error) return <ErrorBox error={term.error} />;
  if (!term.data) return <Loading />;
  const d = term.data;
  const attributes =
    cols.data?.filter((a) =>
      [a.name, a.source_column, a.description ?? "", ...a.synonyms].some((v) =>
        v.toLowerCase().includes(attributeQuery.toLowerCase()),
      ),
    ) ?? [];
  return (
    <div className="detail">
      <h2>
        {d.name} <Status value={d.status} /> <Tag>{d.kind}</Tag>
      </h2>
      <div className="muted small">
        {d.database_name} · {d.modified ?? d.created}
      </div>
      {d.description && (
        <Section title={t.definition}>
          <Description text={d.description} />
        </Section>
      )}
      {d.synonyms.length > 0 && (
        <p>
          <b>{t.synonyms}: </b>
          {d.synonyms.map((s) => (
            <Tag key={s}>{s}</Tag>
          ))}
        </p>
      )}
      {d.tables.length > 0 && (
        <p>
          <b>{t.tables}: </b>
          {d.tables.map((tb) => (
            <a
              key={tb.id}
              className="link"
              href={`#/catalog/${enc(tb.database_id)}/${enc(tb.schema_id)}/${enc(tb.id)}`}
            >
              {tb.schema_name ? `${tb.schema_name}.` : ""}
              {tb.name}
              {tb.relationship === "REPRESENTS" ? " ★" : ""}
            </a>
          ))}
        </p>
      )}
      {d.note && (
        <Section title={t.note}>
          <Description compact text={d.note} />
        </Section>
      )}
      {d.body && (
        <Section title={t.body}>
          <Description text={d.body} />
        </Section>
      )}
      <Section title={t.mappings} count={cols.data?.length}>
        <p className="muted small">{t.mappingHint}</p>
        <ErrorBox error={cols.error} />
        <input
          className="attribute-filter"
          aria-label={t.filterAttributes}
          placeholder={t.filterAttributes}
          value={attributeQuery}
          onChange={(e) => setAttributeQuery(e.target.value)}
        />
        <div className="attribute-grid">
          {(attributeQuery || allAttributes
            ? attributes
            : attributes.slice(0, 6)
          ).map((a) => {
            const table = d.tables.find((tb) => tb.id === a.table_id);
            return (
              <article className="attribute-card" key={a.id}>
                <div className="attribute-heading">
                  <span className="attribute-icon">Aa</span>
                  <h4>{a.name}</h4>
                </div>
                {a.description && <Description compact text={a.description} />}
                {a.synonyms.length > 0 && (
                  <div>
                    {a.synonyms.map((x) => (
                      <Tag key={x}>{x}</Tag>
                    ))}
                  </div>
                )}
                <div className="attribute-source">
                  {table ? (
                    <a
                      href={`#/catalog/${enc(table.database_id)}/${enc(table.schema_id)}/${enc(table.id)}`}
                    >
                      <code>
                        {a.table_name}.{a.source_column}
                      </code>{" "}
                      ↗
                    </a>
                  ) : (
                    <code>
                      {a.table_name}.{a.source_column}
                    </code>
                  )}
                </div>
              </article>
            );
          })}
        </div>
        {attributes.length > 6 && !attributeQuery && (
          <button
            className="btn"
            aria-expanded={allAttributes}
            onClick={() => setAllAttributes(!allAttributes)}
          >
            {allAttributes ? t.collapse : `${t.showAll} ${attributes.length}`}{" "}
            {allAttributes ? "−" : "+"}
          </button>
        )}
        {cols.data && attributes.length === 0 && (
          <div className="muted small">{t.noItems}</div>
        )}
      </Section>
      <Section title={t.sqlAttributes} count={sqls.data?.length}>
        <ErrorBox error={sqls.error} />
        {sqls.data?.length === 0 && (
          <div className="muted small">{t.noItems}</div>
        )}
        {sqls.data?.map((s) => (
          <div key={s.id} className="card">
            <div>
              <b>{s.name}</b> <Status value={s.status} /> <Tag>{s.kind}</Tag>
            </div>
            {s.description && <Description compact text={s.description} />}
            <details className="expression">
              <summary>
                {t.expression} <span>SQL ↗</span>
              </summary>
              <pre className="sql">{s.expression}</pre>
            </details>
            {s.validation != null && (
              <details>
                <summary className="muted small">validation</summary>
                <Json value={s.validation} />
              </details>
            )}
          </div>
        ))}
      </Section>
      <Section title={t.relatedTerms} count={d.related_terms.length}>
        <ul className="plain">
          {d.related_terms.map((r) => (
            <li key={r.id}>
              <a className="link" href={`#/terms/${enc(r.id)}`}>
                {r.name}
              </a>{" "}
              {r.kinds.map((k) => (
                <Tag key={k}>{t[k as "join"] ?? k}</Tag>
              ))}
              {r.relations.map((rel) => (
                <span key={rel.id} className="small">
                  {" "}
                  <code>{rel.relation}</code> <Status value={rel.status} />
                </span>
              ))}
              {r.joins.map((j) => (
                <div key={j} className="small muted">
                  <code>{j}</code>
                </div>
              ))}
            </li>
          ))}
        </ul>
      </Section>
      {(sources.data?.length ?? 0) > 0 && (
        <Section title={t.sources} count={sources.data!.length}>
          <ul className="plain">
            {sources.data!.map((s, i) => (
              <li key={i}>
                <b>{String(s.title ?? s.id)}</b>{" "}
                {s.uri ? <code>{String(s.uri)}</code> : null}
                {s.locator ? (
                  <span className="muted"> · {String(s.locator)}</span>
                ) : null}
                {s.evidence ? (
                  <div className="small pre-wrap">{String(s.evidence)}</div>
                ) : null}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
};
