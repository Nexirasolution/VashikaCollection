// Run from the project root:  node add-weight-shipping.cjs
const fs = require('fs');
const path = require('path');

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.next', '.git'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(js|jsx)$/.test(e.name)) files.push(p);
  }
})('.');

const out = new Map();
const errors = [];
function find(marker) {
  const hits = files.filter((f) => fs.readFileSync(f, 'utf8').includes(marker));
  if (hits.length !== 1) errors.push(`Expected 1 file containing "${marker}", found ${hits.length}`);
  return hits[0];
}
function edit(marker, edits) {
  const file = find(marker);
  if (!file) return;
  let src = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  for (const [from, to] of edits) {
    const found = typeof from === 'string' ? src.includes(from) : from.test(src);
    if (!found) errors.push(`${file}: could not find ${from}`);
    src = src.replace(from, (m) => (typeof to === 'function' ? to(m) : to));
  }
  out.set(file, src);
}
const after = (a, extra) => [a, a + extra];
const before = (a, extra) => [a, (m) => extra + m];

// ---------- New and rewritten files ----------
const shippingFile = find('export function calculateShipping');
const lib = shippingFile ? path.dirname(shippingFile) : 'lib';

out.set(path.join(lib, 'states.js'), `export const INDIAN_STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar',
  'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa',
  'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka',
  'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
  'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'
];
`);

if (shippingFile) out.set(shippingFile, `// Single source of truth for shipping.
// Billable kg = total weight rounded up. Rate = the state's price per kg,
// else the default price per kg, else the flat default charge.
export function calculateShipping(settings, { subtotal, totalWeightGrams, state }) {
  const stateRate = settings?.stateRates?.find((r) => r.state === state);
  const rate = Number(stateRate?.pricePerKg) || Number(settings?.pricePerKg) || 0;
  const freeShippingAbove = Number(settings?.freeShippingAbove) || 0;
  const grams = Number(totalWeightGrams) || 0;
  const billableKg = Math.ceil(grams / 1000);
  const baseCost = rate > 0 && grams > 0
    ? billableKg * rate
    : Number(settings?.defaultShippingCharge) || 0;
  const isFree = freeShippingAbove > 0 && Number(subtotal) >= freeShippingAbove;

  return { shippingCost: isFree ? 0 : baseCost, freeShippingAbove, totalWeightGrams: grams, billableKg };
}
`);

out.set(path.join(lib, 'weight.js'), `import mongoose from 'mongoose';
import Product from '@/models/Product';
import Combo from '@/models/Combo';

// Total cart weight in grams. Products with no weight use the fallback.
export async function getCartWeight(items, fallback) {
  const valid = (id) => mongoose.Types.ObjectId.isValid(id);
  const lines = [];
  for (const i of items || []) {
    const qty = Math.max(0, Number(i.qty) || 0);
    if (i.isCombo && valid(i.comboId)) {
      const combo = await Combo.findById(i.comboId).lean();
      for (const sub of combo?.products || []) lines.push({ id: String(sub.product), qty });
    } else if (valid(i.productId)) {
      lines.push({ id: String(i.productId), qty });
    }
  }
  const products = await Product.find({ _id: { $in: lines.map((l) => l.id) } }).select('weight').lean();
  const weights = new Map(products.map((p) => [String(p._id), p.weight]));
  return lines.reduce((sum, l) => sum + l.qty * (weights.get(l.id) || Number(fallback) || 0), 0);
}
`);

const settingsPage = find('export default function AdminSettingsPage');
if (settingsPage) out.set(settingsPage, String.raw`'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { INDIAN_STATES } from '@/lib/states';

const FIELDS = [
  ['storeName', 'Store Name'],
  ['whatsapp', 'WhatsApp Number (with country code)'],
  ['instagram', 'Instagram Handle'],
  ['address', 'Address'],
  ['weightPerPiece', 'Fallback weight per piece (grams), for products with no weight', 'number'],
  ['pricePerKg', 'Default price per kg (₹), for states left blank below', 'number'],
  ['defaultShippingCharge', 'Flat charge (₹), used if no rate or weight is set', 'number'],
  ['freeShippingAbove', 'Free shipping above (₹), 0 to turn off', 'number'],
  ['seoTitle', 'SEO Title'],
  ['seoDescription', 'SEO Description'],
];
const input = 'w-full border rounded-lg px-3 py-2 text-sm mt-1';

export default function AdminSettingsPage() {
  const [form, setForm] = useState(null);

  useEffect(() => {
    fetch('/api/admin/settings').then((r) => r.json()).then((d) => setForm(d.settings));
  }, []);

  function setRate(state, value) {
    setForm((f) => {
      const others = (f.stateRates || []).filter((r) => r.state !== state);
      return { ...f, stateRates: value === '' ? others : [...others, { state, pricePerKg: Number(value) }] };
    });
  }

  async function submit(e) {
    e.preventDefault();
    const res = await fetch('/api/admin/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
    if (res.ok) toast.success('Settings saved');
    else toast.error('Could not save settings');
  }

  if (!form) return <p className="text-brand-ink/50">Loading...</p>;

  return (
    <div className="max-w-xl">
      <h1 className="font-display text-2xl font-bold text-brand-magenta mb-5">Store Settings</h1>
      <form onSubmit={submit} className="card-soft p-5 space-y-3">
        {FIELDS.map(([key, label, type = 'text']) => (
          <label key={key} className="block text-sm font-medium">
            {label}
            <input type={type} min="0" className={input} value={form[key] ?? ''}
              onChange={(e) => setForm({ ...form, [key]: type === 'number' ? Number(e.target.value) : e.target.value })} />
          </label>
        ))}

        <h2 className="font-semibold pt-3">Price per kg by state (₹)</h2>
        <div className="grid sm:grid-cols-2 gap-3">
          {INDIAN_STATES.map((state) => (
            <label key={state} className="block text-sm">
              {state}
              <input type="number" min="0" className={input} placeholder={'Default ' + (form.pricePerKg || 0)}
                value={form.stateRates?.find((r) => r.state === state)?.pricePerKg ?? ''}
                onChange={(e) => setRate(state, e.target.value)} />
            </label>
          ))}
        </div>
        <button className="btn-primary text-sm">Save Settings</button>
      </form>
    </div>
  );
}
`);

// ---------- Models ----------
edit('const ProductSchema = new mongoose.Schema', [
  before('basePrice: {', 'weight: { type: Number, default: 0, min: 0 }, // grams per piece\n    '),
]);
const settingsModels = files.filter((f) => fs.readFileSync(f, 'utf8').includes('const SettingsSchema = new mongoose.Schema'));
for (const file of settingsModels) {
  const src = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  if (!/freeShippingAbove\s*:/.test(src)) {
    console.log('skipped (no freeShippingAbove):', file);
    continue;
  }
  out.set(file, src.replace(/freeShippingAbove\s*:/, (m) => 'stateRates: [{ _id: false, state: String, pricePerKg: Number }],\n    ' + m));
}
if (!settingsModels.some((f) => out.has(f))) errors.push('No SettingsSchema file has freeShippingAbove');

// ---------- Server ----------
const weightImport = "\nimport { getCartWeight } from '@/lib/weight';";

edit('export async function buildOrderItemsAndTotals', [
  after("import { calculateShipping } from '@/lib/shipping';", weightImport),
  ['buildOrderItemsAndTotals(items, couponCode)', 'buildOrderItemsAndTotals(items, couponCode, state)'],
  [/const totalQty = orderItems\.reduce\(.*\);/, 'const totalWeightGrams = await getCartWeight(items, settings?.weightPerPiece);'],
  [/subtotal: discountedSubtotal,\s+totalQty\s+\}/, 'subtotal: discountedSubtotal,\n    totalWeightGrams,\n    state\n  }'],
]);
edit('export async function createOrderIdempotent', [
  ['buildOrderItemsAndTotals(items, couponCode);', 'buildOrderItemsAndTotals(items, couponCode, shippingAddress?.state);'],
]);
edit('CREATE-ORDER DEBUG', [
  after("from '@/lib/orderCalc';", "\nimport { INDIAN_STATES } from '@/lib/states';"),
  before('const { subtotal, discount, shippingFee, total }',
    "if (!INDIAN_STATES.includes(shippingAddress?.state)) {\n      return NextResponse.json({ error: 'Please select your state' }, { status: 400 });\n    }\n\n    "),
  ['buildOrderItemsAndTotals(items, couponCode);', 'buildOrderItemsAndTotals(items, couponCode, shippingAddress.state);'],
]);
edit('Shipping calculate error', [
  after("import { calculateShipping } from '@/lib/shipping';", weightImport),
  ['const { subtotal, totalQty } = await req.json();', 'const { subtotal, items, state } = await req.json();'],
  ['calculateShipping(settings, { subtotal, totalQty })',
    'calculateShipping(settings, {\n      subtotal,\n      state,\n      totalWeightGrams: await getCartWeight(items, settings.weightPerPiece)\n    })'],
]);

// ---------- Bulk product API ----------
edit('POST /api/products/bulk error', [
  [/zipOptions = \[\],\n\s*\} = body;/, 'zipOptions = [],\n      weight,\n    } = body;'],
  before('// Sizes are OPTIONAL. Keep only rows',
    "if (!(Number(weight) > 0)) {\n      return NextResponse.json({ error: 'Weight per piece is required' }, { status: 400 });\n    }\n\n    "),
  after('zipOptions: zipOptionsClean,', '\n          weight: Number(weight),'),
]);

// ---------- Checkout ----------
edit('export default function CheckoutPage', [
  ['useState, useEffect, useCallback }', 'useState, useEffect, useCallback, useRef }'],
  after("import { formatINR } from '@/lib/utils';", "\nimport { INDIAN_STATES } from '@/lib/states';"),
  [/const totalQty = items\.reduce\(.*\);/, 'const state = form.state;\n  const requestId = useRef(0);'],
  ['setShippingLoading(true);\n    try {', 'setShippingLoading(true);\n    const id = ++requestId.current;\n    try {'],
  after('const data = await res.json();\n      if (res.ok) {\n', '        if (id !== requestId.current) return;\n'),
  ['JSON.stringify({ subtotal: discountedSubtotal, totalQty })', 'JSON.stringify({ subtotal: discountedSubtotal, state, items })'],
  ['setShippingLoading(false);\n    }', 'if (id === requestId.current) setShippingLoading(false);\n    }'],
  ['[discountedSubtotal, totalQty]', '[discountedSubtotal, state, items]'],
  ['useEffect(() => { fetchShipping(); }, [fetchShipping]);',
    'useEffect(() => {\n    if (state) { fetchShipping(); return; }\n    requestId.current++;\n    setShipping(null);\n    setShippingLoading(false);\n  }, [state, fetchShipping]);'],
  ['!form.city || !form.pincode', '!form.city || !form.state || !form.pincode'],
  [/<input\s+placeholder="State"[\s\S]*?\/>/, `<select
                aria-label="State"
                autoComplete="address-level1"
                value={form.state}
                onChange={(e) => update('state', e.target.value)}
                className={inputClass}
              >
                <option value="">State *</option>
                {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>`],
  ['>—</span>', '>Select your state</span>'],
]);

// ---------- Admin product forms ----------
edit('export default function ProductForm', [
  before('<div className="sm:col-span-2">\n            <label style={labelStyle}>Description</label>',
    `<div>
            <label style={labelStyle}>Weight per piece (grams) *</label>
            <input required type="number" min="1" style={inputStyle} value={form.weight || ''}
              onChange={(e) => update('weight', e.target.value)} />
          </div>
          `),
  before('delete payload.sku;', 'payload.weight = Number(form.weight) || 0;\n    '),
]);
edit('export default function BulkAddProductsPage', [
  after("const [fabric, setFabric] = useState('');", "\n  const [weight, setWeight] = useState('');"),
  before("if (files.length === 0) return", "if (!(Number(weight) > 0)) return toast.error('Enter the weight per piece in grams');\n    "),
  [/\n\s+fabric,\n/, (m) => m + '          weight: Number(weight),\n'],
  before('{/* Sleeve Type / Zip Type', `<div>
          <label className="block text-sm font-medium mb-1">Weight per piece (grams)</label>
          <input type="number" min="1" required value={weight} onChange={(e) => setWeight(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-brand-ink/10 outline-none" />
        </div>

        `),
]);

// ---------- Write only if every edit matched ----------
if (errors.length) {
  console.error('Nothing was changed:\n' + errors.join('\n'));
  process.exit(1);
}
for (const [file, content] of out) {
  fs.writeFileSync(file, content);
  console.log('updated', file);
}