import type { UnitProfile } from '../types/api';

export function purchaseRate(total: number | null, quantity: number | null, unit: string, profile?: UnitProfile) {
  if (total == null || total < 0 || !quantity || quantity <= 0 || !Number.isFinite(quantity)) return null;
  let amount = total / quantity;
  let basis = 1;
  let target = unit.trim().toLowerCase();
  if (profile === 'mass' && target === 'g') {
    amount *= 1000;
    target = 'kg';
  } else if (profile === 'fine_mass' && (target === 'kg' || target === 'g')) {
    basis = 100;
    amount = target === 'kg' ? amount / 10 : amount * basis;
    target = 'g';
  } else if (profile === 'volume' && target === 'ml') {
    amount *= 1000;
    target = 'l';
  }
  if (!target || !Number.isFinite(amount)) return null;
  let digits = Number.isInteger(amount) ? 0 : 2;
  if (amount > 0 && amount < 1) {
    const [mantissa, exponent] = amount.toExponential(2).split('e');
    const decimals = (mantissa.split('.')[1] || '').replace(/0+$/, '').length;
    digits = Math.min(12, Math.max(2, decimals - Number(exponent)));
  }
  return { amount, unit: target, basis, digits };
}
