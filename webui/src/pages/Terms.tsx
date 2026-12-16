import { useEffect, useState } from "react";
import {
  enc,
  get,
  type ColumnAttribute,
  type Db,
  type SqlAttribute,
  type TermDetail,
  type TermList,
  type TermRelation,
} from "../api";
import { useLoad } from "../hooks";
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

const kindName = (kind: string) =>
  kind === "concept" ? "业务概念" : "表级实体";
const TABS = [
  ["overview", "概述"],
  ["attributes", "语义属性"],
  ["sql", "SQL 定义"],
  ["relations", "关系"],
  ["sources", "出处"],
];
const suffix = () =>
  location.hash.includes("?") ? "?" + location.hash.split("?")[1] : "";
const termHref = (id: string, tab = "overview") =>
  `#/terms/${enc(id)}/${tab}${suffix()}`;
let directoryScroll = 0;
const params = () => new URLSearchParams(location.hash.split("?")[1] ?? "");

export const Terms = ({
  termId,
  tab = "overview",
}: {
  termId?: string;
  tab?: string;
}) => {
  const [filters, setFilters] = useState(() => params());
  const list = useLoad(() => get<TermList>("terms"), []);
  const dbs = useLoad(
    () => get<{ data: Db[] }>("datasources/dbs").then((r) => r.data),
    [],
  );
  useEffect(() => {
    const read = () => setFilters(params());
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  useEffect(() => {
    if (!termId && list.data)
      requestAnimationFrame(() => {
        document.querySelector(".main")?.scrollTo(0, directoryScroll);
      });
  }, [termId, list.data]);
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(filters);
    value ? next.set(key, value) : next.delete(key);
    if (key !== "page") next.delete("page");
    setFilters(next);
    history.replaceState(null, "", "#/terms" + (next.size ? "?" + next : ""));
    directoryScroll = 0;
  };
  const count = (
    key: "column_attribute_counts" | "sql_attribute_counts" | "related_counts",
    id: string,
  ) => list.data?.[key].find((c) => c.term_id === id)?.count ?? 0;
  const query = (filters.get("q") ?? "").trim().toLocaleLowerCase();
  const rows = (list.data?.terms ?? [])
    .filter(
      (x) =>
        (!query ||
          [x.name, x.description ?? "", ...x.synonyms].some((v) =>
            v.toLocaleLowerCase().includes(query),
          )) &&
        (!filters.get("kind") || x.kind === filters.get("kind")) &&
        (!filters.get("status") || x.status === filters.get("status")) &&
        (!filters.get("db") || x.database_id === filters.get("db")) &&
        (!filters.get("schema") ||
          (filters.get("schema") === "__none"
            ? !x.schema_names.length
            : x.schema_names.includes(filters.get("schema")!))),
    )
    .sort((a, b) => {
      const requested = filters.get("sort") ?? "name";
      const sort = [
        "column_attribute_counts",
        "sql_attribute_counts",
        "related_counts",
      ].includes(requested)
        ? requested
        : "name";
      const group = filters.get("group");
      const groupLabel = (x: typeof a) =>
        group === "kind"
          ? kindName(x.kind)
          : group === "db"
            ? x.database_id
            : "";
      const grouped = groupLabel(a).localeCompare(groupLabel(b), "zh-CN");
      if (grouped) return grouped;
      const diff =
        sort === "name"
          ? a.name.localeCompare(b.name, "zh-CN")
          : count(sort as "related_counts", a.id) -
            count(sort as "related_counts", b.id);
      return (filters.get("desc") ? -1 : 1) * diff || a.id.localeCompare(b.id);
    });
  const page = Math.min(
    Math.max(1, Math.floor(Number(filters.get("page"))) || 1),
    Math.max(1, Math.ceil(rows.length / 25)),
  );
  const open = (id: string) => {
    directoryScroll = document.querySelector(".main")?.scrollTop ?? 0;
    location.hash = termHref(id);
  };
  const index = rows.findIndex((x) => x.id === termId);
  if (termId)
    return (
      <div className="term-full">
        <div className="detail-navigation">
          <a href={`#/terms${suffix()}`}>← 返回概念目录</a>
          <div>
            {index > 0 && (
              <a href={termHref(rows[index - 1].id, tab)}>‹ 上一项</a>
            )}
            {index >= 0 && index < rows.length - 1 && (
              <a href={termHref(rows[index + 1].id, tab)}>下一项 ›</a>
            )}
          </div>
        </div>
        <TermView key={termId} id={termId} tab={tab} />
      </div>
    );
  const schemas = [
    ...new Set(list.data?.terms.flatMap((x) => x.schema_names) ?? []),
  ].sort();
  const group = filters.get("group");
  const groups = new Map<string, typeof rows>();
  for (const x of rows.slice((page - 1) * 25, page * 25)) {
    const label =
      group === "kind"
        ? kindName(x.kind)
        : group === "db"
          ? (x.database_name ?? "未提供数据源")
          : "";
    groups.set(label, [...(groups.get(label) ?? []), x]);
  }
  return (
    <section className="term-directory">
      <div className="directory-toolbar">
        <input
          autoComplete="off"
          aria-label={t.search}
          placeholder={t.search}
          value={filters.get("q") ?? ""}
          onChange={(e) => update("q", e.target.value)}
        />
        <div className="directory-filters">
          <select
            aria-label="类型"
            value={filters.get("kind") ?? ""}
            onChange={(e) => update("kind", e.target.value)}
          >
            <option value="">全部类型</option>
            <option value="entity">表级实体</option>
            <option value="concept">业务概念</option>
          </select>
          <select
            aria-label="状态"
            value={filters.get("status") ?? ""}
            onChange={(e) => update("status", e.target.value)}
          >
            <option value="">全部状态</option>
            <option value="draft">草稿</option>
            <option value="certified">已认证</option>
            <option value="deprecated">已弃用</option>
          </select>
          <select
            aria-label="数据源"
            value={filters.get("db") ?? ""}
            onChange={(e) => update("db", e.target.value)}
          >
            <option value="">全部数据源</option>
            {dbs.data?.map((d) => (
              <option value={d.id} key={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <select
            aria-label="数据库模式"
            value={filters.get("schema") ?? ""}
            onChange={(e) => update("schema", e.target.value)}
          >
            <option value="">全部数据库模式</option>
            <option value="__none">未关联表</option>
            {schemas.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <select
            aria-label="排序"
            value={filters.get("sort") ?? "name"}
            onChange={(e) => update("sort", e.target.value)}
          >
            <option value="name">按名称</option>
            <option value="column_attribute_counts">按语义属性数</option>
            <option value="sql_attribute_counts">按 SQL 定义数</option>
            <option value="related_counts">按关联对象数</option>
          </select>
          <button
            className="btn"
            onClick={() => update("desc", filters.get("desc") ? "" : "1")}
          >
            {filters.get("desc") ? "降序 ↓" : "升序 ↑"}
          </button>
          <select
            aria-label="分组"
            value={group ?? ""}
            onChange={(e) => update("group", e.target.value)}
          >
            <option value="">不分组</option>
            <option value="kind">按类型分组</option>
            <option value="db">按数据源分组</option>
          </select>
        </div>
        <div className="directory-results">
          <span>
            共 {rows.length} 个概念{query && ` · 搜索「${filters.get("q")}」`}
          </span>
          {filters.size > 0 && (
            <button
              className="text-button"
              onClick={() => {
                setFilters(new URLSearchParams());
                history.replaceState(null, "", "#/terms");
              }}
            >
              清除筛选与排序
            </button>
          )}
        </div>
      </div>
      <ErrorBox error={list.error} />
      <ErrorBox error={dbs.error} />
      {list.loading && <Loading />}
      {list.data && rows.length === 0 && (
        <Empty title={list.data.total ? "没有符合条件的概念" : "尚无概念"}>
          {list.data.total
            ? "试试其他关键词，或清除筛选条件。"
            : "可前往数据目录查看已扫描的表。"}
        </Empty>
      )}
      {[...groups].map(([label, items]) => (
        <div key={label}>
          {label && (
            <h3 className="group-heading">
              {label}{" "}
              <span className="count">
                {
                  rows.filter(
                    (x) =>
                      (group === "kind"
                        ? kindName(x.kind)
                        : (x.database_name ?? "未提供数据源")) === label,
                  ).length
                }
              </span>
            </h3>
          )}
          {items.map((x) => (
            <button
              className="directory-item"
              key={x.id}
              onClick={() => open(x.id)}
            >
              <div className="item-title">
                <strong>{x.name}</strong>
                <Tag>{kindName(x.kind)}</Tag>
                <Status value={x.status} />
                <span className="item-chevron">→</span>
              </div>
              <p className="directory-preview">
                {x.description || "尚未填写业务定义"}
              </p>
              <div className="directory-meta">
                <span>
                  {x.database_name} ·{" "}
                  {x.schema_names.join(" / ") || "未关联物理表"}
                </span>
                <span>
                  语义属性 {count("column_attribute_counts", x.id)}　SQL 定义{" "}
                  {count("sql_attribute_counts", x.id)}　关联对象{" "}
                  {count("related_counts", x.id)}
                </span>
              </div>
            </button>
          ))}
        </div>
      ))}
      {rows.length > 0 && (
        <div className="pagination">
          <span>
            显示 {(page - 1) * 25 + 1}–{Math.min(page * 25, rows.length)} /{" "}
            {rows.length}
          </span>
          <button
            className="btn"
            disabled={page <= 1}
            onClick={() => update("page", String(page - 1))}
          >
            ‹ 上页
          </button>
          <span>第 {page} 页</span>
          <button
            className="btn"
            disabled={page * 25 >= rows.length}
            onClick={() => update("page", String(page + 1))}
          >
            下页 ›
          </button>
        </div>
      )}
    </section>
  );
};

const TermView = ({ id, tab }: { id: string; tab: string }) => {
  useEffect(() => {
    document.querySelector(".main")?.scrollTo(0, 0);
  }, [id, tab]);
  const active = TABS.some((x) => x[0] === tab) ? tab : "overview";
  const relations = useLoad(
    () =>
      get<{ data: TermRelation[] }>("x/term-relations", { term_id: id }).then(
        (r) => r.data,
      ),
    [id],
  );
  const [attributeQuery, setAttributeQuery] = useState("");
  const [relationType, setRelationType] = useState("");
  const [direction, setDirection] = useState("");
  const [allSynonyms, setAllSynonyms] = useState(false);
  const [copied, setCopied] = useState("");
  const [copyError, setCopyError] = useState("");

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
  if (term.error)
    return (
      <div>
        <Empty title="概念暂时无法读取，可能已移除" />
        <ErrorBox error={term.error} />
        <button className="btn" onClick={term.retry}>
          重试
        </button>
      </div>
    );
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
        {d.name} <Status value={d.status} /> <Tag>{kindName(d.kind)}</Tag>
      </h2>
      <div className="muted small">
        {d.database_name} · {d.modified ?? d.created}
      </div>
      <div className="term-metrics">
        <span>
          关联物理表 <b>{d.tables.length}</b>
        </span>
        <a href={termHref(id, "attributes")}>
          语义属性 <b>{cols.data?.length ?? "…"}</b>
        </a>
        <a href={termHref(id, "sql")}>
          SQL 定义 <b>{sqls.data?.length ?? "…"}</b>
        </a>
        <a href={termHref(id, "relations")}>
          关联对象 <b>{d.related_terms.length}</b>
        </a>
      </div>
      <nav className="term-tabs" aria-label="概念详情分区">
        {TABS.map(([key, label]) => (
          <a
            key={key}
            aria-current={active === key ? "page" : undefined}
            className={active === key ? "active" : ""}
            href={termHref(id, key)}
          >
            {label}
          </a>
        ))}
      </nav>
      <div className="term-panel">
        {active === "overview" && (
          <>
            {!d.description && <Empty title="尚未填写业务定义" />}
            {d.description && (
              <Section title={t.definition}>
                <Description text={d.description} />
              </Section>
            )}
            {d.synonyms.length > 0 && (
              <p>
                <b>{t.synonyms}: </b>
                {(allSynonyms ? d.synonyms : d.synonyms.slice(0, 5)).map(
                  (s) => (
                    <Tag key={s}>{s}</Tag>
                  ),
                )}
                {d.synonyms.length > 5 && (
                  <button
                    className="text-button"
                    onClick={() => setAllSynonyms(!allSynonyms)}
                  >
                    {allSynonyms ? "收起" : `其余 ${d.synonyms.length - 5} 个`}
                  </button>
                )}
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
            {d.tables.length === 0 && (
              <Section title="关联物理表">
                <p className="muted">尚未关联物理表，业务概念可以独立存在。</p>
              </Section>
            )}
          </>
        )}
        {active === "sources" && (
          <>
            {d.body && (
              <Section title={t.body}>
                <Description text={d.body} />
              </Section>
            )}
          </>
        )}
        {active === "attributes" && (
          <Section title={t.mappings} count={cols.data?.length}>
            <p className="muted small">{t.mappingHint}</p>
            <ErrorBox error={cols.error} />
            {cols.error && (
              <button className="btn" onClick={cols.retry}>
                重试
              </button>
            )}
            <input
              className="attribute-filter"
              aria-label={t.filterAttributes}
              placeholder={t.filterAttributes}
              value={attributeQuery}
              onChange={(e) => setAttributeQuery(e.target.value)}
            />
            <div className="attribute-grid">
              {attributes.map((a) => {
                const table = d.tables.find((tb) => tb.id === a.table_id);
                return (
                  <article className="attribute-card" key={a.id}>
                    <div className="attribute-heading">
                      <span className="attribute-icon">义</span>
                      <h4>{a.name}</h4>
                    </div>
                    {a.description && (
                      <Description compact text={a.description} />
                    )}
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
            {cols.data && attributes.length === 0 && (
              <div className="muted small">{t.noItems}</div>
            )}
          </Section>
        )}
        {active === "sql" && (
          <Section title={t.sqlAttributes} count={sqls.data?.length}>
            <ErrorBox error={sqls.error} />
            {sqls.error && (
              <button className="btn" onClick={sqls.retry}>
                重试
              </button>
            )}
            {sqls.data?.length === 0 && (
              <div className="muted small">{t.noItems}</div>
            )}
            {sqls.data?.map((s) => (
              <div key={s.id} className="card">
                <div>
                  <b>{s.name}</b> <Status value={s.status} />{" "}
                  <Tag>
                    {(
                      {
                        measure: "度量",
                        dimension: "维度",
                        filter: "过滤条件",
                        metric: "指标",
                      } as Record<string, string>
                    )[s.kind] ?? s.kind}
                  </Tag>
                </div>
                {s.description && <Description compact text={s.description} />}
                <details className="expression">
                  <summary>
                    {t.expression} <span>SQL ↗</span>
                  </summary>
                  <button
                    className="btn"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(s.expression);
                        setCopied(s.id);
                        setCopyError("");
                      } catch {
                        setCopyError("复制失败，请选择 SQL 文本手动复制。");
                      }
                    }}
                  >
                    {copied === s.id ? "已复制" : "复制 SQL"}
                  </button>
                  {copyError && <p role="status">{copyError}</p>}
                  <pre className="sql">{s.expression}</pre>
                </details>
                {s.validation != null && (
                  <details>
                    <summary className="muted small">验证结果</summary>
                    <Json value={s.validation} />
                  </details>
                )}
              </div>
            ))}
          </Section>
        )}
        {active === "relations" && (
          <>
            <Section title="业务关系" count={relations.data?.length}>
              <ErrorBox error={relations.error} />
              {relations.error && (
                <button className="btn" onClick={relations.retry}>
                  重试
                </button>
              )}
              {relations.loading && <Loading />}
              {relations.data?.length === 0 && (
                <p className="muted">尚未定义业务关系</p>
              )}
              {!!relations.data?.length && (
                <div className="directory-filters">
                  <select
                    aria-label="关系方向"
                    value={direction}
                    onChange={(e) => setDirection(e.target.value)}
                  >
                    <option value="">全部方向</option>
                    <option value="out">指向其他概念</option>
                    <option value="in">来自其他概念</option>
                  </select>
                  <select
                    aria-label="关系类型"
                    value={relationType}
                    onChange={(e) => setRelationType(e.target.value)}
                  >
                    <option value="">全部关系类型</option>
                    {[...new Set(relations.data.map((r) => r.relation))].map(
                      (type) => (
                        <option key={type}>{type}</option>
                      ),
                    )}
                  </select>
                </div>
              )}
              {relations.data?.length &&
              !relations.data.some(
                (r) =>
                  (!relationType || r.relation === relationType) &&
                  (!direction ||
                    (direction === "out"
                      ? r.source_term_id === id
                      : r.target_term_id === id)),
              ) ? (
                <Empty title="没有符合条件的关系" />
              ) : null}
              {relations.data
                ?.filter(
                  (r) =>
                    (!relationType || r.relation === relationType) &&
                    (!direction ||
                      (direction === "out"
                        ? r.source_term_id === id
                        : r.target_term_id === id)),
                )
                .map((r) => (
                  <article className="card" key={r.id}>
                    <div>
                      <a href={termHref(r.source_term_id, "relations")}>
                        {r.source_term}
                      </a>{" "}
                      →{" "}
                      <Tag>
                        {(
                          {
                            is_a: "属于类型",
                            part_of: "组成部分",
                            maps_to: "映射至",
                            same_as: "等同于",
                          } as Record<string, string>
                        )[r.relation] ?? r.relation}{" "}
                        · {r.relation}
                      </Tag>{" "}
                      →{" "}
                      <a href={termHref(r.target_term_id, "relations")}>
                        {r.target_term}
                      </a>{" "}
                      <Status value={r.status} />
                    </div>
                    {r.description && (
                      <Description compact text={r.description} />
                    )}
                    <details>
                      <summary>关系证据</summary>
                      <Json value={r.evidence} />
                    </details>
                  </article>
                ))}
            </Section>
            <Section
              title="数据关联"
              count={
                d.related_terms.filter((r) =>
                  r.kinds.some((k) => k !== "term_relation"),
                ).length
              }
            >
              {!d.related_terms.some((r) =>
                r.kinds.some((k) => k !== "term_relation"),
              ) && <Empty title="暂无数据关联" />}
              <ul className="plain">
                {d.related_terms
                  .filter((r) => r.kinds.some((k) => k !== "term_relation"))
                  .map((r) => (
                    <li key={r.id}>
                      <a className="link" href={termHref(r.id, "relations")}>
                        {r.name}
                      </a>{" "}
                      {r.kinds
                        .filter((k) => k !== "term_relation")
                        .map((k) => (
                          <Tag key={k}>{t[k as "join"] ?? k}</Tag>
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
          </>
        )}
        {active === "sources" && (
          <>
            <ErrorBox error={sources.error} />
            {sources.error && (
              <button className="btn" onClick={sources.retry}>
                重试
              </button>
            )}
            {sources.loading && <Loading />}
            {sources.data?.length === 0 && !d.body && (
              <Empty title="尚未记录出处" />
            )}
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
                        <div className="small pre-wrap">
                          {String(s.evidence)}
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </Section>
            )}
          </>
        )}
      </div>
    </div>
  );
};
