// Data layer. Uses Supabase when configured; otherwise a local demo store (for previews).
import config from './config.js';

const TABLES = ['vehicles', 'items', 'odometer', 'services'];
const demo = !config.SUPABASE_URL || new URLSearchParams(location.search).has('demo');

function supabaseDb() {
  const sb = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true },
  });
  const ok = ({ data, error }) => {
    if (error) throw error;
    return data;
  };
  return {
    demo: false,
    async user() {
      const { data } = await sb.auth.getSession();
      return data.session?.user || null;
    },
    onAuth(cb) {
      sb.auth.onAuthStateChange((_e, session) => cb(session?.user || null));
    },
    async signIn(email, password) {
      ok(await sb.auth.signInWithPassword({ email, password }));
    },
    async signInWithGoogle(token, nonce) {
      ok(await sb.auth.signInWithIdToken({ provider: 'google', token, nonce }));
    },
    async signUp(email, password) {
      const data = ok(await sb.auth.signUp({ email, password, options: { emailRedirectTo: config.APP_URL || location.href } }));
      return { needsConfirm: !data.session };
    },
    async signOut() {
      await sb.auth.signOut();
    },
    async loadAll() {
      const res = await Promise.all(TABLES.map((t) => sb.from(t).select('*')));
      return Object.fromEntries(TABLES.map((t, i) => [t, ok(res[i])]));
    },
    async insert(table, rows) {
      return ok(await sb.from(table).insert(rows).select());
    },
    async update(table, id, patch) {
      return ok(await sb.from(table).update(patch).eq('id', id).select().single());
    },
    async remove(table, id) {
      ok(await sb.from(table).delete().eq('id', id));
    },
    async upload(path, blob) {
      ok(await sb.storage.from('receipts').upload(path, blob, { upsert: true, contentType: blob.type }));
    },
    async photoUrl(path) {
      return ok(await sb.storage.from('receipts').createSignedUrl(path, 3600)).signedUrl;
    },
    async removePhotos(paths) {
      if (paths.length) await sb.storage.from('receipts').remove(paths);
    },
    async vapidKey() {
      return ok(await sb.rpc('vapid_public_key'));
    },
    async savePush(sub) {
      const json = sub.toJSON();
      ok(await sb.from('push_subs').upsert({ endpoint: json.endpoint, subscription: json }, { onConflict: 'endpoint' }));
    },
    async removePush(endpoint) {
      await sb.from('push_subs').delete().eq('endpoint', endpoint);
    },
  };
}

function demoDb() {
  const KEY = 'car-care-demo';
  const load = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || null;
    } catch {
      return null;
    }
  };
  let store = load() || { vehicles: [], items: [], odometer: [], services: [], photos: {} };
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(store));
    } catch {}
  };
  const id = () => crypto.randomUUID();
  return {
    demo: true,
    async user() {
      return { id: 'demo', email: 'demo' };
    },
    onAuth() {},
    async signIn() {},
    async signUp() {
      return {};
    },
    async signOut() {
      localStorage.removeItem(KEY);
      location.reload();
    },
    async loadAll() {
      return structuredClone({ vehicles: store.vehicles, items: store.items, odometer: store.odometer, services: store.services });
    },
    async insert(table, rows) {
      const out = [].concat(rows).map((r) => ({ id: id(), created_at: new Date().toISOString(), ...r }));
      store[table].push(...out);
      save();
      return structuredClone(out);
    },
    async update(table, rid, patch) {
      const r = store[table].find((x) => x.id === rid);
      Object.assign(r, patch);
      save();
      return structuredClone(r);
    },
    async remove(table, rid) {
      store[table] = store[table].filter((x) => x.id !== rid);
      if (table === 'vehicles') for (const t of ['items', 'odometer', 'services']) store[t] = store[t].filter((x) => x.vehicle_id !== rid);
      save();
    },
    async upload(path, blob) {
      store.photos[path] = await new Promise((res) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.readAsDataURL(blob);
      });
      save();
    },
    async photoUrl(path) {
      return store.photos[path];
    },
    async removePhotos(paths) {
      for (const p of paths) delete store.photos[p];
      save();
    },
    async vapidKey() {
      return null;
    },
    async savePush() {},
    async removePush() {},
  };
}

export const db = demo ? demoDb() : supabaseDb();
