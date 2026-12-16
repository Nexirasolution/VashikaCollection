// Single source of truth for shipping.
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
