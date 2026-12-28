import { downloadBlob } from '../utils';

export const MARC_SAMPLE_FILENAME = 'sample_marc21_books.mrk';
export const MARC_CSV_SAMPLE_FILENAME = 'sample_marc21_books.csv';
export const MARC_XML_SAMPLE_FILENAME = 'sample_marc21_books.xml';
export const VENDOR_CSV_SAMPLE_FILENAME = 'sample_vendor_booklist.csv';
export const SCOPUS_SAMPLE_FILENAME = 'sample_scopus_export.csv';
export const WOS_SAMPLE_FILENAME = 'sample_wos_export.tsv';
export const BIBTEX_SAMPLE_FILENAME = 'sample_citations.bib';
export const RIS_SAMPLE_FILENAME = 'sample_citations.ris';

export const MARC_SAMPLE_CONTENT = [
  '=LDR  00520nam  2200181   4500',
  '=001  OUP-0001',
  '=020  \\\\$a0-19-852663-6 (ebook)',
  '=050  \\0$aDT515.57$b.O94 2022',
  '=100  1\\$aFalola, Toyin,$eauthor.',
  '=100  1\\$aHeaton, Matthew M.,',
  '=245  00$aThe Oxford handbook of Nigerian history /$cedited by Toyin Falola and Matthew M. Heaton.',
  '=260  \\\\$aNew York :$bOxford University Press,$c2022.',
  '=300  \\\\$a1 online resource (xii, 779 pages).',
  '=520  \\\\$aComprehensive history of Africa\'s most populous country covering precolonial, colonial, and contemporary developments.',
  '=651  \\0$aNigeria$xHistory.',
  '=856  40$uhttps://academic.oup.com/edited-volume/42619$zAvailable online',
  '=856  42$uhttps://covers.oup.com/9780190050108.jpg$zCover image',
  '=938  \\\\$aVendor internal control field (safe to delete)',
  '',
  '=LDR  00480nam a2200169 i 4500',
  '=001  CUP-0002',
  '=008  240315s2024    enk     o           eng d',
  '=020  \\\\$a978-1-009-67962-6',
  '=082  04$a530.12$223',
  '=100  1\\$aCetto, Ana María,$eauthor.',
  '=700  1\\$aPeña, Luis de la,$eauthor.',
  '=245  10$aQuantum Mechanics: A Physical Approach /$cAna María Cetto, Luis de la Peña.',
  '=264  \\1$aCambridge :$bCambridge University Press,$c2024.',
  '=300  \\\\$a1 online resource (420 pages).',
  '=520  \\\\$aDetailed account of the key concepts and mathematical apparatus of quantum mechanics for undergraduate and graduate courses.',
  '=650  \\0$aQuantum theory.',
  '=856  40$uhttps://www.cambridge.org/core/books/quantum-mechanics/sample',
  '=942  \\\\$cEBK',
  '=952  \\\\$aMAIN$bMAIN$cEBOOK$yEBK',
  '',
  '=LDR  00410nam a2200145 i 4500',
  '=001  LIB-0003',
  '=008  230610s2023    nyu                 eng d',
  '=020  \\\\$a978-0-307-47472-8',
  '=100  1\\$aGarcía Márquez, Gabriel,$d1927-2014,$eauthor.',
  '=245  12$aA Chronicle of Library Metadata Standards /$cGabriel García Márquez.',
  '=264  \\1$aNew York :$bVintage Books,$c2023.',
  '=300  \\\\$a312 pages ;$c22 cm.',
  '=650  \\0$aCataloging$xStandards.',
  '=650  \\0$aMARC formats.',
  '',
  '=LDR  00390nam a2200133 i 4500',
  '=001  GER-0004',
  '=008  210901s2021    gw                  ger d',
  '=020  \\\\$a978-3-16-148410-0',
  '=100  1\\$aMüller, Franziska,$eauthor.',
  '=245  10$aDie Verwandlung der digitalen Bibliotheken /$cFranziska Müller.',
  '=264  \\1$aBerlin :$bDe Gruyter,$c2021.',
  '=300  \\\\$a264 pages.',
  '=650  \\0$aDigital libraries$zGermany.',
].join('\n') + '\n';

export const MARC_CSV_SAMPLE_CONTENT = [
  'LDR,001,008,020$a,100$a,245$a,264$a,264$b,264$c,300$a,650$a,856$u,942$c,952$a,952$b,952$y',
  '"00480nam a2200169 i 4500","CUP-0001","240315s2024    enk     o           eng d","9781009679626","Cetto, Ana María","Quantum Mechanics: A Physical Approach","Cambridge :","Cambridge University Press,","2024.","1 online resource (420 pages).","Quantum theory. | Physics.","https://www.cambridge.org/core/books/quantum-mechanics/sample","EBK","MAIN","MAIN","EBK"',
  '"00450nam a2200157 i 4500","OUP-0002","220207s2022    nyu     o           eng d","9780190050108 (ebook)","Falola, Toyin","The Oxford handbook of Nigerian history","New York :","Oxford University Press,","2022.","1 online resource (779 pages).","Nigeria -- History.","https://academic.oup.com/edited-volume/42619","EBK","MAIN","MAIN","EBK"',
  '"00410nam a2200145 i 4500","LIB-0003","230610s2023    nyu                 eng d","9780307474728","García Márquez, Gabriel","A Chronicle of Library Metadata Standards","New York :","Vintage Books,","2023.","312 pages.","Cataloging -- Standards. | MARC formats.","","BK","MAIN","MAIN","BK"',
].join('\r\n') + '\r\n';

export const MARC_XML_SAMPLE_CONTENT = `<?xml version="1.0" encoding="UTF-8"?>
<collection xmlns="http://www.loc.gov/MARC21/slim">
  <record>
    <leader>00480nam a2200169 i 4500</leader>
    <controlfield tag="001">CUP-0001</controlfield>
    <controlfield tag="008">240315s2024    enk     o           eng d</controlfield>
    <datafield tag="020" ind1=" " ind2=" ">
      <subfield code="a">9781009679626</subfield>
    </datafield>
    <datafield tag="100" ind1="1" ind2=" ">
      <subfield code="a">Cetto, Ana María,</subfield>
      <subfield code="e">author.</subfield>
    </datafield>
    <datafield tag="245" ind1="1" ind2="0">
      <subfield code="a">Quantum Mechanics: A Physical Approach</subfield>
    </datafield>
    <datafield tag="264" ind1=" " ind2="1">
      <subfield code="a">Cambridge :</subfield>
      <subfield code="b">Cambridge University Press,</subfield>
      <subfield code="c">2024.</subfield>
    </datafield>
    <datafield tag="856" ind1="4" ind2="0">
      <subfield code="u">https://www.cambridge.org/core/books/quantum-mechanics/sample</subfield>
    </datafield>
    <datafield tag="942" ind1=" " ind2=" ">
      <subfield code="c">EBK</subfield>
    </datafield>
    <datafield tag="952" ind1=" " ind2=" ">
      <subfield code="a">MAIN</subfield>
      <subfield code="b">MAIN</subfield>
      <subfield code="y">EBK</subfield>
    </datafield>
  </record>
</collection>
`;

export const VENDOR_CSV_SAMPLE_CONTENT = [
  'Book Title,Author,Co-Author,ISBN,Publisher,Place,Year,Pages,Subjects,URL,Call Number,Branch,Barcode,Item Type',
  '"The Foundations of Digital Libraries","Sharma, Ananya","Verma, Devendra; Nair, Sneha","978-0-19-005010-8","Oxford University Press","New Delhi","2025","412 pages","Digital Libraries; Metadata; MARC21","https://academic.oup.com/book/sample-1","Z674.7 .S53 2025","MAIN","LIB00101","EBK"',
  '"Quantum Mechanics: A Physical Approach","Cetto, Ana María; de la Peña, Luis","","978-1-009-67962-6","Cambridge University Press","Cambridge","2024","420 pages","Quantum Theory; Theoretical Physics","https://www.cambridge.org/core/books/quantum-mechanics","QC174.12 .C48 2024","MAIN","LIB00102","EBK"',
  '"An Introduction to Institutional Repositories","Patel, Rohan","","0-19-852663-6","Springer Nature","Berlin","2023","296 pages","DSpace; Open Access; Scholarly Communication","https://link.springer.com/book/sample-3","Z675.U5 .P38 2023","MAIN","LIB00103","BK"',
].join('\r\n') + '\r\n';

export const SCOPUS_SAMPLE_CONTENT = [
  'Authors,Author full names,Title,Year,Source title,Volume,Issue,Page start,Page end,DOI,ISSN,Abstract,Author Keywords,Index Keywords,Publisher,Document Type,Language of Original Document,Open Access,EID',
  '"Cetto, A.M.; de la Peña, L.","Cetto, Ana María (572011); de la Peña, Luis (572012)","Open Access Quantum Textbooks in University Libraries",2025,"Journal of Academic Librarianship",51,2,102,115,"https://doi.org/10.1016/j.acalib.2025.102115","00991333","Examines adoption of open access physics monographs across university repositories.","Open Access; Quantum Mechanics; Metadata","Academic libraries; Textbooks","Elsevier Inc.","Article","English","All Open Access; Gold Open Access","2-s2.0-85190000101"',
  '"Patel, R.; Nair, S.","Patel, Rohan (572021); Nair, Sneha (572022)","Automating MARC21 to DSpace Metadata Workflows",2024,"Library Hi Tech",42,4,450,468,"10.1108/LHT-04-2024-0112","0737-8831","Presents an automated crosswalk pipeline linking Koha MARC21 catalogs with DSpace 7 institutional repositories.","MARC21; DSpace; Koha","Digital repositories; Cataloging","Emerald Publishing","Article","English","Green Open Access","2-s2.0-85190000102"',
  '"Patel, R.; Nair, S.","Patel, Rohan (572021); Nair, Sneha (572022)","Automating MARC21 to DSpace Metadata Workflows (Duplicate Export Row)",2024,"Library Hi Tech",42,4,450,468,"https://doi.org/10.1108/LHT-04-2024-0112","0737-8831","Duplicate row included to demonstrate automatic DOI duplicate detection before DSpace import.","MARC21; DSpace","Digital repositories","Emerald Publishing","Article","English","Green Open Access","2-s2.0-85190000102"',
  '"García, M.; Müller, K.","García, María (572031); Müller, Klaus (572032)","Multilingual UTF-8 Handling in Institutional Repositories",2024,"Information Technology and Libraries",43,1,12,28,"10.6017/ital.v43i1.14900","2163-5226","Evaluates UTF-8 BOM, plain UTF-8, and Windows-1252 CSV ingestion behavior across DSpace and Excel.","UTF-8; Dublin Core; CSV","Character encoding; Metadata quality","American Library Association","Article","English","Gold Open Access","2-s2.0-85190000103"',
].join('\r\n') + '\r\n';

export const WOS_SAMPLE_CONTENT = [
  'TI\tAF\tSO\tVL\tIS\tBP\tEP\tPY\tSN\tEI\tDI\tUT\tDE\tID\tAB\tPU\tDT\tLA\tOA',
  'Next-Generation Bibliographic Crosswalks for Institutional Repositories\tSharma, Ananya; Verma, Devendra\tCOLLEGE & RESEARCH LIBRARIES\t86\t2\t210\t228\t2025\t0010-0870\t2150-6701\t10.5860/crl.86.2.210\tWOS:001245678900001\tDublin Core; DSpace; Web of Science\tMETADATA; REPOSITORIES\tEvaluates automated ingestion of Clarivate Web of Science exports into DSpace 8 repositories.\tASSOC COLL RESEARCH LIBRARIES\tArticle\tEnglish\tDOAJ Gold',
  'Diacritic Preservation in MARC21 and CSV Batch Pipelines\tGarcía, Lucía; Müller, Lukas\tJOURNAL OF DOCUMENTATION\t80\t5\t1120\t1138\t2024\t0022-0418\t1758-7379\thttps://doi.org/10.1108/JD-01-2024-0018\tWOS:001245678900002\tMARC21; UTF-8; Encoding\tCATALOGING; LIBRARIES\tCompares character encoding fidelity across Koha, MarcEdit, Excel, and DSpace CSV imports.\tEMERALD GROUP PUBLISHING LTD\tArticle\tEnglish\tGreen Published',
  'Diacritic Preservation in MARC21 and CSV Batch Pipelines\tGarcía, Lucía; Müller, Lukas\tJOURNAL OF DOCUMENTATION\t80\t5\t1120\t1138\t2024\t0022-0418\t1758-7379\thttps://doi.org/10.1108/JD-01-2024-0018\tWOS:001245678900002\tMARC21; UTF-8\tCATALOGING\tDuplicate WOS UT record to showcase automatic duplicate detection.\tEMERALD GROUP PUBLISHING LTD\tArticle\tEnglish\tGreen Published',
  'Scaling Open Access eBook Cataloging with Automated RDA Enrichment\tOkafor, Chidi; Mensah, Ama\tCATALOGING & CLASSIFICATION QUARTERLY\t62\t3\t305\t324\t2024\t0163-9374\t1544-4554\t10.1080/01639374.2024.2301122\tWOS:001245678900003\tRDA; eBooks; Koha\tAUTOMATION; BIBLIOGRAPHIC CONTROL\tDemonstrates automated 336/337/338 RDA generation and EZproxy 856$u updates for university libraries.\tROUTLEDGE JOURNALS\tArticle\tEnglish\tHybrid',
].join('\r\n') + '\r\n';

export const BIBTEX_SAMPLE_CONTENT = `@article{sharma2025crosswalks,
  author = {Sharma, Ananya and Garc{\\'i}a, Mar{\\'i}a},
  title = {Automating BibTeX to DSpace and MARC21 Pipelines},
  journal = {Journal of Academic Librarianship},
  year = {2025},
  volume = {51},
  number = {3},
  pages = {210--225},
  doi = {10.1016/j.acalib.2025.102345},
  issn = {0099-1333},
  publisher = {Elsevier},
  keywords = {BibTeX; DSpace; MARC21; Metadata},
  abstract = {Describes lossless conversion of researcher BibTeX files into institutional repository CSV and Koha MARC21 records.}
}

@book{cetto2024quantum,
  author = {Cetto, Ana Mar{\\'i}a and de la Pe{\\~n}a, Luis},
  title = {Quantum Mechanics: A Physical Approach},
  publisher = {Cambridge University Press},
  address = {Cambridge},
  year = {2024},
  isbn = {978-1-009-67962-6},
  url = {https://www.cambridge.org/core/books/quantum-mechanics},
  keywords = {Quantum theory; Open access}
}

@article{sharma2025crosswalks_dup,
  author = {Sharma, Ananya and Garc{\\'i}a, Mar{\\'i}a},
  title = {Automating BibTeX to DSpace and MARC21 Pipelines (Duplicate)},
  journal = {Journal of Academic Librarianship},
  year = {2025},
  doi = {https://doi.org/10.1016/j.acalib.2025.102345}
}
`;

export const RIS_SAMPLE_CONTENT = [
  'TY  - JOUR',
  'TI  - Automated Institutional Repository Workflows from Zotero and PubMed',
  'AU  - Patel, Rohan',
  'AU  - Nair, Sneha',
  'JO  - Library Hi Tech',
  'VL  - 43',
  'IS  - 1',
  'SP  - 45',
  'EP  - 62',
  'PY  - 2025',
  'PB  - Emerald Publishing',
  'DO  - 10.1108/LHT-01-2025-0010',
  'SN  - 0737-8831',
  'KW  - RIS',
  'KW  - DSpace',
  'KW  - Koha',
  'AB  - Demonstrates direct RIS-to-Dublin Core and RIS-to-MARC21 crosswalks for academic libraries.',
  'ER  - ',
  '',
  'TY  - BOOK',
  'TI  - Practical MARC21 Cataloging with Koha',
  'AU  - Müller, Franziska',
  'PY  - 2024',
  'PB  - De Gruyter',
  'CY  - Berlin',
  'SN  - 978-3-16-148410-0',
  'UR  - https://www.degruyter.com/sample-koha-marc21',
  'KW  - MARC21',
  'KW  - Koha',
  'ER  - ',
].join('\r\n') + '\r\n';

export const SAMPLE_SNIPPETS = {
  marc: [
    '=LDR  00520nam a2200181 i 4500',
    '=001  OUP-0001',
    '=020  \\\\$a9780190050108 (ebook)',
    '=100  1\\$aFalola, Toyin,$eauthor.',
    '=245  04$aThe Oxford handbook of Nigerian history /',
    '=264  \\1$aNew York :$bOxford University Press,$c2022.',
    '=856  40$uhttps://academic.oup.com/book/42619',
  ].join('\n'),
  marcCsv: [
    'LDR,001,020$a,100$a,245$a,264$b,264$c,650$a,856$u,942$c,952$a,952$y',
    '"00480nam a2200169 i 4500","CUP-0001","9781009679626","Cetto, Ana María","Quantum Mechanics","Cambridge Univ. Press,","2024.","Quantum theory. | Physics.","https://...","EBK","MAIN","EBK"',
  ].join('\n'),
  marcXml: [
    '<collection xmlns="http://www.loc.gov/MARC21/slim">',
    '  <record>',
    '    <leader>00480nam a2200169 i 4500</leader>',
    '    <controlfield tag="001">CUP-0001</controlfield>',
    '    <datafield tag="245" ind1="1" ind2="0"><subfield code="a">Quantum Mechanics</subfield></datafield>',
    '  </record>',
    '</collection>',
  ].join('\n'),
  vendorCsv: [
    'Book Title,Author,Co-Author,ISBN,Publisher,Year,Subjects,URL,Call Number,Branch,Barcode,Item Type',
    '"The Foundations of Digital Libraries","Sharma, Ananya","Verma, Devendra","978-0-19-005010-8","Oxford Univ. Press","2025","Digital Libraries; MARC21","https://...","Z674.7 .S53","MAIN","LIB00101","EBK"',
  ].join('\n'),
  scopus: [
    'Authors,Title,Year,Source title,Volume,Issue,DOI,ISSN,EID',
    '"Patel, R.; Nair, S.","Automating MARC21 Workflows",2024,"Library Hi Tech",42,4,"10.1108/LHT-04","0737-8831","2-s2.0-8519..."',
  ].join('\n'),
  wos: [
    'TI\\tAF\\tSO\\tVL\\tIS\\tPY\\tSN\\tEI\\tDI\\tUT',
    'Bibliographic Crosswalks\\tSharma, A.\\tCOLLEGE & RESEARCH LIBRARIES\\t86\\t2\\t2025\\t0010-0870\\t2150-6701\\t10.5860/crl\\tWOS:0012...',
  ].join('\n'),
  bibtex: [
    '@article{sharma2025crosswalks,',
    '  author = {Sharma, Ananya and Garc{\\\'i}a, Mar{\\\'i}a},',
    '  title = {Automating BibTeX to DSpace and MARC21 Pipelines},',
    '  journal = {Journal of Academic Librarianship}, year = {2025}, doi = {10.1016/j.acalib.2025.102345}',
    '}',
  ].join('\n'),
  ris: [
    'TY  - JOUR',
    'TI  - Automated Institutional Repository Workflows',
    'AU  - Patel, Rohan',
    'JO  - Library Hi Tech   PY  - 2025   DO  - 10.1108/LHT-01-2025-0010',
    'ER  - ',
  ].join('\n'),
};

export type SampleKind = 'marc' | 'marcCsv' | 'marcXml' | 'vendorCsv' | 'scopus' | 'wos' | 'bibtex' | 'ris';

export function createSampleFile(kind: SampleKind): File {
  switch (kind) {
    case 'marc':
      return new File([MARC_SAMPLE_CONTENT], MARC_SAMPLE_FILENAME, { type: 'text/plain;charset=utf-8' });
    case 'marcCsv':
      return new File([MARC_CSV_SAMPLE_CONTENT], MARC_CSV_SAMPLE_FILENAME, { type: 'text/csv;charset=utf-8' });
    case 'marcXml':
      return new File([MARC_XML_SAMPLE_CONTENT], MARC_XML_SAMPLE_FILENAME, { type: 'application/xml;charset=utf-8' });
    case 'vendorCsv':
      return new File([VENDOR_CSV_SAMPLE_CONTENT], VENDOR_CSV_SAMPLE_FILENAME, { type: 'text/csv;charset=utf-8' });
    case 'scopus':
      return new File([SCOPUS_SAMPLE_CONTENT], SCOPUS_SAMPLE_FILENAME, { type: 'text/csv;charset=utf-8' });
    case 'wos':
      return new File([WOS_SAMPLE_CONTENT], WOS_SAMPLE_FILENAME, { type: 'text/tab-separated-values;charset=utf-8' });
    case 'bibtex':
      return new File([BIBTEX_SAMPLE_CONTENT], BIBTEX_SAMPLE_FILENAME, { type: 'text/plain;charset=utf-8' });
    case 'ris':
      return new File([RIS_SAMPLE_CONTENT], RIS_SAMPLE_FILENAME, { type: 'text/plain;charset=utf-8' });
  }
}

export function downloadSampleFile(kind: SampleKind): void {
  const file = createSampleFile(kind);
  downloadBlob(file, file.name);
}
