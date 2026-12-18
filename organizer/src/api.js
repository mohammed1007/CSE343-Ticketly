import { useRef, useCallback, useEffect, useState } from 'react';

// The logged-in user and their JWT, kept in localStorage.
export const session = {
  get: () => JSON.parse(localStorage.getItem('session') ?? 'null'),
  set: (s) => localStorage.setItem('session', JSON.stringify(s)),
  clear: () => localStorage.removeItem('session'),
};

// fetch wrapper: adds the token, sends/parses JSON, throws the server's error message.
export async function api(path, { method = 'GET', body } = {}) {
  const isForm = body instanceof FormData;
  const token = session.get()?.token;
  const res = await fetch('/api' + path, {
    method,
    headers: {
      ...(body && !isForm && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: isForm ? body : body && JSON.stringify(body),
  });
  if (res.status === 401 && token) { session.clear(); location.reload(); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
  return data;
}

// Loads `path` and re-loads whenever it changes. Returns [data, reload].
export function useApi(path) {
  const [state, setState] = useState({});
  const request = useRef(0);
  const reload = useCallback(async () => {
    const id = ++request.current;
    try {
      const data = await api(path);
      if (id === request.current) setState({ path, data });
    } catch (error) {
      if (id === request.current) setState({ path, error: error.message });
    }
  }, [path]);
  useEffect(() => {
    reload();
    return () => { request.current++; };
  }, [reload]);
  return state.path === path ? [state.data, reload, state.error] : [undefined, reload];
}

export const CATEGORIES = ['Music', 'Tech', 'Sports', 'Arts', 'Food', 'Business', 'Other'];
export const formatDate = (d) => new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const money = (n) => `$${Number(n).toFixed(2)}`;
