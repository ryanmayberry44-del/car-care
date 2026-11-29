// Default service items for a newly added vehicle. Everything is editable afterwards.
export function defaultItems({ engine = '', drive = '', turbo = false, miles = 0 }) {
  const isNew = miles < 1000;
  const ecoboost = turbo || /eco\s*boost|turbo/i.test(engine);
  const driven = /4WD|AWD|4x4|4-Wheel|All-Wheel|RWD|Rear/i.test(drive);
  const list = [
    { name: 'Oil & filter', interval_miles: 5000, interval_months: 6 },
    { name: 'Tire rotation', interval_miles: 5000, interval_months: 6 },
    { name: 'Engine air filter', interval_miles: 15000 },
    { name: 'Cabin air filter', interval_miles: 15000 },
    { name: 'Brake fluid', interval_months: 24 },
    { name: 'Transmission fluid', interval_miles: 50000 },
    driven && { name: 'Differential & transfer case fluid', interval_miles: 50000 },
    { name: 'Spark plugs', interval_miles: ecoboost ? 60000 : 100000 },
    { name: 'Coolant', interval_miles: 50000, first_miles: isNew ? 100000 : null },
    { name: 'Inspect brakes', interval_miles: 10000, interval_months: 12 },
    { name: 'Replace tires', interval_miles: 50000, interval_months: 72 },
  ].filter(Boolean);
  return list.map((x, i) => ({ interval_miles: null, interval_months: null, first_miles: null, first_months: null, ...x, sort: i }));
}

/** Decode a VIN with NHTSA vPIC (free, no key). */
export async function decodeVin(vin) {
  const r = await fetch(`https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${encodeURIComponent(vin)}?format=json`);
  if (!r.ok) throw new Error('VIN lookup failed');
  const v = (await r.json()).Results?.[0] || {};
  const liters = v.DisplacementL ? `${(+v.DisplacementL).toFixed(1)}L` : '';
  const cyl = v.EngineCylinders ? (v.EngineConfiguration?.startsWith('V') ? `V${v.EngineCylinders}` : `${v.EngineCylinders}-cyl`) : '';
  const turbo = /yes/i.test(v.Turbo || '') || /eco\s*boost/i.test(`${v.EngineModel} ${v.OtherEngineInfo}`);
  const engine = [liters, cyl, turbo ? 'EcoBoost/turbo' : '', v.ElectrificationLevel || ''].filter(Boolean).join(' ');
  const make = v.Make ? v.Make[0] + v.Make.slice(1).toLowerCase() : '';
  return {
    year: v.ModelYear ? +v.ModelYear : null,
    make,
    model: v.Model || '',
    trim: [v.Trim, v.Series2].filter(Boolean).join(' '),
    engine,
    drive: v.DriveType || '',
    turbo,
    valid: !!v.Make,
  };
}
