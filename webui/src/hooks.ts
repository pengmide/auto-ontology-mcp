import { useEffect, useState } from 'react';

export type Loadable<T> = { data: T | null; error: string | null; loading: boolean };

/** Runs `load` whenever `deps` change; drops answers that arrive after a newer request. */
export function useLoad<T>(load: () => Promise<T> | null, deps: unknown[]): Loadable<T> {
	const [state, setState] = useState<Loadable<T>>({ data: null, error: null, loading: false });
	useEffect(() => {
		const p = load();
		if (p === null) {
			setState({ data: null, error: null, loading: false });
			return;
		}
		let live = true;
		setState((s) => ({ ...s, loading: true, error: null }));
		p.then(
			(data) => live && setState({ data, error: null, loading: false }),
			(err: Error) => live && setState({ data: null, error: err.message, loading: false }),
		);
		return () => {
			live = false;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, deps);
	return state;
}

export function useHashRoute(): string[] {
	const read = () => window.location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent).filter(Boolean);
	const [parts, setParts] = useState(read);
	useEffect(() => {
		const on = () => setParts(read());
		window.addEventListener('hashchange', on);
		return () => window.removeEventListener('hashchange', on);
	}, []);
	return parts;
}

export const go = (...parts: string[]) => {
	window.location.hash = '#/' + parts.map(encodeURIComponent).join('/');
};
