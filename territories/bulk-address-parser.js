// Shared by CSV/TXT and spreadsheet imports. Header matching is exact after
// normalization: TerritoryNumber and TerritoryAddressID are never house numbers.
const clean = value => String(value ?? '').trim();
const header = value => clean(value).toLowerCase().replace(/[^a-z0-9]+/g, '');
const columns = {
  full: ['fulladdress', 'formattedaddress', 'address', 'streetaddress', 'address1', 'addressline1', 'line1'],
  number: ['number', 'housenumber', 'streetnumber', 'addressnumber', 'buildingnumber'],
  street: ['street', 'streetname', 'road', 'roadname'],
  unit: ['apartmentnumber', 'apartment', 'aptnumber', 'apt', 'unitnumber', 'unit', 'suitenumber', 'suite'],
  city: ['city', 'town', 'suburb', 'municipality', 'locality'],
  state: ['state', 'province', 'region'],
  zip: ['zip', 'zipcode', 'postalcode', 'postcode'],
  lat: ['latitude', 'lat', 'y'],
  lng: ['longitude', 'lng', 'lon', 'x']
};
const knownHeaders = new Set([...Object.values(columns).flat(), 'id', 'uniqueid']);
const first = (object, keys) => keys.map(key => clean(object[key])).find(Boolean) || '';
function number(value) {
  const text = clean(value).replace(/,/g, '');
  if (!text) return null;
  const valueNumber = Number(text);
  return Number.isFinite(valueNumber) ? valueNumber : null;
}

export function parseCsv(text, delimiter = ',') {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    if (quoted) {
      if (character === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (character === '"') quoted = false;
      else cell += character;
    } else if (character === '"') quoted = true;
    else if (character === delimiter) { row.push(cell); cell = ''; }
    else if (character === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (character !== '\r') cell += character;
  }
  row.push(cell); if (row.some(clean)) rows.push(row);
  return rows.filter(values => values.some(clean));
}

function fullAddress(street, city, state, zip) {
  const base = clean(street), upper = base.toUpperCase(), parts = [base];
  if (!base) return '';
  if (city && !upper.includes(clean(city).toUpperCase())) parts.push(city);
  const stateText = clean(state);
  if (stateText && !new RegExp(`\\b${stateText.replace(/[^A-Za-z]/g, '')}\\b`, 'i').test(base)) parts.push(stateText);
  if (zip && !upper.includes(clean(zip).toUpperCase())) parts.push(zip);
  return parts.map(clean).filter(Boolean).join(', ');
}

function addressParts(line, suppliedUnit = '') {
  if (!clean(line)) return { street: '', unit: clean(suppliedUnit), addressStreet: '' };
  const embedded = clean(line).match(/(?:\s*,\s*|\s+)(?:APARTMENT|APT\.?|UNIT|SUITE|STE\.?|#)\s*([A-Z0-9][A-Z0-9-]*)(?=\s*(?:,|$))/i);
  const unit = clean(suppliedUnit || embedded?.[1]).replace(/^(?:APARTMENT|APT\.?|UNIT|SUITE|STE\.?|#)\s*/i, '').trim();
  const street = embedded ? clean(line.slice(0, embedded.index) + line.slice(embedded.index + embedded[0].length)) : clean(line);
  if (!unit) return { street, unit: '', addressStreet: street };
  const comma = street.indexOf(',');
  const addressStreet = comma < 0 ? `${street} Unit ${unit}` : `${street.slice(0, comma)} Unit ${unit}${street.slice(comma)}`;
  return { street, unit, addressStreet };
}

function makeRow(line, values, row, defaults) {
  const city = first(values, columns.city) || clean(defaults.city);
  const state = first(values, columns.state) || clean(defaults.state);
  const zip = first(values, columns.zip) || clean(defaults.zip);
  const { street, unit, addressStreet } = addressParts(line, first(values, columns.unit));
  return {
    row, address: fullAddress(addressStreet, city, state, zip),
    baseAddress: fullAddress(street, city, state, zip), street,
    houseNumber: first(values, columns.number), unit, city, state, zip,
    lat: number(first(values, columns.lat)), lng: number(first(values, columns.lng))
  };
}

export function rowsFromGrid(grid, defaults = {}) {
  const rows = grid.filter(row => Array.isArray(row) && row.some(clean));
  if (!rows.length) return [];
  const headers = rows[0].map(header), hasHeader = headers.some(value => knownHeaders.has(value));
  if (hasHeader) return rows.slice(1).map((values, index) => {
    const object = Object.fromEntries(headers.map((name, column) => [name || `c${column}`, values[column] ?? '']));
    const complete = first(object, columns.full), houseNumber = first(object, columns.number);
    let line = complete || first(object, columns.street);
    // Full-address exports already contain a house number. Split-field exports
    // (Number + Street) must join both before address deduplication/geocoding.
    if (line && houseNumber && !(complete && /^\d+[A-Za-z-]?\s+/.test(complete))) {
      const prefix = houseNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (!new RegExp(`^${prefix}(?:\\s|,|$)`, 'i').test(line)) line = `${houseNumber} ${line}`;
    }
    return makeRow(line, object, index + 2, defaults);
  });
  if (rows.filter(row => row.length >= 5).length >= Math.max(1, rows.length * .7)) {
    return rows.map((row, index) => makeRow(row[1], { city: row[2], state: row[3], zip: row[4], lat: row[5], lng: row[6] }, index + 1, defaults));
  }
  return rows.map((row, index) => makeRow(row.map(clean).filter(Boolean).join(', '), {}, index + 1, defaults));
}

export function rowsFromText(text, defaults = {}) {
  const content = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!content) return [];
  const lines = content.split(/\r?\n/).filter(clean);
  const tabs = (content.match(/\t/g) || []).length, commas = (content.match(/,/g) || []).length;
  const delimiter = tabs > commas ? '\t' : ',';
  const firstCells = parseCsv(lines[0] || '', delimiter)[0] || [];
  const table = firstCells.map(header).some(value => knownHeaders.has(value)) || tabs > 0 || (lines.length > 1 && commas >= lines.length * 2);
  return table ? rowsFromGrid(parseCsv(content, delimiter), defaults) : lines.map((line, index) => makeRow(line, {}, index + 1, defaults));
}
