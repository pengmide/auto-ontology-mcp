import { get, type Meta } from './api';
import { go, useHashRoute, useLoad } from './hooks';
import { t } from './i18n';
import { Catalog } from './pages/Catalog';
import { Changes } from './pages/Changes';
import { Explore } from './pages/Explore';
import { Terms } from './pages/Terms';
import { ErrorBoundary } from './ui';

const TABS = [
	['terms', t.terms],
	['catalog', t.catalog],
	['explore', t.explore],
	['changes', t.changes],
] as const;

export const App = () => {
	const [page = 'terms', ...rest] = useHashRoute();
	const meta = useLoad(() => get<{ data: Meta }>('x/meta').then((r) => r.data), [page]);
	return (
		<div className="app">
			<header className="top">
				<span className="brand">{t.title}</span>
				<nav>
					{TABS.map(([key, label]) => (
						<a key={key} href={`#/${key}`} className={page === key ? 'active' : ''} onClick={(e) => (e.preventDefault(), go(key))}>
							{label}
						</a>
					))}
				</nav>
				{meta.data && (
					<span className="meta muted">
						{t.terms} {meta.data.counts.terms} · {t.tablesCol} {meta.data.counts.tables} · {t.joins} {meta.data.counts.relationships} · v
						{meta.data.version} · rev {meta.data.revision}
					</span>
				)}
			</header>
			<main className="main">
				<ErrorBoundary resetKey={[page, ...rest].join('/')}>
				{page === 'terms' && <Terms termId={rest[0]} />}
				{page === 'catalog' && <Catalog dbId={rest[0]} schemaId={rest[1]} tableId={rest[2]} />}
				{page === 'explore' && <Explore layer={rest[0] === 'data' ? 'data' : 'semantic'} />}
				{page === 'changes' && <Changes />}
				</ErrorBoundary>
			</main>
		</div>
	);
};
