import useTranslation from 'next-translate/useTranslation';
import type { UnitProfile } from '../types/api';
import { purchaseRate } from '../utils/purchaseRate';
import { useWorkspace } from '../utils/workspaceContext';

interface Props {
  price: number | null;
  quantity: number | null;
  unit: string;
  profile?: UnitProfile;
}

export default function PurchaseRate({ price, quantity, unit, profile }: Props) {
  const { t, lang } = useTranslation('common');
  const { selectedCurrency } = useWorkspace();
  const rate = purchaseRate(price, quantity, unit, profile);
  if (!rate) return null;
  const formatted = rate.amount.toLocaleString(lang === 'rs' ? 'sr-Latn-RS' : lang, {
    minimumFractionDigits: rate.digits, maximumFractionDigits: rate.digits,
  });
  return <strong className="d-block text-body">{formatted} {selectedCurrency} / {rate.basis > 1 && rate.basis + '\u00a0'}{t(['g', 'kg', 'l', 'ml', 'pcs'].includes(rate.unit) ? 'receiptUnit_' + rate.unit : rate.unit)}</strong>;
}
