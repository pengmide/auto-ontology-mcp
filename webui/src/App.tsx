import { get, type Meta } from "./api";
import { useHashRoute, useLoad } from "./hooks";
import { t } from "./i18n";
import { Catalog } from "./pages/Catalog";
import { Changes } from "./pages/Changes";
import { Explore } from "./pages/Explore";
import { Terms } from "./pages/Terms";
import { ErrorBoundary } from "./ui";

const TABS = [
  ["terms", t.terms, "◈", t.termsIntro],
  ["catalog", t.catalog, "▤", t.catalogIntro],
  ["explore", t.explore, "⌘", t.exploreIntro],
  ["changes", t.changes, "◷", t.changesIntro],
] as const;

export const App = () => {
  const [page = "terms", ...rest] = useHashRoute();
  const meta = useLoad(
    () => get<{ data: Meta }>("x/meta").then((r) => r.data),
    [page],
  );
  return (
    <div className="app">
      <aside className="workspace-nav">
        <a className="brand" href="#/terms">
          <span className="brand-mark">◈</span>
          <span>
            {t.title}
            <small>ONTOLOGY WORKSPACE</small>
          </span>
        </a>
        <div className="nav-caption">WORKSPACE</div>
        <nav>
          {TABS.map(([key, label, icon]) => (
            <a
              key={key}
              href={`#/${key}`}
              className={page === key ? "active" : ""}
              aria-current={page === key ? "page" : undefined}
            >
              <span className="nav-icon" aria-hidden="true">
                {icon}
              </span>
              {label}
              <span className="nav-arrow">›</span>
            </a>
          ))}
        </nav>
        <div className="workspace-bottom">
          <span className="live-dot" />
          {t.readOnly}
          <p>{t.subtitle}</p>
          {meta.data && (
            <small>
              v{meta.data.version} · rev {meta.data.revision}
            </small>
          )}
        </div>
      </aside>
      <header className="top">
        <div>
          <div className="eyebrow">KNOWLEDGE EXPLORER</div>
          <h1>{TABS.find(([key]) => key === page)?.[1] ?? t.terms}</h1>
          <p>{TABS.find(([key]) => key === page)?.[3]}</p>
        </div>
        {meta.data && (
          <div className="workspace-stats">
            {[
              [t.terms, meta.data.counts.terms],
              [t.tablesCol, meta.data.counts.tables],
              [t.joins, meta.data.counts.relationships],
            ].map(([label, n]) => (
              <div key={label}>
                <strong>{n}</strong>
                <span>{label}</span>
              </div>
            ))}
          </div>
        )}
      </header>
      <main className="main">
        <ErrorBoundary resetKey={[page, ...rest].join("/")}>
          {page === "terms" && <Terms termId={rest[0]} />}
          {page === "catalog" && (
            <Catalog dbId={rest[0]} schemaId={rest[1]} tableId={rest[2]} />
          )}
          {page === "explore" && (
            <Explore
              key={rest[0] ?? "semantic"}
              layer={rest[0] === "data" ? "data" : "semantic"}
            />
          )}
          {page === "changes" && <Changes />}
        </ErrorBoundary>
      </main>
    </div>
  );
};
