"""The read-only REST API and /ui viewer mounted on the HTTP server (web_api.py)."""

from __future__ import annotations

import pytest
from starlette.testclient import TestClient

from auto_ontology_mcp.server import build_server
from auto_ontology_mcp.service import OntologyService


@pytest.fixture()
def client(modeled: OntologyService) -> TestClient:
    return TestClient(build_server(modeled.settings, modeled).http_app())


def _first_term(client: TestClient) -> dict:
    terms = client.get("/api/terms").json()["terms"]
    assert terms
    return terms[0]


def test_terms_list_follows_nvidia_envelope(client: TestClient, modeled: OntologyService) -> None:
    body = client.get("/api/terms").json()
    assert set(body) == {"terms", "total", "column_attribute_counts", "sql_attribute_counts", "related_counts"}
    assert body["total"] == len(body["terms"]) > 0
    names = [t["name"] for t in body["terms"]]
    assert names == sorted(names, key=str.casefold)
    t = body["terms"][0]
    # Collections NVIDIA has but this store has none of are empty lists; judgements are left out.
    assert t["zones"] == [] and t["tags"] == []
    assert "certification" not in t and "owner_id" not in t
    assert t["status"] in ("draft", "certified", "deprecated")
    ids = {x["id"] for x in body["terms"]}
    assert {c["term_id"] for c in body["column_attribute_counts"]} == ids

    page = client.get("/api/terms", params={"skip": 1, "limit": 2}).json()
    assert page["total"] == body["total"] and [x["id"] for x in page["terms"]] == [x["id"] for x in body["terms"][1:3]]
    assert client.get("/api/terms", params={"query": names[0][:3]}).json()["total"] >= 1


def test_bad_parameters_are_422(client: TestClient) -> None:
    assert client.get("/api/terms", params={"limit": 101}).status_code == 422
    assert client.get("/api/terms", params={"filter_certifications": "pending"}).status_code == 422
    r = client.get("/api/terms", params={"sort_by": "nope"})
    assert r.status_code == 422 and "detail" in r.json()
    assert client.get("/api/exploration/nodes/x/relationships").status_code == 422


def test_term_detail_and_attributes(client: TestClient) -> None:
    term = _first_term(client)
    detail = client.get(f"/api/terms/{term['id']}").json()["data"]
    assert detail["id"] == term["id"] and isinstance(detail["related_terms"], list)
    assert detail["table_count"] == len(detail["tables"])
    cols = client.get(f"/api/terms/{term['id']}/column-attributes").json()
    assert set(cols) == {"data", "count", "total"} and cols["count"] == len(cols["data"])
    sqls = client.get(f"/api/terms/{term['id']}/sql-attributes").json()
    assert sqls["count"] == len(sqls["data"])
    missing = client.get("/api/terms/nope")
    assert missing.status_code == 404 and missing.json() == {"detail": "Term not found"}


def test_catalog_never_returns_the_datasource_url(client: TestClient, modeled: OntologyService) -> None:
    dbs = client.get("/api/datasources/dbs").json()
    assert dbs["count"] >= 1
    assert all("url" not in d for d in dbs["data"])
    ds = dbs["data"][0]
    schemas = client.get(f"/api/datasources/schemas/{ds['id']}").json()
    assert schemas["schemas_count"] == len(schemas["schemas"]) >= 1
    schema = schemas["schemas"][0]
    tables = client.get(f"/api/datasources/tables/{schema['id']}").json()
    assert tables["count"] >= 1
    table = tables["data"][0]
    cols = client.get(f"/api/datasources/columns/{table['id']}").json()
    assert cols["count"] == 1 and cols["total"] == len(cols["data"]["columns"])
    assert client.get("/api/datasources/columns/nope").status_code == 404
    for d in modeled.store.datasources():
        assert d["url"] not in client.get("/api/datasources/dbs").text


def test_pii_column_values_are_withheld(client: TestClient, modeled: OntologyService) -> None:
    tagged = modeled.store.one("SELECT c.id, c.table_id FROM catalog_column c WHERE c.pii = 1 LIMIT 1")
    if tagged is None:
        col = modeled.store.one("SELECT id, table_id FROM catalog_column WHERE sample_values IS NOT NULL LIMIT 1")
        with modeled.store.tx() as con:
            con.execute("UPDATE catalog_column SET pii = 1 WHERE id = ?", (col["id"],))
        tagged = col
    cols = client.get(f"/api/datasources/columns/{tagged['table_id']}").json()["data"]["columns"]
    row = next(c for c in cols if c["id"] == tagged["id"])
    assert row["pii"] is True and row["sample_values"] is None


def test_graphs(client: TestClient) -> None:
    data = client.get("/api/exploration/graph").json()["data"]
    assert data["nodes"] and data["truncated"] is False
    ids = {n["id"] for n in data["nodes"]}
    for link in data["links"]:
        assert link["source"] in ids and link["target"] in ids and link["source"] < link["target"]
        assert link["queries"] == [] and link["foreign_keys"] and "FOREIGN_KEY" in link["relationship_types"]
    for n in data["nodes"]:
        assert n["table_type"] in ("base table", "view", "materialized view") and n["zones"] == []
    small = client.get("/api/exploration/graph", params={"limit": 1}).json()["data"]
    assert len(small["nodes"]) == 1 and small["truncated"] is (len(data["nodes"]) > 1)

    sem = client.get("/api/exploration/semantic-graph").json()["data"]
    assert sem["nodes"]
    tids = {n["id"] for n in sem["nodes"]}
    for link in sem["links"]:
        assert link["source"] in tids and link["target"] in tids
        assert link["kinds"] and set(link["kinds"]) <= {"join", "shared_table", "term_relation"}
    assert client.get("/api/exploration/edges").json()["count"] == len(client.get("/api/exploration/edges").json()["data"])

    node = data["nodes"][0]["id"]
    rel = client.get(f"/api/exploration/nodes/{node}/relationships", params={"layer": "data"}).json()["data"]
    assert rel["total"] == len(rel["nodes"])
    det = client.get(f"/api/exploration/tables/{node}/details").json()["data"]
    assert det["queries"] == [] and det["terms_total"] == len(det["terms"])


def test_extensions(client: TestClient) -> None:
    meta = client.get("/api/x/meta").json()["data"]
    assert meta["counts"]["terms"] > 0
    assert client.get("/api/x/relationships", params={"status": "accepted"}).json()["count"] >= 0
    assert client.get("/api/x/relationships", params={"status": "bogus"}).status_code == 422
    changes = client.get("/api/x/changes", params={"limit": 5}).json()
    assert changes["count"] <= 5 and changes["total"] >= changes["count"]
    cov = client.get("/api/x/coverage").json()
    assert cov["count"] >= 1 and all(r["modeled_tables_count"] <= r["tables_count"] for r in cov["data"])
    term = _first_term(client)
    assert client.get(f"/api/x/terms/{term['id']}/sources").status_code == 200
    assert client.get("/api/x/term-relations").json()["count"] >= 0
    assert client.get("/api/nope").status_code == 404


def test_reads_follow_writes(client: TestClient, modeled: OntologyService) -> None:
    before = client.get("/api/x/meta").json()["data"]
    term = _first_term(client)
    with modeled.store.tx() as con:
        con.execute("UPDATE term SET description = 'changed by the test' WHERE id = ?", (term["id"],))
    after = client.get(f"/api/terms/{term['id']}").json()["data"]
    assert after["description"] == "changed by the test"
    assert client.get("/api/x/meta").json()["data"]["revision"] > before["revision"]


def test_ui_routes(client: TestClient) -> None:
    r = client.get("/ui", follow_redirects=False)
    assert r.status_code == 307 and r.headers["location"] == "ui/"
    page = client.get("/ui/")
    assert page.status_code in (200, 404)  # 404 only when the package was built without the UI
    assert client.get("/ui/../../pyproject.toml").status_code in (200, 404)
    assert "[project]" not in client.get("/ui/..%2F..%2Fpyproject.toml").text


def test_token_prefix_reaches_the_api(modeled: OntologyService) -> None:
    from starlette.middleware import Middleware

    from auto_ontology_mcp.http_auth import TokenMiddleware

    app = build_server(modeled.settings, modeled).http_app(middleware=[Middleware(TokenMiddleware, token="s3cret")])
    c = TestClient(app)
    assert c.get("/api/terms").status_code == 401
    assert c.get("/s3cret/api/terms").status_code == 200


def test_terms_search_matches_description_case_insensitively(client: TestClient, modeled: OntologyService) -> None:
    term = _first_term(client)
    marker = "DescriptionOnlyNeedle"
    assert marker.casefold() not in (term["name"] + " ".join(term["synonyms"])).casefold()
    with modeled.store.tx() as con:
        con.execute("UPDATE term SET description = ? WHERE id = ?", (f"Definition contains {marker} here", term["id"]))
    result = client.get("/api/terms", params={"query": "descriptiononlyneedle"}).json()
    assert [row["id"] for row in result["terms"]] == [term["id"]]
    assert client.get("/api/terms", params={"query": "absent-description-needle"}).json()["total"] == 0
