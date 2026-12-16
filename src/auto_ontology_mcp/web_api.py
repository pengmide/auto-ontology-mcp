"""Read-only REST API and web viewer for the ontology.

The routes hang on the MCP server's own HTTP app (FastMCP custom routes), so they share its
port and its token: with a token set, bookmark ``http://host:port/<token>/ui/`` and every API
call the page makes stays under that prefix.

Paths, parameters and response envelopes follow NVIDIA Auto Ontology's REST API (``/api/terms``,
``/api/datasources/...``, ``/api/exploration/...``) where this store holds the same data. Fields
NVIDIA has and this store has no data for are handled two ways: collections (zones, tags,
queries) are empty lists, since "none" is the truth; judgements (certification flags, owners)
are left out, and the store's own ``status`` is given instead. What only this project keeps
(typed Term relations, join review, the changelog, sources, coverage) is under ``/api/x/``.

Every request reads through its own read-only SQLite connection inside one transaction, so the
answer is one consistent snapshot, and WAL lets it run beside the MCP server's writes without
taking the store's lock. The work runs in a worker thread so the event loop that also serves
MCP never waits on the database. The whole-ontology model behind the lists and graphs is
cached per ``meta.revision``, which moves with every committed write.
"""

from __future__ import annotations

import logging
import os
import sqlite3
import threading
from collections import defaultdict
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Iterator

from starlette.concurrency import run_in_threadpool
from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response

from . import __version__
from .knowledge import is_builtin
from .service import SAMPLE_CHARS, SAMPLES_SHOWN, TERM_STATUSES
from .store import _decode

logger = logging.getLogger(__name__)

WEB_DIR = Path(__file__).parent / "web"
MAX_PAGE = 100  # NVIDIA's page limit
GRAPH_DEFAULT_LIMIT = 500
GRAPH_MAX_LIMIT = 5000
RELATIONSHIP_STATUSES = ("proposed", "accepted", "rejected")
SORT_KEYS = ("name", "certification", "status", "attributes", "column_attributes", "sql_attributes", "related_terms")


class ApiError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


# ----------------------------------------------------------------------------- parameters
def _int(req: Request, name: str, default: int | None, lo: int, hi: int | None) -> int | None:
    raw = req.query_params.get(name)
    if raw is None or raw == "":
        return default
    try:
        value = int(raw)
    except ValueError:
        raise ApiError(422, f"{name} must be an integer") from None
    if value < lo or (hi is not None and value > hi):
        raise ApiError(422, f"{name} must be between {lo} and {hi}" if hi is not None else f"{name} must be >= {lo}")
    return value


def _page(req: Request) -> tuple[int, int | None]:
    return _int(req, "skip", 0, 0, None) or 0, _int(req, "limit", None, 1, MAX_PAGE)


def _sliced(rows: list[Any], skip: int, limit: int | None) -> list[Any]:
    return rows[skip: skip + limit] if limit is not None else rows[skip:]


def _flag(req: Request, name: str, default: bool = False) -> bool:
    raw = req.query_params.get(name)
    if raw is None or raw == "":
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _csv(req: Request, name: str, allowed: tuple[str, ...] | None = None) -> list[str] | None:
    raw = req.query_params.get(name)
    if not raw:
        return None
    values = [v.strip() for v in raw.split(",") if v.strip()]
    if allowed is not None:
        unknown = [v for v in values if v not in allowed]
        if unknown:
            raise ApiError(422, f"Unknown {name} value(s): {unknown}; expected {list(allowed)}")
    return values or None


def _path(req: Request, name: str) -> str:
    return str(req.path_params[name])


# ------------------------------------------------------------------------------ shaping
def _schema_id(datasource_id: str, schema_name: str | None) -> str:
    return f"{datasource_id}:{schema_name or ''}"


def _split_schema_id(schema_id: str) -> tuple[str, str]:
    ds_id, sep, schema = schema_id.partition(":")
    if not sep:
        raise ApiError(404, "Schema not found")
    return ds_id, schema


def _table_type(value: str | None) -> str:
    kind = (value or "").lower().replace("_", " ")
    if "materialized" in kind:
        return "materialized view"
    if "view" in kind:
        return "view"
    return "base table"


def _list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def _samples(column: dict[str, Any]) -> list[str] | None:
    """Sample values as strings; None for a PII column, whose values the server withholds."""
    if column.get("pii"):
        return None
    values = [v if isinstance(v, str) else str(v) for v in _list(column.get("sample_values")) if v is not None]
    if column.get("value_set_complete"):
        return values
    return [v[:SAMPLE_CHARS] + "…" if len(v) > SAMPLE_CHARS else v for v in values[:SAMPLES_SHOWN]]


# -------------------------------------------------------------------------------- model
@dataclass
class Model:
    """The whole ontology without columns: enough for every list, count and graph."""

    revision: int
    datasources: dict[str, dict[str, Any]]
    tables: dict[str, dict[str, Any]]
    terms: dict[str, dict[str, Any]]
    attributes: list[dict[str, Any]]
    sql_attributes: list[dict[str, Any]]
    relationships: list[dict[str, Any]]
    term_relations: list[dict[str, Any]]
    attrs_by_term: dict[str, list[dict[str, Any]]] = field(default_factory=lambda: defaultdict(list))
    sql_by_term: dict[str, list[dict[str, Any]]] = field(default_factory=lambda: defaultdict(list))
    terms_by_primary: dict[str, list[str]] = field(default_factory=lambda: defaultdict(list))
    term_tables: dict[str, dict[str, str]] = field(default_factory=lambda: defaultdict(dict))
    table_terms: dict[str, dict[str, str]] = field(default_factory=lambda: defaultdict(dict))
    mapped_columns: dict[str, set[str]] = field(default_factory=lambda: defaultdict(set))
    semantic_edges: dict[tuple[str, str], dict[str, Any]] = field(default_factory=dict)

    def build(self) -> Model:
        for term_id, t in self.terms.items():
            if t.get("primary_table_id") in self.tables:
                self.terms_by_primary[t["primary_table_id"]].append(term_id)
                self.term_tables[term_id][t["primary_table_id"]] = "REPRESENTS"
                self.table_terms[t["primary_table_id"]][term_id] = "REPRESENTS"
        for a in self.attributes:
            if a["term_id"] not in self.terms:
                continue
            self.attrs_by_term[a["term_id"]].append(a)
            self.mapped_columns[a["table_id"]].add(a["column_id"])
            self.term_tables[a["term_id"]].setdefault(a["table_id"], "HAS_ATTRIBUTE")
            self.table_terms[a["table_id"]].setdefault(a["term_id"], "HAS_ATTRIBUTE")
        for s in self.sql_attributes:
            if s["term_id"] in self.terms:
                self.sql_by_term[s["term_id"]].append(s)
        self._semantic()
        return self

    def _edge(self, a: str, b: str) -> dict[str, Any] | None:
        if a == b or a not in self.terms or b not in self.terms:
            return None
        key = (a, b) if a < b else (b, a)
        return self.semantic_edges.setdefault(
            key, {"source": key[0], "target": key[1], "relationship_types": set(), "kinds": set(), "joins": [], "relations": []}
        )

    def _semantic(self) -> None:
        # Two Terms on the same table (NVIDIA's shared-table link).
        for ids in self.terms_by_primary.values():
            for i, a in enumerate(ids):
                for b in ids[i + 1:]:
                    edge = self._edge(a, b)
                    if edge:
                        edge["relationship_types"].add("SHARED_TABLE")
                        edge["kinds"].add("shared_table")
        # Two Terms whose tables an accepted join links.
        for r in self.relationships:
            if r["status"] != "accepted" or r["source_table_id"] == r["target_table_id"]:
                continue
            for a in self.terms_by_primary.get(r["source_table_id"], []):
                for b in self.terms_by_primary.get(r["target_table_id"], []):
                    edge = self._edge(a, b)
                    if edge:
                        edge["relationship_types"].add("JOIN")
                        edge["kinds"].add("join")
                        edge["joins"].append(_join_label(r))
        # Typed Term relations (is_a, part_of, ...).
        for tr in self.term_relations:
            edge = self._edge(tr["source_term_id"], tr["target_term_id"])
            if edge:
                edge["relationship_types"].add(tr["relation"])
                edge["kinds"].add("term_relation")
                edge["relations"].append(
                    {"id": tr["id"], "source": tr["source_term_id"], "relation": tr["relation"], "target": tr["target_term_id"], "status": tr["status"]}
                )

    def neighbors(self, term_id: str) -> set[str]:
        out: set[str] = set()
        for a, b in self.semantic_edges:
            if a == term_id:
                out.add(b)
            elif b == term_id:
                out.add(a)
        return out

    def related_counts(self) -> dict[str, int]:
        counts: dict[str, int] = defaultdict(int)
        for a, b in self.semantic_edges:
            counts[a] += 1
            counts[b] += 1
        return counts


def _join_label(r: dict[str, Any]) -> str:
    return f"{r['source_table']}.{r['source_column']} = {r['target_table']}.{r['target_column']}"


def _rows(con: sqlite3.Connection, sql: str, params: tuple | list = ()) -> list[dict[str, Any]]:
    return [_decode(r) for r in con.execute(sql, params).fetchall()]  # type: ignore[misc]


RELATIONSHIP_SQL = """
SELECT r.*,
       sc.name AS source_column, sc.sample_values AS source_sample_values, sc.pii AS source_pii,
       sc.value_set_complete AS source_complete, st.id AS source_table_id, st.name AS source_table,
       st.schema_name AS source_schema,
       tc.name AS target_column, tc.sample_values AS target_sample_values, tc.pii AS target_pii,
       tc.value_set_complete AS target_complete, tt.id AS target_table_id, tt.name AS target_table,
       tt.schema_name AS target_schema
FROM relationship r
JOIN catalog_column sc ON sc.id = r.source_column_id
JOIN catalog_table st ON st.id = sc.table_id
JOIN catalog_column tc ON tc.id = r.target_column_id
JOIN catalog_table tt ON tt.id = tc.table_id
"""


class Reader:
    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self._lock = threading.Lock()
        self._model: Model | None = None

    @contextmanager
    def snapshot(self) -> Iterator[sqlite3.Connection]:
        if not self.path.exists():
            raise ApiError(503, "The ontology store does not exist yet.")
        con = sqlite3.connect(f"{self.path.resolve().as_uri()}?mode=ro", uri=True, timeout=30)
        con.row_factory = sqlite3.Row
        try:
            con.execute("BEGIN")  # one read transaction: every query below sees the same snapshot
            yield con
        finally:
            con.rollback()
            con.close()

    @staticmethod
    def revision(con: sqlite3.Connection) -> int:
        row = con.execute("SELECT value FROM meta WHERE key = 'revision'").fetchone()
        return int(row[0]) if row else 0

    def model(self, con: sqlite3.Connection) -> Model:
        rev = self.revision(con)
        with self._lock:
            if self._model is not None and self._model.revision == rev:
                return self._model
        model = self._load(con, rev)
        with self._lock:
            self._model = model
        return model

    @staticmethod
    def _load(con: sqlite3.Connection, rev: int) -> Model:
        datasources = {
            d["id"]: d
            for d in _rows(con, "SELECT id, name, dialect, description, created_at, scanned_at FROM datasource ORDER BY name")
        }
        tables = {
            t["id"]: t
            for t in _rows(
                con,
                "SELECT t.id, t.datasource_id, t.schema_name, t.name, t.table_type, t.description, t.row_count, "
                "(SELECT COUNT(*) FROM catalog_column c WHERE c.table_id = t.id) AS columns_count FROM catalog_table t",
            )
        }
        terms = {
            t["id"]: t
            for t in _rows(
                con,
                "SELECT id, datasource_id, name, description, synonyms, status, primary_table_id, note, created_at, "
                "updated_at, certified_at, kind, body, spec FROM term ORDER BY name",
            )
            if not is_builtin(t)
        }
        attributes = _rows(
            con,
            "SELECT a.id, a.term_id, a.column_id, a.display_name, a.description, a.synonyms, c.name AS column_name, "
            "c.data_type, c.table_id, c.sample_values, c.pii, c.value_set_complete, c.ordinal "
            "FROM column_attribute a JOIN catalog_column c ON c.id = a.column_id ORDER BY c.ordinal",
        )
        sql_attributes = _rows(con, "SELECT * FROM sql_attribute ORDER BY name")
        relationships = _rows(con, RELATIONSHIP_SQL + " ORDER BY st.schema_name, st.name, sc.ordinal")
        term_relations = _rows(con, "SELECT * FROM term_relation ORDER BY created_at")
        return Model(rev, datasources, tables, terms, attributes, sql_attributes, relationships, term_relations).build()


# --------------------------------------------------------------------------- the API
class WebApi:
    def __init__(self, service: Any) -> None:
        self.svc = service
        self.reader = Reader(service.store.path)

    # -- shared views
    def _ds_name(self, m: Model, ds_id: str | None) -> str | None:
        return (m.datasources.get(ds_id or "") or {}).get("name")

    def _table_ref(self, m: Model, table_id: str, relationship: str | None = None) -> dict[str, Any]:
        t = m.tables[table_id]
        out = {
            "id": t["id"],
            "name": t["name"],
            "schema_id": _schema_id(t["datasource_id"], t["schema_name"]),
            "schema_name": t["schema_name"],
            "db_id": t["datasource_id"],
            "database_id": t["datasource_id"],
            "database_name": self._ds_name(m, t["datasource_id"]),
            "table_type": _table_type(t["table_type"]),
        }
        if relationship:
            out["relationship"] = relationship
        return out

    def _term_base(self, m: Model, t: dict[str, Any]) -> dict[str, Any]:
        table = m.tables.get(t.get("primary_table_id") or "")
        return {
            "id": t["id"],
            "name": t["name"],
            "description": t.get("description"),
            "synonyms": _list(t.get("synonyms")),
            "zones": [],
            "tags": [],
            "status": t["status"],
            "kind": t.get("kind") or "entity",
            "database_id": t["datasource_id"],
            "database_name": self._ds_name(m, t["datasource_id"]),
            "table": self._table_ref(m, table["id"]) if table else None,
        }

    def _term_item(self, m: Model, t: dict[str, Any]) -> dict[str, Any]:
        schemas = sorted({m.tables[tid]["schema_name"] for tid in m.term_tables.get(t["id"], {}) if tid in m.tables})
        return {**self._term_base(m, t), "schema_names": schemas}

    def _column_attribute(self, m: Model, a: dict[str, Any]) -> dict[str, Any]:
        table = m.tables.get(a["table_id"])
        primary = {
            "id": a["column_id"],
            "column_name": a["column_name"],
            "table_id": a["table_id"],
            "table_name": table["name"] if table else None,
            "schema_id": _schema_id(table["datasource_id"], table["schema_name"]) if table else None,
            "db_id": table["datasource_id"] if table else None,
        }
        referenced = [
            {
                "id": r["target_column_id"],
                "column_name": r["target_column"],
                "table_id": r["target_table_id"],
                "table_name": r["target_table"],
                "schema_id": _schema_id(r["datasource_id"], r["target_schema"]),
                "db_id": r["datasource_id"],
                "status": r["status"],
            }
            for r in m.relationships
            if r["source_column_id"] == a["column_id"] and r["status"] == "accepted"
        ]
        term = m.terms.get(a["term_id"]) or {}
        return {
            "id": a["id"],
            "name": a["display_name"],
            "description": a.get("description"),
            "synonyms": _list(a.get("synonyms")),
            "term_id": a["term_id"],
            "term_name": term.get("name"),
            "source_column": a["column_name"],
            "datatype": a.get("data_type"),
            "table_id": a["table_id"],
            "table_name": table["name"] if table else None,
            "schema_name": table["schema_name"] if table else None,
            "sample_values": _samples(a),
            "pii": bool(a.get("pii")),
            "primary_column": primary,
            "referenced_columns": referenced,
            "zones": [],
            "tags": [],
        }

    def _sql_attribute(self, m: Model, s: dict[str, Any]) -> dict[str, Any]:
        term = m.terms.get(s["term_id"]) or {}
        return {
            "id": s["id"],
            "name": s["name"],
            "description": s.get("description"),
            "expression": s["expression"],
            "kind": s["kind"],
            "source": s.get("source"),
            "status": s["status"],
            "validation": s.get("validation"),
            "term_id": s["term_id"],
            "term_name": term.get("name"),
            "database_id": term.get("datasource_id"),
            "database_name": self._ds_name(m, term.get("datasource_id")),
            "created": s.get("created_at"),
            "modified": s.get("updated_at"),
            "certified_at": s.get("certified_at"),
            "zones": [],
            "tags": [],
        }

    def _relationship(self, r: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": r["id"],
            "database_id": r["datasource_id"],
            "source_table_id": r["source_table_id"],
            "source_schema": r["source_schema"],
            "source_table": r["source_table"],
            "source_column_id": r["source_column_id"],
            "source_column": r["source_column"],
            "target_table_id": r["target_table_id"],
            "target_schema": r["target_schema"],
            "target_table": r["target_table"],
            "target_column_id": r["target_column_id"],
            "target_column": r["target_column"],
            "origin": r["origin"],
            "status": r["status"],
            "confidence": r.get("confidence"),
            "evidence": r.get("evidence"),
            "cardinality": r.get("cardinality"),
            "role": r.get("role"),
            "is_default": bool(r.get("is_default")),
            "description": r.get("description"),
            "verification_layer": r.get("verification_layer"),
            "updated_at": r.get("updated_at"),
        }

    def _semantic_link(self, e: dict[str, Any]) -> dict[str, Any]:
        return {
            "source": e["source"],
            "target": e["target"],
            "relationship_types": sorted(e["relationship_types"]),
            "kinds": sorted(e["kinds"]),
            "joins": e["joins"],
            "relations": e["relations"],
        }

    def _term(self, m: Model, term_id: str) -> dict[str, Any]:
        t = m.terms.get(term_id)
        if t is None:
            raise ApiError(404, "Term not found")
        return t

    # -- /api/terms
    def terms(self, req: Request) -> dict[str, Any]:
        query = (req.query_params.get("query") or "").strip().casefold()
        sort_by = req.query_params.get("sort_by") or "name"
        if sort_by not in SORT_KEYS:
            raise ApiError(422, f"Unknown sort_by: {sort_by!r}; expected one of {list(SORT_KEYS)}")
        descending = _flag(req, "descending")
        statuses = _csv(req, "filter_certifications", TERM_STATUSES) or _csv(req, "filter_statuses", TERM_STATUSES)
        kinds = _csv(req, "filter_kinds", ("entity", "concept"))
        database_id = req.query_params.get("database_id")
        skip, limit = _page(req)
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        related = m.related_counts()
        rows = []
        for t in m.terms.values():
            if database_id and t["datasource_id"] != database_id:
                continue
            if statuses and t["status"] not in statuses:
                continue
            if kinds and (t.get("kind") or "entity") not in kinds:
                continue
            if query and not any(query in str(v or "").casefold() for v in [t["name"], t.get("description"), *_list(t.get("synonyms"))]):
                continue
            rows.append(t)
        n_col = {tid: len(m.attrs_by_term.get(tid, [])) for tid in m.terms}
        n_sql = {tid: len(m.sql_by_term.get(tid, [])) for tid in m.terms}
        sorters: dict[str, Callable[[dict[str, Any]], Any]] = {
            "name": lambda t: t["name"].casefold(),
            "certification": lambda t: (t["status"], t["name"].casefold()),
            "status": lambda t: (t["status"], t["name"].casefold()),
            "attributes": lambda t: (n_col[t["id"]] + n_sql[t["id"]], t["name"].casefold()),
            "column_attributes": lambda t: (n_col[t["id"]], t["name"].casefold()),
            "sql_attributes": lambda t: (n_sql[t["id"]], t["name"].casefold()),
            "related_terms": lambda t: (related.get(t["id"], 0), t["name"].casefold()),
        }
        rows.sort(key=sorters[sort_by], reverse=descending)
        page = _sliced(rows, skip, limit)
        return {
            "terms": [self._term_item(m, t) for t in page],
            "total": len(rows),
            "column_attribute_counts": [{"term_id": t["id"], "count": n_col[t["id"]]} for t in page],
            "sql_attribute_counts": [{"term_id": t["id"], "count": n_sql[t["id"]]} for t in page],
            "related_counts": [{"term_id": t["id"], "count": related.get(t["id"], 0)} for t in page],
        }

    def term(self, req: Request) -> dict[str, Any]:
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        t = self._term(m, _path(req, "term_id"))
        tables = [self._table_ref(m, tid, rel) for tid, rel in m.term_tables.get(t["id"], {}).items() if tid in m.tables]
        related = []
        for other in sorted(m.neighbors(t["id"]), key=lambda x: m.terms[x]["name"].casefold()):
            key = (t["id"], other) if t["id"] < other else (other, t["id"])
            o = m.terms[other]
            related.append({"id": o["id"], "name": o["name"], "description": o.get("description"), **self._semantic_link(m.semantic_edges[key])})
        return {
            "data": {
                **self._term_item(m, t),
                "note": t.get("note"),
                "body": t.get("body"),
                "certified_at": t.get("certified_at"),
                "created": t.get("created_at"),
                "modified": t.get("updated_at"),
                "table_count": len(tables),
                "tables": tables,
                "related_terms": related,
                "column_attribute_count": len(m.attrs_by_term.get(t["id"], [])),
                "sql_attribute_count": len(m.sql_by_term.get(t["id"], [])),
            }
        }

    def term_column_attributes(self, req: Request) -> dict[str, Any]:
        skip, limit = _page(req)
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        t = self._term(m, _path(req, "term_id"))
        rows = [self._column_attribute(m, a) for a in m.attrs_by_term.get(t["id"], [])]
        page = _sliced(rows, skip, limit)
        return {"data": page, "count": len(page), "total": len(rows)}

    def term_sql_attributes(self, req: Request) -> dict[str, Any]:
        skip, limit = _page(req)
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        t = self._term(m, _path(req, "term_id"))
        rows = [self._sql_attribute(m, s) for s in m.sql_by_term.get(t["id"], [])]
        page = _sliced(rows, skip, limit)
        return {"data": page, "count": len(page), "total": len(rows)}

    # -- /api/sql-attributes
    def sql_attributes(self, req: Request) -> dict[str, Any]:
        database_id = req.query_params.get("database_id")
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        rows = [
            self._sql_attribute(m, s)
            for s in m.sql_attributes
            if s["term_id"] in m.terms and (not database_id or m.terms[s["term_id"]]["datasource_id"] == database_id)
        ]
        return {"data": rows, "count": len(rows)}

    def sql_attribute(self, req: Request) -> dict[str, Any]:
        attr_id = _path(req, "attr_id")
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        for s in m.sql_attributes:
            if s["id"] == attr_id and s["term_id"] in m.terms:
                return {"data": self._sql_attribute(m, s)}
        raise ApiError(404, f"SqlAttribute '{attr_id}' not found")

    # -- /api/datasources
    def _schemas(self, m: Model, ds_id: str) -> list[dict[str, Any]]:
        per: dict[str, dict[str, Any]] = {}
        for t in m.tables.values():
            if t["datasource_id"] != ds_id:
                continue
            s = per.setdefault(
                t["schema_name"],
                {"id": _schema_id(ds_id, t["schema_name"]), "schema_name": t["schema_name"], "database_id": ds_id,
                 "tables_count": 0, "modeled_tables_count": 0, "columns_count": 0, "mapped_columns_count": 0, "tags": []},
            )
            s["tables_count"] += 1
            s["columns_count"] += t["columns_count"] or 0
            s["mapped_columns_count"] += len(m.mapped_columns.get(t["id"], ()))
            if m.table_terms.get(t["id"]):
                s["modeled_tables_count"] += 1
        return [per[k] for k in sorted(per)]

    def dbs(self, req: Request) -> dict[str, Any]:
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        rows = []
        for d in m.datasources.values():
            # The datasource URL is never returned: it can carry credentials.
            rows.append(
                {
                    "id": d["id"],
                    "name": d["name"],
                    "description": d.get("description"),
                    "dialect": d.get("dialect"),
                    "created": d.get("created_at"),
                    "pulled": d.get("scanned_at"),
                    "num_of_schemas": len({t["schema_name"] for t in m.tables.values() if t["datasource_id"] == d["id"]}),
                    "num_of_terms": sum(1 for t in m.terms.values() if t["datasource_id"] == d["id"]),
                    "schemas": [],
                }
            )
        return {"data": rows, "count": len(rows)}

    def schemas(self, req: Request) -> dict[str, Any]:
        ds_id = _path(req, "db_id")
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        if ds_id not in m.datasources:
            raise ApiError(404, "Database not found")
        rows = self._schemas(m, ds_id)
        return {"schemas_count": len(rows), "schemas": rows}

    def tables(self, req: Request) -> dict[str, Any]:
        ds_id, schema = _split_schema_id(_path(req, "schema_id"))
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        rows = sorted(
            (t for t in m.tables.values() if t["datasource_id"] == ds_id and t["schema_name"] == schema),
            key=lambda t: t["name"].casefold(),
        )
        if not rows and ds_id not in m.datasources:
            raise ApiError(404, "Schema not found")
        data = [
            {
                **self._table_ref(m, t["id"]),
                "description": t.get("description"),
                "row_count": t.get("row_count"),
                "columns_count": t["columns_count"],
                "terms_count": len(m.table_terms.get(t["id"], {})),
                "mapped_columns_count": len(m.mapped_columns.get(t["id"], ())),
                "tags": [],
            }
            for t in rows
        ]
        return {"data": data, "count": len(data)}

    def columns(self, req: Request) -> dict[str, Any]:
        table_id = _path(req, "table_id")
        skip, limit = _page(req)
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
            if table_id not in m.tables:
                raise ApiError(404, "Table not found")
            cols = _rows(con, "SELECT * FROM catalog_column WHERE table_id = ? ORDER BY ordinal, name", (table_id,))
        attrs: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for a in m.attributes:
            if a["table_id"] == table_id and a["term_id"] in m.terms:
                attrs[a["column_id"]].append({"id": a["id"], "term_id": a["term_id"], "term_name": m.terms[a["term_id"]]["name"], "display_name": a["display_name"]})
        t = m.tables[table_id]
        page = _sliced(cols, skip, limit)
        return {
            "data": {
                **self._table_ref(m, table_id),
                "table_id": table_id,
                "table_name": t["name"],
                "description": t.get("description"),
                "columns_count": len(cols),
                "columns": [
                    {
                        "id": c["id"],
                        "ordinal_position": c.get("ordinal"),
                        "column_name": c["name"],
                        "data_type": c.get("data_type"),
                        "description": c.get("description"),
                        "sample_values": _samples(c),
                        "pii": bool(c.get("pii")),
                        "is_nullable": None if c.get("is_nullable") is None else bool(c["is_nullable"]),
                        "is_unique": None if c.get("is_unique") is None else bool(c["is_unique"]),
                        "null_fraction": c.get("null_fraction"),
                        "attributes": attrs.get(c["id"], []),
                        "tags": [],
                    }
                    for c in page
                ],
            },
            "count": 1,
            "total": len(cols),
        }

    # -- /api/exploration
    def _data_edges(self, m: Model, statuses: tuple[str, ...]) -> dict[tuple[str, str], dict[str, Any]]:
        edges: dict[tuple[str, str], dict[str, Any]] = {}
        for r in m.relationships:
            if r["status"] not in statuses or r["source_table_id"] == r["target_table_id"]:
                continue
            a, b = r["source_table_id"], r["target_table_id"]
            flip = b < a
            key = (b, a) if flip else (a, b)
            edge = edges.setdefault(
                key,
                {"source": key[0], "target": key[1], "queries": [], "via_foreign_key": True, "foreign_keys": [],
                 "relationship_types": ["FOREIGN_KEY"], "statuses": set()},
            )
            src = {"pii": r["source_pii"], "sample_values": r["source_sample_values"], "value_set_complete": r["source_complete"]}
            tgt = {"pii": r["target_pii"], "sample_values": r["target_sample_values"], "value_set_complete": r["target_complete"]}
            pair = {
                "relationship_id": r["id"],
                "status": r["status"],
                "source_column": r["source_column"],
                "target_column": r["target_column"],
                "source_sample_values": _samples(src),
                "target_sample_values": _samples(tgt),
            }
            if flip:
                pair.update(source_column=r["target_column"], target_column=r["source_column"],
                            source_sample_values=pair["target_sample_values"], target_sample_values=pair["source_sample_values"])
            edge["foreign_keys"].append(pair)
            edge["statuses"].add(r["status"])
        for e in edges.values():
            e["statuses"] = sorted(e["statuses"])
        return edges

    def _statuses(self, req: Request) -> tuple[str, ...]:
        chosen = _csv(req, "statuses", RELATIONSHIP_STATUSES)
        if chosen:
            return tuple(chosen)
        return ("accepted", "proposed") if _flag(req, "include_proposed") else ("accepted",)

    def data_graph(self, req: Request) -> dict[str, Any]:
        limit = _int(req, "limit", GRAPH_DEFAULT_LIMIT, 1, GRAPH_MAX_LIMIT) or GRAPH_DEFAULT_LIMIT
        database_id = req.query_params.get("database_id")
        all_tables = _flag(req, "all_tables")
        statuses = self._statuses(req)
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        edges = self._data_edges(m, statuses)
        linked = {x for key in edges for x in key}
        degree: dict[str, int] = defaultdict(int)
        for a, b in edges:
            degree[a] += 1
            degree[b] += 1
        candidates = [
            t for t in m.tables.values()
            if (not database_id or t["datasource_id"] == database_id)
            and (all_tables or t["id"] in linked or m.table_terms.get(t["id"]))
        ]
        candidates.sort(key=lambda t: (t["schema_name"].casefold(), t["name"].casefold()))
        shown = candidates[:limit]
        ids = {t["id"] for t in shown}
        nodes = [
            {
                "id": t["id"],
                "name": t["name"],
                "description": t.get("description"),
                "table_type": _table_type(t["table_type"]),
                "database_id": t["datasource_id"],
                "database_name": self._ds_name(m, t["datasource_id"]),
                "schema_id": _schema_id(t["datasource_id"], t["schema_name"]),
                "schema_name": t["schema_name"],
                "columns_count": t["columns_count"],
                "terms_count": len(m.table_terms.get(t["id"], {})),
                "relationship_count": degree.get(t["id"], 0),
                "zones": [],
            }
            for t in shown
        ]
        links = [e for key, e in edges.items() if key[0] in ids and key[1] in ids]
        return {"data": {"nodes": nodes, "links": links, "total_nodes": len(candidates), "truncated": len(candidates) > len(shown)}}

    def semantic_graph(self, req: Request) -> dict[str, Any]:
        limit = _int(req, "limit", GRAPH_DEFAULT_LIMIT, 1, GRAPH_MAX_LIMIT) or GRAPH_DEFAULT_LIMIT
        database_id = req.query_params.get("database_id")
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        related = m.related_counts()
        candidates = [t for t in m.terms.values() if not database_id or t["datasource_id"] == database_id]
        candidates.sort(key=lambda t: t["name"].casefold())
        shown = candidates[:limit]
        ids = {t["id"] for t in shown}
        nodes = [
            {
                "id": t["id"],
                "name": t["name"],
                "description": t.get("description"),
                "synonyms": _list(t.get("synonyms")),
                "zones": [],
                "relationship_count": related.get(t["id"], 0),
                "column_attributes_count": len(m.attrs_by_term.get(t["id"], [])),
                "sql_attributes_count": len(m.sql_by_term.get(t["id"], [])),
                "status": t["status"],
                "kind": t.get("kind") or "entity",
                "database_id": t["datasource_id"],
            }
            for t in shown
        ]
        links = [self._semantic_link(e) for (a, b), e in m.semantic_edges.items() if a in ids and b in ids]
        return {"data": {"nodes": nodes, "links": links, "total_nodes": len(candidates), "truncated": len(candidates) > len(shown)}}

    def edges(self, req: Request) -> dict[str, Any]:
        statuses = self._statuses(req)
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        rows = list(self._data_edges(m, statuses).values())
        return {"data": rows, "count": len(rows)}

    def term_details(self, req: Request) -> dict[str, Any]:
        skip, limit = _page(req)
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        t = self._term(m, _path(req, "term_id"))
        tables = [
            {**self._table_ref(m, tid, rel), "description": m.tables[tid].get("description")}
            for tid, rel in m.term_tables.get(t["id"], {}).items() if tid in m.tables
        ]
        return {"data": {"tables": _sliced(tables, skip, limit), "tables_total": len(tables)}}

    def table_details(self, req: Request) -> dict[str, Any]:
        skip, limit = _page(req)
        table_id = _path(req, "table_id")
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        if table_id not in m.tables:
            raise ApiError(404, "Table not found")
        terms = [
            {"id": tid, "name": m.terms[tid]["name"], "description": m.terms[tid].get("description"), "status": m.terms[tid]["status"], "relationship": rel}
            for tid, rel in m.table_terms.get(table_id, {}).items() if tid in m.terms
        ]
        fks = [self._relationship(r) for r in m.relationships if table_id in (r["source_table_id"], r["target_table_id"])]
        return {"data": {"queries": [], "terms": _sliced(terms, skip, limit), "terms_total": len(terms), "semantic_fks": fks}}

    def node_relationships(self, req: Request) -> dict[str, Any]:
        layer = req.query_params.get("layer")
        if layer not in ("data", "semantic"):
            raise ApiError(422, "layer must be 'data' or 'semantic'")
        node_id = _path(req, "node_id")
        skip, limit = _page(req)
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        if layer == "semantic":
            self._term(m, node_id)
            related = m.related_counts()
            nodes = [{"id": o, "name": m.terms[o]["name"], "relationship_count": related.get(o, 0)} for o in m.neighbors(node_id)]
        else:
            if node_id not in m.tables:
                raise ApiError(404, "Table not found")
            edges = self._data_edges(m, ("accepted",))
            degree: dict[str, int] = defaultdict(int)
            for a, b in edges:
                degree[a] += 1
                degree[b] += 1
            others = {b if a == node_id else a for a, b in edges if node_id in (a, b)}
            nodes = [
                {"id": o, "name": m.tables[o]["name"], "relationship_count": degree.get(o, 0),
                 "table_type": _table_type(m.tables[o]["table_type"]), "database_id": m.tables[o]["datasource_id"],
                 "schema_id": _schema_id(m.tables[o]["datasource_id"], m.tables[o]["schema_name"])}
                for o in others
            ]
        nodes.sort(key=lambda n: n["name"].casefold())
        return {"data": {"nodes": _sliced(nodes, skip, limit), "total": len(nodes)}}

    # -- /api/x: what only this project keeps
    def x_meta(self, req: Request) -> dict[str, Any]:
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        return {
            "data": {
                "version": __version__,
                "revision": m.revision,
                "counts": {
                    "datasources": len(m.datasources),
                    "tables": len(m.tables),
                    "terms": len(m.terms),
                    "column_attributes": sum(len(v) for v in m.attrs_by_term.values()),
                    "sql_attributes": sum(len(v) for v in m.sql_by_term.values()),
                    "relationships": len(m.relationships),
                    "term_relations": len(m.term_relations),
                },
            }
        }

    def x_term_relations(self, req: Request) -> dict[str, Any]:
        database_id = req.query_params.get("database_id")
        term_id = req.query_params.get("term_id")
        status = _csv(req, "status")
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        rows = []
        for tr in m.term_relations:
            if database_id and tr["datasource_id"] != database_id:
                continue
            if term_id and term_id not in (tr["source_term_id"], tr["target_term_id"]):
                continue
            if status and tr["status"] not in status:
                continue
            rows.append(
                {
                    **{k: tr.get(k) for k in ("id", "relation", "description", "status", "evidence", "source_id", "valid_from",
                                              "valid_until", "superseded_by", "retracted_reason", "authorized_by", "authorized_at", "created_at")},
                    "database_id": tr["datasource_id"],
                    "source_term_id": tr["source_term_id"],
                    "source_term": (m.terms.get(tr["source_term_id"]) or {}).get("name"),
                    "target_term_id": tr["target_term_id"],
                    "target_term": (m.terms.get(tr["target_term_id"]) or {}).get("name"),
                }
            )
        return {"data": rows, "count": len(rows)}

    def x_relationships(self, req: Request) -> dict[str, Any]:
        database_id = req.query_params.get("database_id")
        table_id = req.query_params.get("table_id")
        statuses = _csv(req, "status", RELATIONSHIP_STATUSES)
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        rows = [
            self._relationship(r)
            for r in m.relationships
            if (not database_id or r["datasource_id"] == database_id)
            and (not table_id or table_id in (r["source_table_id"], r["target_table_id"]))
            and (not statuses or r["status"] in statuses)
        ]
        return {"data": rows, "count": len(rows)}

    def x_changes(self, req: Request) -> dict[str, Any]:
        limit = _int(req, "limit", 50, 1, 500) or 50
        skip = _int(req, "skip", 0, 0, None) or 0
        scans = _flag(req, "include_scans")
        where = "" if scans else "WHERE NOT (entity_type = 'datasource' AND action = 'scan')"
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
            total = con.execute(f"SELECT COUNT(*) FROM changelog {where}").fetchone()[0]
            rows = _rows(con, f"SELECT * FROM changelog {where} ORDER BY seq DESC LIMIT ? OFFSET ?", (limit, skip))
        out = []
        for r in rows:
            detail = r.get("detail") if isinstance(r.get("detail"), dict) else {}
            subject = (
                (m.terms.get(r.get("entity_id") or "") or {}).get("name")
                or detail.get("name") or detail.get("question") or detail.get("table") or r.get("entity_id") or ""
            )
            out.append({"seq": r["seq"], "at": r["at"], "entity_type": r["entity_type"], "entity_id": r.get("entity_id"),
                        "action": r["action"], "subject": subject, "detail": r.get("detail")})
        return {"data": out, "count": len(out), "total": total}

    def x_term_sources(self, req: Request) -> dict[str, Any]:
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        t = self._term(m, _path(req, "term_id"))
        rows = self.svc.knowledge.term_sources(t["id"])
        return {"data": rows, "count": len(rows)}

    def x_coverage(self, req: Request) -> dict[str, Any]:
        database_id = req.query_params.get("database_id")
        with self.reader.snapshot() as con:
            m = self.reader.model(con)
        rows = []
        for ds_id, d in m.datasources.items():
            if database_id and ds_id != database_id:
                continue
            for s in self._schemas(m, ds_id):
                rows.append({**s, "database_name": d["name"]})
        return {"data": rows, "count": len(rows)}


# ------------------------------------------------------------------------- the routes
def _json(fn: Callable[[Request], dict[str, Any]]) -> Callable[[Request], Any]:
    async def endpoint(request: Request) -> Response:
        try:
            data = await run_in_threadpool(fn, request)
        except ApiError as exc:
            return JSONResponse({"detail": exc.detail}, status_code=exc.status)
        except sqlite3.OperationalError as exc:
            logger.warning("web api: %s", exc)
            return JSONResponse({"detail": f"The ontology store is busy or unavailable: {exc}"}, status_code=503)
        return JSONResponse(data)

    return endpoint


def _static(request: Request) -> Response:
    rel = str(request.path_params.get("path") or "")
    index = WEB_DIR / "index.html"
    target = (WEB_DIR / rel).resolve() if rel else index
    if rel and (not target.is_relative_to(WEB_DIR.resolve()) or not target.is_file()):
        target = index  # client-side routes fall back to the page
    if not target.is_file():
        return PlainTextResponse("The web UI is not built into this package.", status_code=404)
    cache = "public, max-age=31536000, immutable" if rel.startswith("assets/") and target != index else "no-cache"
    return FileResponse(target, headers={"Cache-Control": cache})


def web_enabled() -> bool:
    return os.environ.get("AUTO_ONTOLOGY_WEB", "1").strip().lower() not in ("0", "false", "no", "off")


def register_web(mcp: Any, service: Any) -> None:
    """Attach the read-only API (/api/...) and the viewer (/ui/) to the server's HTTP app."""
    if not web_enabled():
        return
    api = WebApi(service)
    routes: list[tuple[str, Callable[[Request], dict[str, Any]]]] = [
        ("/api/terms", api.terms),
        ("/api/terms/{term_id}", api.term),
        ("/api/terms/{term_id}/column-attributes", api.term_column_attributes),
        ("/api/terms/{term_id}/sql-attributes", api.term_sql_attributes),
        ("/api/sql-attributes", api.sql_attributes),
        ("/api/sql-attributes/{attr_id}", api.sql_attribute),
        ("/api/datasources/dbs", api.dbs),
        ("/api/datasources/schemas/{db_id}", api.schemas),
        ("/api/datasources/tables/{schema_id}", api.tables),
        ("/api/datasources/columns/{table_id}", api.columns),
        ("/api/exploration/graph", api.data_graph),
        ("/api/exploration/semantic-graph", api.semantic_graph),
        ("/api/exploration/edges", api.edges),
        ("/api/exploration/terms/{term_id}/details", api.term_details),
        ("/api/exploration/tables/{table_id}/details", api.table_details),
        ("/api/exploration/nodes/{node_id}/relationships", api.node_relationships),
        ("/api/x/meta", api.x_meta),
        ("/api/x/term-relations", api.x_term_relations),
        ("/api/x/relationships", api.x_relationships),
        ("/api/x/changes", api.x_changes),
        ("/api/x/terms/{term_id}/sources", api.x_term_sources),
        ("/api/x/coverage", api.x_coverage),
    ]
    for path, fn in routes:
        mcp.custom_route(path, methods=["GET"])(_json(fn))

    @mcp.custom_route("/api/{rest:path}", methods=["GET"])
    async def api_not_found(_: Request) -> Response:
        return JSONResponse({"detail": "Not Found"}, status_code=404)

    @mcp.custom_route("/ui", methods=["GET"])
    async def ui_root(_: Request) -> Response:
        # Relative, so a /<token>/ui bookmark keeps its prefix.
        return RedirectResponse("ui/", status_code=307)

    @mcp.custom_route("/ui/{path:path}", methods=["GET"])
    async def ui(request: Request) -> Response:
        return await run_in_threadpool(_static, request)
