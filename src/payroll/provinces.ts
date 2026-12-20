/** Province and territory names (as in the tax packs) for payroll labels, PDFs included. */
import type { Prov } from '../tax/types';

export const PROV_NAME: Record<Prov, { en: string; fr: string }> = {
  AB: { en: 'Alberta', fr: 'Alberta' },
  BC: { en: 'British Columbia', fr: 'Colombie-Britannique' },
  MB: { en: 'Manitoba', fr: 'Manitoba' },
  NB: { en: 'New Brunswick', fr: 'Nouveau-Brunswick' },
  NL: { en: 'Newfoundland and Labrador', fr: 'Terre-Neuve-et-Labrador' },
  NS: { en: 'Nova Scotia', fr: 'Nouvelle-Écosse' },
  NT: { en: 'Northwest Territories', fr: 'Territoires du Nord-Ouest' },
  NU: { en: 'Nunavut', fr: 'Nunavut' },
  ON: { en: 'Ontario', fr: 'Ontario' },
  PE: { en: 'Prince Edward Island', fr: 'Île-du-Prince-Édouard' },
  QC: { en: 'Quebec', fr: 'Québec' },
  SK: { en: 'Saskatchewan', fr: 'Saskatchewan' },
  YT: { en: 'Yukon', fr: 'Yukon' },
};

/** "Ontario income tax" / "Impôt sur le revenu – Ontario"; Quebec: "Quebec income tax" / "Impôt du Québec". */
export function provTaxLabel(prov: Prov | undefined, lang: 'en' | 'fr'): string {
  if (!prov) return lang === 'fr' ? 'Impôt provincial ou territorial' : 'Provincial or territorial income tax';
  if (prov === 'QC') return lang === 'fr' ? 'Impôt du Québec' : 'Quebec income tax';
  const name = PROV_NAME[prov][lang];
  return lang === 'fr' ? `Impôt sur le revenu – ${name}` : `${name} income tax`;
}
