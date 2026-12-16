import { Component, useState, type ReactNode } from "react";
import { t } from "./i18n";

export const Status = ({ value }: { value: string | null | undefined }) =>
  value ? (
    <span className={`badge badge-${value}`}>
      {(
        {
          draft: "草稿",
          certified: "已认证",
          deprecated: "已弃用",
          accepted: "已接受",
          proposed: "待审核",
          rejected: "已拒绝",
          valid: "有效",
          invalid: "无效",
        } as Record<string, string>
      )[value] ?? value}
    </span>
  ) : null;

export const Tag = ({ children }: { children: ReactNode }) => (
  <span className="tag">{children}</span>
);

export const Loading = () => <div className="muted pad">{t.loading}</div>;

export const ErrorBox = ({ error }: { error: string | null }) =>
  error ? (
    <div className="error">
      {t.error}: {error}
    </div>
  ) : null;

export const Section = ({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: ReactNode;
}) => (
  <section className="section">
    <h3>
      {title}
      {count !== undefined && <span className="count">{count}</span>}
    </h3>
    {children}
  </section>
);

export const Samples = ({
  values,
  pii,
}: {
  values: string[] | null;
  pii: boolean;
}) =>
  pii ? (
    <span className="pii">{t.piiWithheld}</span>
  ) : values?.length ? (
    <span className="samples">
      {values.slice(0, 3).map((v, i) => (
        <code key={i}>{v}</code>
      ))}
      {values.length > 3 && (
        <details>
          <summary className="muted small">+{values.length - 3}</summary>
          {values.slice(3).map((v, i) => (
            <code key={i}>{v}</code>
          ))}
        </details>
      )}
    </span>
  ) : (
    <span className="muted">—</span>
  );

/** Free-form JSON fields (evidence, validation, change detail) shown compactly. */
export const Json = ({ value }: { value: unknown }) => {
  if (value === null || value === undefined || value === "")
    return <span className="muted">—</span>;
  if (typeof value === "string") return <span className="pre-wrap">{value}</span>;
  return <pre className="json">{JSON.stringify(value, null, 2)}</pre>;
};

/** Shows a render error in place instead of leaving a blank page. */
export class ErrorBoundary extends Component<
  { children: ReactNode; resetKey?: string },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidUpdate(prev: { resetKey?: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error)
      this.setState({ error: null });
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

/** A verbatim preview, never an AI-generated or inferred summary. */
export const Description = ({
  text,
  compact = false,
}: {
  text: string;
  compact?: boolean;
}) => {
  const [open, setOpen] = useState(false);
  const limit = compact ? 160 : 320;
  const long = text.length > limit;
  const preview = long && !open ? text.slice(0, limit) + "…" : text;
  return (
    <div className={`description-block ${compact ? "compact" : ""}`}>
      <div className="prose">
        {preview.split(/\n\s*\n|(?=[①②③④⑤⑥⑦⑧⑨⑩])/u).map((part, i) => (
          <p key={i}>{part}</p>
        ))}
      </div>
      {long && (
        <button
          className="text-button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? t.collapse : t.fullText}{" "}
          <span aria-hidden="true">{open ? "−" : "↗"}</span>
        </button>
      )}
    </div>
  );
};

export const Empty = ({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) => (
  <div className="empty-state">
    <span className="empty-symbol" aria-hidden="true">
      ◇
    </span>
    <h3>{title}</h3>
    {children && <p>{children}</p>}
  </div>
);
