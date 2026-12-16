# Read-only viewer design

Concepts and physical tables are connected views of different objects. A concept keeps its
business definition, synonyms, semantic properties, SQL definitions, relations and evidence.
The catalog owns physical column types, samples and constraints. Property cards link to their
source table; catalog mappings link back to their concept. This avoids repeating the physical
column grid without losing business names and definitions.

Long definitions use a verbatim preview with an explicit expand action. Paragraphs and numbered
rules remain readable when expanded; the viewer does not generate summaries or infer structure.
The interface uses Chinese labels only, independent of browser locale. The concept directory
searches names, synonyms and definitions; filters by kind, status, datasource and schema;
groups by kind or datasource, sorts by name or counts, and paginates at 25 items. Full-page
concept details separate overview, semantic attributes, SQL definitions, relations and sources
into five URL-addressable tabs. Directory query parameters survive detail navigation, and
return restores the directory scroll position. Previous/next follows the filtered ordering.
Semantic attributes have their own searchable tab rather than a preview on the overview.
Business relations filter by direction and type; SQL expressions have a copy action. Failed
detail sections can be retried independently. Synonyms beyond five expand on demand.

The sidebar is 224px expanded and 64px collapsed, with an explicit toggle and localStorage
preference. Below 768px it becomes a modal drawer with Escape, focus containment and a
backdrop. The footer shows read-only workspace information and the version from /api/x/meta.
The existing canvas ResizeObserver adapts graph rendering when the sidebar width changes.

The backend term search also matches description using case-insensitive substring matching;
API envelopes and privacy restrictions remain unchanged. Business concepts may have no
physical table; entity and concept are labeled 表级实体 and 业务概念 respectively.

The exploration view reuses the existing NVIDIA canvas. Its integration adds search/focus,
node-kind filters, hover previews, relationship visibility, direct-edge highlighting and
expand/collapse by double click or the detail button. A concept expands to tables, related
concepts, column properties and SQL properties. A table expands to its schema, columns and
concepts, including tables reached from a concept. Expansion requests are cancelled logically
when collapsed or when leaving the layer. Shared objects remain while another expansion uses
them. Search covers the current graph and expanded objects, not the whole database.

No new runtime dependencies were added. The existing Sigma/Graphology/d3 stack remains the
largest part of the bundle; a UI framework would add maintenance and payload without being
needed for these four pages.

## NVIDIA comparison

This is a comparison with the locally reviewed NVIDIA Auto Ontology frontend at commit
`1ecfbc47`, not a claim of parity with a later upstream release.

| Capability | NVIDIA frontend | This viewer |
| --- | --- | --- |
| Concepts, definitions, synonyms, column and SQL properties | Yes | Read-only directory and full-page details with five tabs; semantic cards and source links |
| Datasource/schema/table/column browsing | Yes | Read-only, with modeling coverage and PII samples withheld |
| Semantic/data graphs, pan/zoom, search, hover, node-kind filters | Yes | Yes; search is limited to loaded objects |
| Expand concepts and tables | Yes | Yes, including tables reached from a concept |
| Recursive expansion of schemas, columns, properties and SQL | Yes | Not implemented |
| Select a connection and highlight endpoints/edge | Yes | Yes, for base graph relationships |
| Reconstruct semantic multi-hop paths and show connection modal | Yes | Not implemented; direct edge evidence only |
| Graph filters for schemas, certifications and zones/tags | Yes | Node kinds only; data layer also exposes proposed/all-table toggles |
| Query/analysis lineage and custom analysis nodes | Yes | Not implemented; current API does not provide equivalent query/analysis entities |
| Discovery jobs, chat, analysis and analytics pages | Yes | Not implemented |
| Editing, certification/review, connection management, users/SSO, API tokens | Yes | Outside this read-only viewer's scope |
| Typed relation evidence, sources and changelog | Different models/workflows | Existing local read-only views retained |

Zones/tags, query lineage and custom analyses cannot simply be enabled by styling the canvas:
they need equivalent persisted entities, API data and mappings. Other missing workflows are
product scope choices and would require separate implementation. The four browse pages are
not the full NVIDIA application.

## Manual acceptance

Build with `npm run build` (TypeScript checks included). Verify against a populated read-only
server: concept selection and filtering; long description expand/collapse; semantic property
search; source links and back links; catalog samples and join evidence; graph search,
node and edge selection, kind/edge visibility, double-click expansion/collapse, expansion of a
reached table, clear expansions and layer switching; changelog details. Check Chinese labels with a non-Chinese browser locale, a narrow viewport, empty data and failed requests. WebGL screenshots require a browser
with working hardware or software WebGL.
