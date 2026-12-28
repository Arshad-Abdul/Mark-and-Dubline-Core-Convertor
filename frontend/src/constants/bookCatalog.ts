export interface BookCatalogColumnSpec {
  key: string;
  label: string;
  note: string;
  sample: string;
}

export const TARGET_COLUMNS: readonly BookCatalogColumnSpec[] = [
  { key: 'title',       label: 'Book title',              note: 'Main title (and subtitle)',   sample: 'Introduction to Algorithms' },
  { key: 'author',      label: 'Author name(s)',          note: 'Authors or editors',          sample: 'Cormen, Thomas H.; Leiserson, Charles E.' },
  { key: 'isbn',        label: 'ISBN',                    note: 'ISBN-10 or ISBN-13',          sample: '978-0262046305' },
  { key: 'publisher',   label: 'Publisher',               note: 'Publisher or imprint',        sample: 'MIT Press' },
  { key: 'year',        label: 'Publication year',        note: 'Four-digit year (YYYY)',      sample: '2022' },
  { key: 'subject',     label: 'Subject',                 note: 'Primary subject heading',     sample: 'Computer algorithms' },
  { key: 'description', label: 'Description or abstract', note: 'Summary or catalog note',     sample: 'Covers design and analysis of algorithms...' },
  { key: 'coverUrl',    label: 'Cover image URL',         note: 'https:// link to cover art',  sample: 'https://catalog.example.org/covers/9780262046305.jpg' },
  { key: 'category',    label: 'Category or genre',       note: 'Series, genre, or class',     sample: 'Computer Science' },
  { key: 'pages',       label: 'Number of pages',         note: 'Numeric page count',          sample: '1312' },
  { key: 'url',         label: 'Book or e-book URL',      note: 'Online access or DOI link',   sample: 'https://doi.org/10.7551/mitpress/...' },
  { key: 'price',       label: 'Price',                   note: 'Price in local currency',     sample: '$85.00' },
] as const;
