import fetcher from './fetcher';

export const receiptEndpoint = '/api/receipt-imports';

export type PackUnit = 'pcs' | 'kg' | 'g' | 'ml' | 'l';
export type Group = {
  id: string;
  name: string;
  code?: string;
  unit: PackUnit | 'unknown';
  quantity: string;
  unit_price: string;
  total_minor: number;
  mapping?: { suggested?: boolean; ingredient_id: number; pack_unit: PackUnit; pack_size: string };
};
type Header = { merchant: string; fiscal_time: string; total_minor: number };
export type Preview = Header & { preview_id: string; expires_at: string; groups: Group[] };
export type ReceiptPrice = {
  ingredient_id: number;
  name: string;
  quantity: string;
  unit: PackUnit;
  total_minor: number;
  latest: boolean;
  previous?: { quantity: number; unit: string; price: number };
};
export type Quote = { quote_id: string; expires_at: string; prices: ReceiptPrice[]; total_minor: number; excluded_minor: number };
export type Summary = Header & { import_id: number; prices: ReceiptPrice[] };
export type Selection = {
  group_id: string;
  selected_quantity: string;
  ingredient_id?: number;
  new_ingredient?: { name: string; type: string };
  pack_size: string;
  pack_unit: PackUnit;
  mapping_action: 'save' | 'keep' | 'forget';
};
export type Draft = Selection & { selected: boolean; consent: boolean };

export function initialDraft(group: Group, activeIds: Set<number>): Draft {
  const match = group.mapping && activeIds.has(group.mapping.ingredient_id) ? group.mapping : undefined;
  const measured = group.unit !== 'pcs' && group.unit !== 'unknown';
  return {
    selected: Boolean(match && !match.suggested), group_id: group.id, selected_quantity: group.quantity,
    ingredient_id: match?.ingredient_id, consent: false, mapping_action: match ? 'keep' : 'save',
    pack_unit: measured ? group.unit as PackUnit : match?.pack_unit || 'g',
    pack_size: measured ? '1' : match?.pack_size || '',
  };
}

export function positive(value: string): string {
  const normalized = value.trim().replace(',', '.');
  return /^\d{1,12}(\.\d{1,9})?$/.test(normalized) && Number(normalized) > 0 ? normalized : '';
}

export function validAllocation(g: Group, d: Draft): boolean {
  const q = Number(positive(d.selected_quantity));
  return q > 0 && q <= Number(g.quantity) && (g.unit !== 'pcs' || Number.isInteger(q))
    && !!positive(d.pack_size) && (d.pack_unit !== 'pcs' || Number.isInteger(Number(positive(d.pack_size))));
}

export function asSelection(d: Draft): Selection {
  const { selected, consent, ...row } = d;
  return {
    ...row, selected_quantity: positive(row.selected_quantity), pack_size: positive(row.pack_size),
    new_ingredient: row.new_ingredient && { ...row.new_ingredient, name: row.new_ingredient.name.trim() },
  };
}

export function fiscalURL(text: string): string {
  const value = text.trim();
  if (value.length > 4096 || !/^https:\/\/suf\.purs\.gov\.rs\//i.test(value)) return '';
  const marker = '/v/?vl=';
  const suffix = value.slice('https://suf.purs.gov.rs'.length);
  if (!suffix.startsWith(marker)) return '';
  try {
    const data = decodeURIComponent(suffix.slice(marker.length));
    return data && btoa(atob(data)) === data ? value : '';
  } catch {
    return '';
  }
}

export function receiptAPI(workspace: string, signal: AbortSignal) {
  function request<T>(path: string, body?: object, key?: string): Promise<T> {
    return fetcher(receiptEndpoint + path, {
      headers: { 'X-Workspace-ID': workspace, ...(key && { 'Idempotency-Key': key }) },
      signal, cache: 'no-store',
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
  }
  return {
    preview: (verification_url: string) =>
      request<Preview | { import_id: number } | { code: 'pending' }>('/preview', { verification_url }),
    quote: (preview_id: string, selections: Selection[]) => request<Quote>('/quote', { preview_id, selections }),
    confirm: (quote_id: string, key: string) => request<Summary>('/confirm', { quote_id }, key),
    cancel: (preview_id: string) => request<void>('/cancel', { preview_id }),
    summary: (id: number) => request<Summary>('/' + id),
  };
}
