// Daily reminder job (GitHub Actions). Reads everyone's data with the service key,
// works out what is due, and sends Web Push notifications.
import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';
import { vehicleStatus, today, daysBetween } from '../logic.js';
import config from '../config.js';

const url = process.env.SUPABASE_URL || config.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_KEY;
if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_KEY are required');

const db = createClient(url, key, { auth: { persistSession: false } });
const NUDGE_DAYS = 21; // ask for a mileage update after this long
const RESEND_DAYS = 7; // repeat overdue / nudge reminders weekly
const now = today();
const APP_URL = config.APP_URL || 'https://example.com/';

async function all(table) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select('*').range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

const { data: secrets, error: se } = await db.from('app_secrets').select('*');
if (se) throw se;
const s = Object.fromEntries(secrets.map((r) => [r.key, r.value]));
if (!s.vapid_private_key || !s.vapid_public_key) {
  // First run: create the push keys and keep them in the database.
  const keys = webpush.generateVAPIDKeys();
  const { error } = await db.from('app_secrets').upsert([
    { key: 'vapid_public_key', value: keys.publicKey },
    { key: 'vapid_private_key', value: keys.privateKey },
  ]);
  if (error) throw error;
  Object.assign(s, { vapid_public_key: keys.publicKey, vapid_private_key: keys.privateKey });
  console.log('Created push keys.');
}
webpush.setVapidDetails(s.vapid_subject || APP_URL, s.vapid_public_key, s.vapid_private_key);

const [subs, vehicles, items, odometer, services, log] = await Promise.all(
  ['push_subs', 'vehicles', 'items', 'odometer', 'services', 'notify_log'].map(all),
);
const sent = new Map(log.map((l) => [`${l.user_id}|${l.key}`, l.sent_at.slice(0, 10)]));
const due = (uid, k, repeatDays) => {
  const at = sent.get(`${uid}|${k}`);
  return !at || (repeatDays && daysBetween(at, now) >= repeatDays);
};

if (process.env.TEST_PUSH === 'true') {
  for (const sub of subs) {
    await webpush
      .sendNotification(sub.subscription, JSON.stringify({ title: 'Car Care', body: 'Test reminder: notifications are working.', url: APP_URL }))
      .then(() => console.log('Test sent'))
      .catch((e) => console.error('Test failed', e.statusCode, e.body));
  }
}

const users = [...new Set(subs.map((x) => x.user_id))];
let total = 0;
for (const uid of users) {
  const data = {
    items: items.filter((i) => i.user_id === uid),
    odometer: odometer.filter((o) => o.user_id === uid),
    services: services.filter((x) => x.user_id === uid),
  };
  const messages = [];
  const keys = [];
  for (const v of vehicles.filter((x) => x.user_id === uid && !x.archived)) {
    const st = vehicleStatus(v, data, now);
    const lines = [];
    for (const r of st.items) {
      if (r.state !== 'soon' && r.state !== 'overdue') continue;
      // One key per item per service cycle and state, so each stage is announced once
      // (overdue repeats weekly).
      const k = `${r.item.id}:${r.last ? r.last.id : 'base'}:${r.dueMiles}:${r.dueDate}:${r.state}`;
      if (!due(uid, k, r.state === 'overdue' ? RESEND_DAYS : 0)) continue;
      keys.push(k);
      if (r.state === 'overdue') lines.push(`${r.item.name}: overdue`);
      else if (r.milesLeft != null && r.milesLeft <= 1000) lines.push(`${r.item.name}: ${r.milesLeft.toLocaleString('en-US')} mi left`);
      else lines.push(`${r.item.name}: due ~${r.predictedDate}`);
    }
    if (lines.length) messages.push({ title: `${v.name}: service due`, body: lines.join('\n'), tag: `due-${v.id}`, url: `${APP_URL}#v=${v.id}` });

    const age = st.current ? daysBetween(st.current.date, now) : 999;
    const nk = `nudge:${v.id}`;
    if (age >= NUDGE_DAYS && due(uid, nk, RESEND_DAYS)) {
      keys.push(nk);
      messages.push({ title: `Update ${v.name} mileage`, body: `Last reading ${age} days ago. Tap to update.`, tag: `odo-${v.id}`, url: `${APP_URL}#odo=${v.id}` });
    }
  }
  if (!messages.length) continue;

  let delivered = false;
  for (const sub of subs.filter((x) => x.user_id === uid)) {
    for (const m of messages) {
      try {
        await webpush.sendNotification(sub.subscription, JSON.stringify(m), { TTL: 86400 });
        delivered = true;
        total++;
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) {
          await db.from('push_subs').delete().eq('id', sub.id);
          break;
        }
        console.error('push failed', e.statusCode, e.body);
      }
    }
  }
  if (delivered) {
    const rows = keys.map((k) => ({ user_id: uid, key: k, sent_at: new Date().toISOString() }));
    const { error } = await db.from('notify_log').upsert(rows);
    if (error) throw error;
  }
}
console.log(`Checked ${users.length} user(s), sent ${total} notification(s).`);
