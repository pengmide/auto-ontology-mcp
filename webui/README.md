# Web viewer

A read-only page for browsing the ontology in a browser: Terms (definitions, column and SQL
attributes, related Terms, sources), the catalog (datasources → schemas → tables → columns, with
how much of each is modeled), an exploration graph of Terms or tables, and the changelog.

It is served by the HTTP server itself, next to `/mcp`: no extra process.

- Open `http://<host>:<port>/ui/`. With a token set (`--token` / `AUTO_ONTOLOGY_MCP_TOKEN`), put it
  in the path and bookmark `http://<host>:<port>/<token>/ui/`; the page's API calls stay under the
  same prefix.
- The REST API behind it is under `/api/` (see `src/auto_ontology_mcp/web_api.py`). Paths and
  envelopes follow NVIDIA Auto Ontology's REST API where this store has the same data;
  `/api/x/...` holds what only this project keeps (typed Term relations, join review, changelog,
  sources, coverage). Everything is read-only.
- `AUTO_ONTOLOGY_WEB=0` turns the page and the API off.

## Building

The built page is committed in `src/auto_ontology_mcp/web/`, so installing the package needs no
Node. After changing anything here:

```sh
cd webui
npm ci
npm run build        # type-checks, then writes ../src/auto_ontology_mcp/web/
```

`AOM_URL=http://host:8780/<token> npm run dev` serves the page with hot reload against a running
server.

The graph canvas (`src/nv/components/explorationPage/graph/`) and its icons are NVIDIA Auto
Ontology's own code (Apache-2.0); see `src/nv/README.md`.

The viewer's semantic/physical information split, graph interactions, and comparison with the
reference application are documented in [REDESIGN.md](REDESIGN.md).
