import { useEffect, useState } from 'react';
import { enc, get, type ColumnAttribute, type Db, type SqlAttribute, type TermDetail, type TermList } from '../api';
import { go, useLoad } from '../hooks';
import { t } from '../i18n';
import { ErrorBox, Json, Loading, Samples, Section, Status, Tag } from '../ui';

const STATUSES = ['draft', 'certified', 'deprecated'];

export const Terms = ({ termId }: { termId?: string }) => {
	const [query, setQuery] = useState('');
	const [debounced, setDebounced] = useState('');
	const [status, setStatus] = useState('');
	const [db, setDb] = useState('');
	useEffect(() => {
		const id = setTimeout(() => setDebounced(query), 200);
		return () => clearTimeout(id);
	}, [query]);
	const dbs = useLoad(() => get<{ data: Db[] }>('datasources/dbs').then((r) => r.data), []);
	const list = useLoad(
		() => get<TermList>('terms', { query: debounced, filter_certifications: status, database_id: db }),
		[debounced, status, db],
	);
	const colCount = new Map(list.data?.column_attribute_counts.map((c) => [c.term_id, c.count]));
	const relCount = new Map(list.data?.related_counts.map((c) => [c.term_id, c.count]));
	return (
		<div className="split">
			<aside className="list-pane">
				<div className="filters">
					<input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.search} />
					<div className="row">
						<select value={status} onChange={(e) => setStatus(e.target.value)}>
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
				{list.data && <div className="muted small pad-x">{list.data.total}</div>}
				<ul className="items">
					{list.data?.terms.map((term) => (
						<li key={term.id} className={term.id === termId ? 'selected' : ''} onClick={() => go('terms', term.id)}>
							<div className="item-title">
								{term.name} <Status value={term.status} />
							</div>
							<div className="item-sub muted">
								{term.table ? `${term.table.schema_name ? term.table.schema_name + '.' : ''}${term.table.name}` : term.kind}
								{' · '}
								{t.columnAttributes} {colCount.get(term.id) ?? 0} · {t.relatedTerms} {relCount.get(term.id) ?? 0}
							</div>
						</li>
					))}
					{list.data && list.data.terms.length === 0 && <li className="muted">{t.noTerms}</li>}
				</ul>
			</aside>
			<section className="detail-pane">{termId ? <TermView id={termId} /> : <div className="muted pad">{t.pickTerm}</div>}</section>
		</div>
	);
};

const TermView = ({ id }: { id: string }) => {
	const term = useLoad(() => get<{ data: TermDetail }>(`terms/${enc(id)}`).then((r) => r.data), [id]);
	const cols = useLoad(() => get<{ data: ColumnAttribute[] }>(`terms/${enc(id)}/column-attributes`).then((r) => r.data), [id]);
	const sqls = useLoad(() => get<{ data: SqlAttribute[] }>(`terms/${enc(id)}/sql-attributes`).then((r) => r.data), [id]);
	const sources = useLoad(() => get<{ data: Record<string, unknown>[] }>(`x/terms/${enc(id)}/sources`).then((r) => r.data), [id]);
	if (term.error) return <ErrorBox error={term.error} />;
	if (!term.data) return <Loading />;
	const d = term.data;
	return (
		<div className="detail">
			<h2>
				{d.name} <Status value={d.status} /> <Tag>{d.kind}</Tag>
			</h2>
			<div className="muted small">
				{d.database_name} · {d.modified ?? d.created}
			</div>
			{d.description && <p className="desc">{d.description}</p>}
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
						<a key={tb.id} className="link" href={`#/catalog/${enc(tb.database_id)}/${enc(tb.schema_id)}/${enc(tb.id)}`}>
							{tb.schema_name ? `${tb.schema_name}.` : ''}
							{tb.name}
							{tb.relationship === 'REPRESENTS' ? ' ★' : ''}
						</a>
					))}
				</p>
			)}
			{d.note && (
				<p>
					<b>{t.note}: </b>
					{d.note}
				</p>
			)}
			{d.body && (
				<Section title={t.body}>
					<div className="pre-wrap body">{d.body}</div>
				</Section>
			)}
			<Section title={t.columnAttributes} count={cols.data?.length}>
				<ErrorBox error={cols.error} />
				<table className="grid">
					<thead>
						<tr>
							<th>{t.name}</th>
							<th>{t.column}</th>
							<th>{t.type}</th>
							<th>{t.description}</th>
							<th>{t.samples}</th>
							<th>{t.references}</th>
						</tr>
					</thead>
					<tbody>
						{cols.data?.map((a) => (
							<tr key={a.id}>
								<td>{a.name}</td>
								<td>
									<code>
										{a.table_name}.{a.source_column}
									</code>
								</td>
								<td>{a.datatype}</td>
								<td>{a.description}</td>
								<td>
									<Samples values={a.sample_values} pii={a.pii} />
								</td>
								<td>
									{a.referenced_columns.map((r) => (
										<code key={r.id}>
											→ {r.table_name}.{r.column_name}
										</code>
									))}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</Section>
			<Section title={t.sqlAttributes} count={sqls.data?.length}>
				{sqls.data?.map((s) => (
					<div key={s.id} className="card">
						<div>
							<b>{s.name}</b> <Status value={s.status} /> <Tag>{s.kind}</Tag>
						</div>
						{s.description && <div className="desc">{s.description}</div>}
						<pre className="sql">{s.expression}</pre>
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
							</a>{' '}
							{r.kinds.map((k) => (
								<Tag key={k}>{t[k as 'join'] ?? k}</Tag>
							))}
							{r.relations.map((rel) => (
								<span key={rel.id} className="small">
									{' '}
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
								<b>{String(s.title ?? s.id)}</b> {s.uri ? <code>{String(s.uri)}</code> : null}
								{s.locator ? <span className="muted"> · {String(s.locator)}</span> : null}
								{s.evidence ? <div className="small pre-wrap">{String(s.evidence)}</div> : null}
							</li>
						))}
					</ul>
				</Section>
			)}
		</div>
	);
};
