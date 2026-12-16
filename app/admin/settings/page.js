'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { INDIAN_STATES } from '@/lib/states';
import { calculateShipping } from '@/lib/shipping';

const STORE_FIELDS = [
  { key: 'storeName', label: 'Store name' },
  { key: 'whatsapp', label: 'WhatsApp number', hint: 'Include the country code, e.g. 919876543210' },
  { key: 'instagram', label: 'Instagram handle' },
  { key: 'address', label: 'Address', multiline: true },
];

const SHIPPING_FIELDS = [
  { key: 'pricePerKg', label: 'Default price per kg', prefix: '₹', hint: 'Used for any state without its own price' },
  { key: 'freeShippingAbove', label: 'Free shipping above', prefix: '₹', hint: 'Enter 0 to turn off' },
  { key: 'defaultShippingCharge', label: 'Flat charge', prefix: '₹', hint: 'Used only if there is no price per kg or no weight' },
  { key: 'weightPerPiece', label: 'Backup weight per piece', suffix: 'grams', hint: 'For products with no weight entered' },
];

const SEO_FIELDS = [
  { key: 'seoTitle', label: 'Page title', hint: 'Shown in Google results. About 60 characters works well.', count: true },
  { key: 'seoDescription', label: 'Description', hint: 'About 160 characters works well.', multiline: true, count: true },
];

const inputClass =
  'w-full bg-transparent px-3 py-2 text-sm outline-none';
const boxClass =
  'flex items-center rounded-lg border border-brand-ink/15 bg-white mt-1 focus-within:border-brand-magenta';

function Field({ field, value, onChange, type = 'text' }) {
  const { label, hint, prefix, suffix, multiline, count } = field;
  return (
    <label className="block text-sm font-medium">
      {label}
      <span className={boxClass}>
        {prefix && <span className="pl-3 text-brand-ink/50">{prefix}</span>}
        {multiline ? (
          <textarea rows={3} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} />
        ) : (
          <input
            type={type}
            min={type === 'number' ? 0 : undefined}
            inputMode={type === 'number' ? 'decimal' : undefined}
            step={type === 'number' ? 'any' : undefined}
            className={inputClass}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onWheel={type === 'number' ? (e) => e.currentTarget.blur() : undefined}
          />
        )}
        {suffix && <span className="pr-3 text-brand-ink/50">{suffix}</span>}
      </span>
      {(hint || count) && (
        <span className="mt-1 flex justify-between gap-3 text-xs font-normal text-brand-ink/50">
          <span>{hint}</span>
          {count && <span>{String(value).length}</span>}
        </span>
      )}
    </label>
  );
}

function Section({ title, description, children }) {
  return (
    <section className="card-soft p-5 space-y-4">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="text-xs text-brand-ink/50">{description}</p>}
      </div>
      {children}
    </section>
  );
}

export default function AdminSettingsPage() {
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [onlyCustom, setOnlyCustom] = useState(false);
  const [bulkRate, setBulkRate] = useState('');
  const [test, setTest] = useState({ state: '', grams: '500', subtotal: '1000' });

  async function load() {
    setLoadError(false);
    try {
      const res = await fetch('/api/admin/settings');
      if (!res.ok) throw new Error();
      const data = await res.json();
      const settings = data.settings || {};
      setForm(settings);
      setSaved(JSON.stringify(settings));
    } catch {
      setLoadError(true);
    }
  }

  useEffect(() => { load(); }, []);

  const dirty = form !== null && JSON.stringify(form) !== saved;

  // Warn before closing or refreshing the tab with unsaved changes
  useEffect(() => {
    if (!dirty) return;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const update = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const rateFor = (state) => form.stateRates?.find((r) => r.state === state)?.pricePerKg ?? '';

  function setRate(state, value) {
    setForm((f) => {
      const others = (f.stateRates || []).filter((r) => r.state !== state);
      return { ...f, stateRates: value === '' ? others : [...others, { state, pricePerKg: value }] };
    });
  }

  function applyToShown(states) {
    if (!(Number(bulkRate) > 0)) return toast.error('Enter a price above 0');
    setForm((f) => {
      const others = (f.stateRates || []).filter((r) => !states.includes(r.state));
      return { ...f, stateRates: [...others, ...states.map((state) => ({ state, pricePerKg: bulkRate }))] };
    });
    setBulkRate('');
  }

  function clearShown(states) {
    if (!window.confirm(`Remove custom prices for ${states.length} state(s)? They will use the default price.`)) return;
    setForm((f) => ({ ...f, stateRates: (f.stateRates || []).filter((r) => !states.includes(r.state)) }));
  }

  // Turn typed text back into numbers before saving or calculating
  function cleaned(f) {
    const out = { ...f };
    [...SHIPPING_FIELDS].forEach(({ key }) => { out[key] = Number(f[key]) || 0; });
    out.stateRates = (f.stateRates || [])
      .map((r) => ({ state: r.state, pricePerKg: Number(r.pricePerKg) }))
      .filter((r) => r.pricePerKg > 0);
    return out;
  }

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const body = cleaned(form);
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error();
      setForm(body);
      setSaved(JSON.stringify(body));
      toast.success('Settings saved');
    } catch {
      toast.error('Could not save settings. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  if (loadError) {
    return (
      <div className="space-y-3">
        <p>Could not load your settings.</p>
        <button type="button" onClick={load} className="btn-primary text-sm">Try again</button>
      </div>
    );
  }
  if (!form) return <p className="text-brand-ink/50">Loading...</p>;

  const shownStates = INDIAN_STATES.filter(
    (s) => s.toLowerCase().includes(search.trim().toLowerCase()) && (!onlyCustom || rateFor(s) !== '')
  );
  const customCount = INDIAN_STATES.filter((s) => Number(rateFor(s)) > 0).length;
  const preview = test.state
    ? calculateShipping(cleaned(form), {
        state: test.state,
        subtotal: Number(test.subtotal),
        totalWeightGrams: Number(test.grams),
      })
    : null;

  const renderFields = (fields, type) =>
    fields.map((field) => (
      <Field key={field.key} field={field} type={type}
        value={form[field.key] ?? ''} onChange={(v) => update(field.key, v)} />
    ));

  return (
    <div className="max-w-3xl">
      <h1 className="font-display text-2xl font-bold text-brand-magenta mb-5">Store Settings</h1>

      <form onSubmit={submit} className="space-y-5">
        <Section title="Store details">{renderFields(STORE_FIELDS)}</Section>

        <Section title="Shipping" description="Weight is rounded up to the next kg. For example, 1.2 kg is charged as 2 kg.">
          <div className="grid sm:grid-cols-2 gap-4">{renderFields(SHIPPING_FIELDS, 'number')}</div>
        </Section>

        <Section title="Price per kg by state"
          description={`${customCount} of ${INDIAN_STATES.length} states have their own price. Blank states use the default.`}>
          <div className="flex flex-wrap items-center gap-3">
            <input type="search" aria-label="Search state" placeholder="Search state..." value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
              className="flex-1 min-w-40 rounded-lg border border-brand-ink/15 px-3 py-2 text-sm" />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={onlyCustom} onChange={(e) => setOnlyCustom(e.target.checked)} />
              Only custom prices
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-brand-ink/5 p-3 text-sm">
            <input type="number" min="0" step="any" aria-label="Price for all shown states" placeholder="₹ per kg"
              value={bulkRate} onChange={(e) => setBulkRate(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyToShown(shownStates); } }}
              className="w-28 rounded-lg border border-brand-ink/15 px-3 py-1.5" />
            <button type="button" disabled={!shownStates.length} onClick={() => applyToShown(shownStates)}
              className="rounded-lg border border-brand-ink/15 bg-white px-3 py-1.5 disabled:opacity-50">
              Apply to {shownStates.length} shown
            </button>
            <button type="button" disabled={!shownStates.length} onClick={() => clearShown(shownStates)}
              className="px-2 py-1.5 text-brand-magenta disabled:opacity-50">
              Clear shown
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-x-5 gap-y-2 max-h-96 overflow-y-auto pr-1">
            {shownStates.map((state) => (
              <label key={state} className="flex items-center justify-between gap-3 text-sm">
                <span className={rateFor(state) !== '' ? 'font-semibold' : ''}>{state}</span>
                <span className="flex w-28 shrink-0 items-center rounded-lg border border-brand-ink/15 bg-white">
                  <span className="pl-2 text-brand-ink/50">₹</span>
                  <input type="number" min="0" step="any" inputMode="decimal" className={inputClass}
                    placeholder={String(form.pricePerKg || 0)} value={rateFor(state)}
                    onChange={(e) => setRate(state, e.target.value)}
                    onWheel={(e) => e.currentTarget.blur()} />
                </span>
              </label>
            ))}
            {!shownStates.length && <p className="text-sm text-brand-ink/50">No states match.</p>}
          </div>
        </Section>

        <Section title="Test shipping cost" description="Check what a customer would pay. Uses the values on this page, even before saving.">
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="block text-sm font-medium">
              State
              <select className="w-full rounded-lg border border-brand-ink/15 bg-white px-3 py-2 text-sm mt-1"
                value={test.state} onChange={(e) => setTest({ ...test, state: e.target.value })}>
                <option value="">Select</option>
                {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <Field field={{ label: 'Order weight', suffix: 'g' }} type="number"
              value={test.grams} onChange={(v) => setTest({ ...test, grams: v })} />
            <Field field={{ label: 'Order value', prefix: '₹' }} type="number"
              value={test.subtotal} onChange={(v) => setTest({ ...test, subtotal: v })} />
          </div>
          <p className="text-sm" aria-live="polite">
            {preview
              ? <>Shipping: <strong>{preview.shippingCost === 0 ? 'Free' : `₹${preview.shippingCost}`}</strong> ({preview.billableKg} kg billed)</>
              : 'Select a state to see the cost.'}
          </p>
        </Section>

        <Section title="Search engine (SEO)">{renderFields(SEO_FIELDS)}</Section>

        <div className="sticky bottom-0 flex items-center justify-between gap-3 rounded-lg border border-brand-ink/10 bg-white p-3 shadow-lg">
          <span className="text-sm text-brand-ink/60">{dirty ? 'You have unsaved changes' : 'No changes to save'}</span>
          <button type="submit" disabled={!dirty || saving} className="btn-primary text-sm disabled:opacity-50">
            {saving ? 'Saving...' : 'Save settings'}
          </button>
        </div>
      </form>
    </div>
  );
}