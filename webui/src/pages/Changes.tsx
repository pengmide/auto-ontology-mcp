import { useEffect, useState } from "react";
import { get, type Change } from "../api";
import { t } from "../i18n";
import { ErrorBox, Json } from "../ui";

const PAGE = 100;

export const Changes = () => {
  const [rows, setRows] = useState<Change[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const load = (skip: number) =>
    get<{ data: Change[]; total: number }>("x/changes", {
      limit: PAGE,
      skip,
    }).then(
      (r) => {
        setRows((old) => (skip ? [...old, ...r.data] : r.data));
        setTotal(r.total);
      },
      (e: Error) => setError(e.message),
    );
  useEffect(() => {
    void load(0);
  }, []);
  return (
    <div className="detail page">
      <ErrorBox error={error} />
      <table className="grid">
        <thead>
          <tr>
            <th>{t.when}</th>
            <th>{t.entity}</th>
            <th>{t.action}</th>
            <th>{t.subject}</th>
            <th>{t.detail}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.seq}>
              <td className="nowrap muted">
                {c.at.replace("T", " ").slice(0, 19)}
              </td>
              <td>{c.entity_type}</td>
              <td>{c.action}</td>
              <td>{c.subject}</td>
              <td>
                <details>
                  <summary className="muted small">{t.detail}</summary>
                  <Json value={c.detail} />
                </details>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length < total && (
        <button className="btn" onClick={() => void load(rows.length)}>
          {t.more} ({rows.length}/{total})
        </button>
      )}
    </div>
  );
};
