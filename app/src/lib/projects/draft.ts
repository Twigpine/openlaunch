/**
 * The project form's draft. `gen` names one draft: a picture upload keeps the gen it started under, so one that
 * finishes after the builder moved to another project changes nothing there.
 */
export const EMPTY_DRAFT = { gen: 0, name: "", tagline: "", description: "", category: "apps", website: "", repo: "", x_handle: "", token: "", logo_key: "", banner_key: "", logo_busy: false, banner_busy: false };
export type Draft = typeof EMPTY_DRAFT;

let gens = 0;
export function newDraft(values: Partial<Omit<Draft, "gen">> = {}): Draft {
  return { ...EMPTY_DRAFT, ...values, gen: ++gens };
}
/** An upload's news for the draft it started under; any other draft stays exactly as it is. */
export function applyUpload(d: Draft, gen: number, patch: Partial<Pick<Draft, "logo_key" | "banner_key" | "logo_busy" | "banner_busy">>): Draft {
  return d.gen === gen ? { ...d, ...patch } : d;
}

/** Which wallet the form belongs to. `key` changes only between two different wallets: connecting keeps what was typed. */
export type FormOwner = { wallet: string | null; key: number };
export function nextOwner(o: FormOwner, wallet: string | undefined): FormOwner {
  if (!wallet || wallet === o.wallet) return o;
  return { wallet, key: o.wallet ? o.key + 1 : o.key };
}
