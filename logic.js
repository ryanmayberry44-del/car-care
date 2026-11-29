// Shared due-date logic. Used by the app (browser) and the reminder job (Node).

export const DAY = 86400000;
export const DEFAULT_RATE = 1000; // mi/month until there is enough odometer history
export const SOON_DAYS = 30;

export const toDate = (s) => new Date(s + 'T12:00:00');
export const iso = (d) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
};
export const today = () => iso(new Date());

export function addMonths(dateStr, months) {
  const d = toDate(dateStr);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return iso(d);
}

export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY);

/** Latest odometer reading {date, miles} for a vehicle, or null. */
export function latestReading(readings) {
  let best = null;
  for (const r of readings) {
    if (!best || r.miles > best.miles || (r.miles === best.miles && r.date > best.date)) best = r;
  }
  return best;
}

/** Miles per month estimated from odometer readings (last 12 months). */
export function milesPerMonth(readings) {
  const rs = [...readings].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.miles - b.miles));
  if (rs.length < 2) return { rate: DEFAULT_RATE, estimated: false };
  const last = rs[rs.length - 1];
  const cutoff = iso(new Date(toDate(last.date) - 365 * DAY));
  const first = rs.find((r) => r.date >= cutoff) || rs[0];
  const days = daysBetween(first.date, last.date);
  const miles = last.miles - first.miles;
  if (days < 14 || miles <= 0) return { rate: DEFAULT_RATE, estimated: false };
  return { rate: Math.round((miles / days) * 30.44), estimated: true };
}

/** Most recent service that covered this item. */
export function lastServiceFor(item, services) {
  let best = null;
  for (const s of services) {
    if (!(s.item_ids || []).includes(item.id)) continue;
    if (!best || s.date > best.date || (s.date === best.date && (s.miles || 0) > (best.miles || 0))) best = s;
  }
  return best;
}

/**
 * Status of one service item.
 * Returns { state: 'ok'|'soon'|'overdue'|'off', dueMiles, dueDate, milesLeft, predictedDate, daysLeft, last }
 */
export function itemStatus(item, { services, current, rate, now = today() }) {
  const last = lastServiceFor(item, services);
  const baseMiles = last ? last.miles ?? item.base_miles : item.base_miles;
  const baseDate = last ? last.date : item.base_date;
  const im = last ? item.interval_miles : item.first_miles || item.interval_miles;
  const mo = last ? item.interval_months : item.first_months || item.interval_months;

  const dueMiles = im && baseMiles != null ? baseMiles + im : null;
  const dueDate = mo && baseDate ? addMonths(baseDate, mo) : null;
  if (dueMiles == null && !dueDate) return { state: 'off', last };

  const milesLeft = dueMiles != null && current ? dueMiles - current.miles : null;

  // Predict when the mileage will be reached, from the last reading forward.
  let byMiles = null;
  if (milesLeft != null) {
    const days = rate > 0 ? Math.round((milesLeft / rate) * 30.44) : 99999;
    byMiles = iso(new Date(toDate(current.date).getTime() + days * DAY));
  }
  const candidates = [byMiles, dueDate].filter(Boolean).sort();
  const predictedDate = candidates[0];
  const daysLeft = daysBetween(now, predictedDate);

  const soonMiles = im ? Math.max(300, Math.min(1000, Math.round(im * 0.1))) : 0;
  let state = 'ok';
  if ((milesLeft != null && milesLeft <= 0) || (dueDate && dueDate <= now)) state = 'overdue';
  else if ((milesLeft != null && milesLeft <= soonMiles) || daysLeft <= SOON_DAYS) state = 'soon';

  return { state, dueMiles, dueDate, milesLeft, predictedDate, daysLeft, last };
}

const ORDER = { overdue: 0, soon: 1, ok: 2, off: 3 };

/** All item statuses for a vehicle, most urgent first. */
export function vehicleStatus(vehicle, data, now = today()) {
  const readings = data.odometer.filter((r) => r.vehicle_id === vehicle.id);
  const services = data.services.filter((s) => s.vehicle_id === vehicle.id);
  const current = latestReading(readings);
  const { rate, estimated } = milesPerMonth(readings);
  const items = data.items
    .filter((i) => i.vehicle_id === vehicle.id)
    .map((item) => ({ item, ...itemStatus(item, { services, current, rate, now }) }))
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.predictedDate || '9').localeCompare(b.predictedDate || '9'));
  return { current, rate, estimated, items };
}
