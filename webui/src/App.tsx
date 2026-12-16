import { useEffect, useRef, useState } from "react";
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
  const [collapsed, setCollapsed] = useState(() => {
    try {
      const saved = localStorage.getItem("ontology.sidebar");
      return saved === null ? innerWidth < 1200 : saved === "collapsed";
    } catch {
      return innerWidth < 1200;
    }
  });
  const [drawer, setDrawer] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const aside = useRef<HTMLElement>(null);
  useEffect(() => {
    setDrawer(false);
  }, [page]);
  useEffect(() => {
    const query = matchMedia("(min-width: 768px)");
    const close = () => {
      if (query.matches) setDrawer(false);
    };
    query.addEventListener("change", close);
    return () => query.removeEventListener("change", close);
  }, []);
  useEffect(() => {
    if (!drawer) return;
    const previous = document.activeElement as HTMLElement;
    aside.current?.querySelector<HTMLElement>("a,button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawer(false);
      if (e.key === "Tab") {
        const nodes = [
          ...(aside.current?.querySelectorAll<HTMLElement>(
            "a,button,summary",
          ) ?? []),
        ].filter((node) => node.getClientRects().length > 0);
        if (!nodes?.length) return;
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [drawer]);
  const toggle = () => {
    setCollapsed((v) => {
      try {
        localStorage.setItem("ontology.sidebar", v ? "expanded" : "collapsed");
      } catch {
        /* storage is optional */
      }
      return !v;
    });
  };
  return (
    <div
      className={`app ${collapsed ? "nav-collapsed" : ""} ${drawer ? "drawer-open" : ""}`}
    >
      <div className="mobile-bar" inert={drawer}>
        <button
          ref={menu}
          className="btn"
          aria-label="打开导航"
          aria-expanded={drawer}
          onClick={() => setDrawer(true)}
        >
          ☰
        </button>
        <b>本体工作台</b>
      </div>
      {drawer && (
        <button
          className="nav-backdrop"
          aria-label="关闭导航"
          onClick={() => setDrawer(false)}
        />
      )}
      <aside ref={aside} className="workspace-nav" aria-label="工作空间导航">
        <a className="brand" href="#/terms">
          <span className="brand-mark">◈</span>
          <span className="nav-label">
            本体工作台<small>连接业务与数据</small>
          </span>
        </a>
        <button
          className="nav-toggle"
          onClick={toggle}
          aria-label={collapsed ? "展开侧栏" : "收起侧栏"}
          aria-expanded={!collapsed}
        >
          {collapsed ? "›" : "‹ 收起"}
        </button>
        <button className="drawer-close btn" onClick={() => setDrawer(false)}>
          关闭导航 ×
        </button>
        <nav>
          {TABS.map(([key, label, icon]) => (
            <a
              key={key}
              title={label}
              aria-label={label}
              onClick={() => setDrawer(false)}
              href={`#/${key}`}
              className={page === key ? "active" : ""}
              aria-current={page === key ? "page" : undefined}
            >
              <span className="nav-icon" aria-hidden="true">
                {icon}
              </span>
              <span className="nav-label">{label}</span>
              <span className="nav-arrow">›</span>
            </a>
          ))}
        </nav>
        <div className="workspace-bottom">
          <details>
            <summary title="只读工作空间与版本">
              ◇ <span className="nav-label">只读工作空间</span>
            </summary>
            <div className="workspace-info">
              只读浏览本体资产<p>版本：{meta.data?.version ?? "未提供"}</p>
            </div>
          </details>
          <small className="nav-label">
            版本 {meta.data?.version ?? "未提供"}
          </small>
        </div>
      </aside>
      <header className="top" inert={drawer}>
        <div>
          <div className="eyebrow">业务知识空间</div>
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
      <main className="main" inert={drawer}>
        <ErrorBoundary resetKey={[page, ...rest].join("/")}>
          {page === "terms" && <Terms termId={rest[0]} tab={rest[1]} />}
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
