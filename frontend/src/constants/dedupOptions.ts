import type { SelectOption } from '../components/DuplicatesInspectorView';

export const SCOPUS_MATCH_BY_OPTIONS: SelectOption[] = [
  { value: 'smart', label: 'Smart (DOI + EID + Title)' },
  { value: 'doi', label: 'Exact DOI only' },
  { value: 'id', label: 'Scopus EID only' },
  { value: 'title-year', label: 'Title + Year' },
  { value: 'title', label: 'Title only' },
];

export const WOS_MATCH_BY_OPTIONS: SelectOption[] = [
  { value: 'smart', label: 'Smart (DOI + WoS UT + Title)' },
  { value: 'doi', label: 'Exact DOI only' },
  { value: 'id', label: 'WoS UT only' },
  { value: 'title-year', label: 'Title + Year' },
  { value: 'title', label: 'Title only' },
];

export const CITATION_MATCH_BY_OPTIONS: SelectOption[] = [
  { value: 'smart', label: 'Smart (DOI + Title)' },
  { value: 'doi', label: 'Exact DOI only' },
  { value: 'title-year', label: 'Title + Year' },
  { value: 'title', label: 'Title only' },
];

export const DC_DEDUP_STRATEGY_OPTIONS: SelectOption[] = [
  { value: 'richest', label: 'Keep Most Complete' },
  { value: 'merge', label: 'Merge Best Fields' },
  { value: 'first', label: 'Keep First Row' },
  { value: 'last', label: 'Keep Last Row' },
];

export const MARC_MATCH_BY_OPTIONS: SelectOption[] = [
  { value: 'smart', label: 'Smart (020 ISBN + 024 DOI + 245 Title)' },
  { value: '020', label: 'ISBN (020 — ISBN-10/13)' },
  { value: '001', label: 'Control # (001)' },
  { value: '024', label: 'DOI (024 / 856)' },
  { value: '245', label: 'Title (245)' },
  { value: '952p', label: 'Barcode (952$p)' },
];

export const MARC_DEDUP_STRATEGY_OPTIONS: SelectOption[] = [
  { value: 'merge952', label: 'Merge 952 Holdings into 1 Biblio' },
  { value: 'merge', label: 'Merge Best Fields + 952 Holdings' },
  { value: 'richest', label: 'Keep Most Complete Record' },
  { value: 'first', label: 'Keep First Record' },
  { value: 'last', label: 'Keep Last Record' },
];
