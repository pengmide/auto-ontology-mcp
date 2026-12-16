import { Component, type ReactNode } from 'react';
import { t } from './i18n';

export const Status = ({ value }: { value: string | null | undefined }) =>
	value ? <span className={`badge badge-${value}`}>{value}</span> : null;

export const Tag = ({ children }: { children: ReactNode }) => <span className="tag">{children}</span>;

export const Loading = () => <div className="muted pad">{t.loading}</div>;

export const ErrorBox = ({ error }: { error: string | null }) =>
	error ? (
		<div className="error">
			{t.error}: {error}
		</div>
	) : null;

export const Section = ({ title, count, children }: { title: string; count?: number; children: ReactNode }) => (
	<section className="section">
		<h3>
			{title}
			{count !== undefined && <span className="count">{count}</span>}
		</h3>
		{children}
	</section>
);

export const Samples = ({ values, pii }: { values: string[] | null; pii: boolean }) =>
	pii ? (
		<span className="pii">{t.piiWithheld}</span>
	) : values && values.length ? (
		<span className="samples">
			{values.map((v, i) => (
				<code key={i}>{v}</code>
			))}
		</span>
	) : (
		<span className="muted">—</span>
	);

/** Free-form JSON fields (evidence, validation, change detail) shown compactly. */
export const Json = ({ value }: { value: unknown }) => {
	if (value === null || value === undefined || value === '') return <span className="muted">—</span>;
	if (typeof value === 'string') return <span className="pre-wrap">{value}</span>;
	return <pre className="json">{JSON.stringify(value, null, 2)}</pre>;
};

/** Shows a render error in place instead of leaving a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
	state: { error: Error | null } = { error: null };
	static getDerivedStateFromError(error: Error) {
		return { error };
	}
	componentDidUpdate(prev: { resetKey?: string }) {
		if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
	}
	render() {
		if (!this.state.error) return this.props.children;
		return (
			<div className="error">
				{t.error}: {this.state.error.message}
				<pre className="json">{this.state.error.stack}</pre>
			</div>
		);
	}
}
