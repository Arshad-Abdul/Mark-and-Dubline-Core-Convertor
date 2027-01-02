import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import * as api from '../api';
import ScholarlyEnrichPanel from '../components/ScholarlyEnrichPanel';
import { renderMarcLine } from '../utils/marcHighlight';
import MarcBreakerView from '../components/MarcBreakerView';
import MarcAllRecordsView from '../components/MarcAllRecordsView';
import CsvEncodingPicker from '../components/CsvEncodingPicker';
import MarcDeleteRecordsSection from '../components/marc/MarcDeleteRecordsSection';
import MarcPresetsSection from '../components/marc/MarcPresetsSection';
import { DEFAULT_LIBRARY_DEFAULTS } from '../constants/marcPresets';
import MarcCopyCatalogModal from '../components/marc/MarcCopyCatalogModal';
import PaginationToolbar from '../components/PaginationToolbar';
import RowSelectionBar from '../components/RowSelectionBar';
import DuplicatesInspectorView from '../components/DuplicatesInspectorView';
import DublinCoreQaView from '../components/DublinCoreQaView';
import DublinCoreColumnsView from '../components/DublinCoreColumnsView';
import DublinCoreDataGrid from '../components/DublinCoreDataGrid';
import MarcLinksView from '../components/marc/MarcLinksView';
import MarcKoha952Section from '../components/marc/MarcKoha952Section';
import MarcHoldingsView from '../components/marc/MarcHoldingsView';
import MarcQuickFixesSection from '../components/marc/MarcQuickFixesSection';
import MarcFixedFieldsSection from '../components/marc/MarcFixedFieldsSection';
import MarcValidationView from '../components/marc/MarcValidationView';
import GuidePage from '../components/GuidePage';
import {
  applyLeaderMaterialPreset,
  LDR_MATERIAL_PRESETS,
  parseLeaderFields,
} from '../constants/marcLeader';
import {
  applyPresetToMappings,
  BUILTIN_DELIMITED_PRESETS,
} from '../constants/delimitedPresets';
import { MARC_DEDUP_STRATEGY_OPTIONS, MARC_MATCH_BY_OPTIONS } from '../constants/dedupOptions';

describe('MARC21 Workbench Core UI Components', () => {
  it('MarcBreakerView displays occurrence badges (#1/#2), MARC tag tooltip, and converts duplicate 100 -> 700', () => {
    const onSaveEdit = vi.fn();
    const sampleMrk = [
      '=LDR  00400nam a2200145 i 4500',
      '=100  1\\$aFalola, Toyin,$eauthor.',
      '=100  1\\$aHeaton, Matthew M.,',
      '=245  04$aThe Oxford handbook of Nigerian history',
    ].join('\n');

    render(
      <MarcBreakerView
        recordIndex={0}
        mrkText={sampleMrk}
        isManuallyEdited={false}
        onSaveEdit={onSaveEdit}
        onRevertEdit={vi.fn()}
      />,
    );

    expect(screen.getByText('#1')).toBeInTheDocument();
    expect(screen.getByText('#2')).toBeInTheDocument();
    expect(screen.getByTitle(/=245: Title Statement/i)).toBeInTheDocument();

    // Click -> 700 quick fix on duplicate 100 #2, then Apply Changes
    fireEvent.click(screen.getByRole('button', { name: '→ 700' }));
    fireEvent.click(screen.getByRole('button', { name: /Apply Changes/i }));

    expect(onSaveEdit).toHaveBeenCalledTimes(1);
    const savedText = onSaveEdit.mock.calls[0][1] as string;
    expect(savedText).toContain('=700  1\\$aHeaton, Matthew M.,');
  });

  it('MarcAllRecordsView shows Export Matches when globalQuery active and renders Retry on error', () => {
    const onExportMatches = vi.fn();
    const onRetry = vi.fn();

    const { rerender } = render(
      <MarcAllRecordsView
        items={[
          {
            index: 0,
            origIndex: 0,
            title: 'Quantum Mechanics',
            mrk: '=LDR  00100nam a2200049 i 4500\n=245  00$aQuantum Mechanics',
          },
        ]}
        totalRecords={10}
        matchedRecords={2}
        offset={0}
        limit={100}
        globalQuery="Quantum"
        isLoading={false}
        editedIndices={{}}
        onSearchChange={vi.fn()}
        onPageChange={vi.fn()}
        onEditRecord={vi.fn()}
        onSavePageEdits={vi.fn()}
        onExportMatches={onExportMatches}
        outputFormatLabel="MRC"
      />,
    );

    const exportBtn = screen.getByRole('button', { name: /Export 2 Matches \(MRC\)/i });
    fireEvent.click(exportBtn);
    expect(onExportMatches).toHaveBeenCalledWith('Quantum');

    // Error state shows Retry button instead of infinite spinner
    rerender(
      <MarcAllRecordsView
        items={[]}
        totalRecords={10}
        matchedRecords={0}
        offset={0}
        limit={100}
        globalQuery=""
        isLoading={false}
        error="Temporary network failure"
        editedIndices={{}}
        onSearchChange={vi.fn()}
        onPageChange={vi.fn()}
        onEditRecord={vi.fn()}
        onSavePageEdits={vi.fn()}
        onRetry={onRetry}
      />,
    );

    expect(screen.getByText('Temporary network failure')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('CsvEncodingPicker expands guide and switches encoding cleanly', () => {
    const onChange = vi.fn();
    render(
      <CsvEncodingPicker
        idPrefix="test"
        value="utf8"
        onChange={onChange}
        recommendedId="utf8"
        recommendedContext="DSpace"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Which to choose\?/i }));
    fireEvent.click(screen.getByRole('button', { name: /UTF-8 with BOM/i }));
    expect(onChange).toHaveBeenCalledWith('utf8-bom');
  });

  it('MarcBreakerView and MarcAllRecordsView expose 1-click Delete Record callbacks', () => {
    const onDeleteBreaker = vi.fn();
    const onDeleteAll = vi.fn();

    render(
      <MarcBreakerView
        recordIndex={0}
        mrkText={'=LDR  00100nam a2200049 i 4500\n=245  00$aSample Book'}
        isManuallyEdited={false}
        onSaveEdit={vi.fn()}
        onRevertEdit={vi.fn()}
        onDeleteRecord={onDeleteBreaker}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Delete Record/i }));
    expect(onDeleteBreaker).toHaveBeenCalledTimes(1);

    render(
      <MarcAllRecordsView
        items={[
          {
            index: 0,
            origIndex: 7,
            title: 'Sample Book',
            mrk: '=LDR  00100nam a2200049 i 4500\n=245  00$aSample Book',
          },
        ]}
        totalRecords={1}
        matchedRecords={1}
        offset={0}
        limit={100}
        globalQuery=""
        isLoading={false}
        editedIndices={{}}
        onSearchChange={vi.fn()}
        onPageChange={vi.fn()}
        onEditRecord={vi.fn()}
        onSavePageEdits={vi.fn()}
        onDeleteRecord={onDeleteAll}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Delete record #1/i }));
    expect(onDeleteAll).toHaveBeenCalledWith(7, 'Sample Book');
  });

  it('MarcDeleteRecordsSection queues a conditional deleteRecords batch operation', () => {
    const onAddOperation = vi.fn();
    render(
      <MarcDeleteRecordsSection isOpen={true} onToggle={vi.fn()} onAddOperation={onAddOperation} />,
    );

    // Default condition is missingTag with tag 856 -> click Queue Delete Records Rule
    fireEvent.click(screen.getByRole('button', { name: /Queue Delete Records Rule/i }));
    expect(onAddOperation).toHaveBeenCalledTimes(1);
    expect(onAddOperation.mock.calls[0][0]).toMatchObject({
      type: 'deleteRecords',
      condition: 'missingTag',
      tag: '856',
      enabled: true,
    });
  });

  it('MarcPresetsSection supports Library Defaults, step preview, Run/Add modes, and editing custom presets', async () => {
    const onApplyPreset = vi.fn();
    const customDefaults = {
      ...DEFAULT_LIBRARY_DEFAULTS,
      homeBranch: 'IITHLIB',
      location: 'REF',
      printItemType: 'BK',
      ebookItemType: 'EBK',
    };

    render(
      <MarcPresetsSection
        isOpen={true}
        onToggle={vi.fn()}
        operations={[
          { id: 'op1', enabled: true, type: 'normalizeLeader', label: 'Normalize Leader (UTF-8 / 24 chars)' },
        ]}
        libraryDefaults={customDefaults}
        onChangeLibraryDefaults={vi.fn()}
        onApplyPreset={onApplyPreset}
      />,
    );

    // Built-in presets dynamically reflect Library Defaults (IITHLIB / REF, not hardcoded MAIN)
    expect(screen.getByText(/IITHLIB \/ REF \/ BK/i)).toBeInTheDocument();

    // HoverTip still works on built-in preset
    const presetTitle = screen.getByText('eBook Full Cleanup & RDA');
    fireEvent.mouseEnter(presetTitle);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent(/Normalize Leader to 24 chars/i);
    fireEvent.mouseLeave(presetTitle);

    // Expand step-by-step preview inline
    fireEvent.click(screen.getByRole('button', { name: /Preview steps for Print Book Cataloging/i }));
    expect(screen.getByText(/Add Koha 952 \(IITHLIB \/ BK\)/i)).toBeInTheDocument();

    // Test + Add (append) mode vs Run (replace) mode
    const addButtons = screen.getAllByRole('button', { name: /^Add$/i });
    fireEvent.click(addButtons[0]);
    expect(onApplyPreset).toHaveBeenCalledWith(expect.any(Array), 'append');

    // Save a custom preset, then enter Edit mode and Update it
    fireEvent.change(screen.getByPlaceholderText(/Preset name/i), {
      target: { value: 'My IITH Recipe' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(screen.getByText('My IITH Recipe')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Edit preset My IITH Recipe/i }));
    expect(screen.getByRole('button', { name: /Update/i })).toBeInTheDocument();
  });

  it('MarcCopyCatalogModal renders Batch ISBN & Title Search tabs cleanly', () => {
    render(<MarcCopyCatalogModal open={true} onClose={vi.fn()} onLoadFile={vi.fn()} />);

    expect(screen.getByRole('button', { name: /Batch ISBNs/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Title Search \(LoC \/ Harvard \/ OL\)/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Insert sample ISBNs/i }));
    expect(screen.getByLabelText(/Paste ISBN-10 \/ ISBN-13/i)).toHaveValue(
      '9780190050108\n9780262033848\n9781108836128',
    );
  });

  it('PaginationToolbar renders range, advances pages, and jumps to row number', () => {
    const onPageChange = vi.fn();
    const onSearch = vi.fn();
    render(
      <PaginationToolbar
        offset={0}
        limit={50}
        totalCount={3000}
        filteredCount={3000}
        query=""
        onPageChange={onPageChange}
        onSearch={onSearch}
      />,
    );

    expect(screen.getByText(/1–50/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Next page/i }));
    expect(onPageChange).toHaveBeenCalledWith(50);

    const jumpInput = screen.getByLabelText(/Jump to row number/i);
    fireEvent.change(jumpInput, { target: { value: '125' } });
    fireEvent.keyDown(jumpInput, { key: 'Enter' });
    expect(onPageChange).toHaveBeenCalledWith(100);
  });

  it('RowSelectionBar triggers bulk Delete Selected, Clear selection, and Restore All', () => {
    const onDeleteSelected = vi.fn();
    const onClearSelection = vi.fn();
    const onRestoreAll = vi.fn();
    render(
      <RowSelectionBar
        selectedCount={3}
        deletedCount={2}
        totalCount={50}
        onDeleteSelected={onDeleteSelected}
        onClearSelection={onClearSelection}
        onRestoreAll={onRestoreAll}
      />,
    );

    expect(screen.getByText(/3 selected/i)).toBeInTheDocument();
    expect(screen.getByText(/2 deleted/i)).toBeInTheDocument();
    expect(screen.getByText('48')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Delete Selected/i }));
    expect(onDeleteSelected).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Clear selection/i }));
    expect(onClearSelection).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Restore All/i }));
    expect(onRestoreAll).toHaveBeenCalledTimes(1);
  });

  it('DuplicatesInspectorView filters by reason, changes Match By/Strategy, and marks non-recommended duplicates deleted', () => {
    const onChangeMatchBy = vi.fn();
    const onChangeStrategy = vi.fn();
    const onDeleteIndices = vi.fn();
    const onRestoreIndices = vi.fn();
    const onApplyAutoDedup = vi.fn();
    const onInspectRecord = vi.fn();

    render(
      <DuplicatesInspectorView
        groups={[
          {
            groupId: 'isbn:9780201633610',
            reason: 'ISBN (020)',
            key: '9780201633610',
            recommendedKeepIndex: 1,
            items: [
              {
                rowIndex: 0,
                origIndex: 0,
                title: 'Design Patterns',
                identifier: '0201633612',
                year: '1995',
                score: 30,
                filledFields: 5,
                totalFields: 5,
                holdingsCount: 1,
                recommended: false,
              },
              {
                rowIndex: 1,
                origIndex: 1,
                title: 'Design Patterns: Elements of Reusable Object-Oriented Software',
                identifier: '9780201633610',
                year: '1995',
                score: 85,
                filledFields: 14,
                totalFields: 14,
                holdingsCount: 2,
                hasAbstract: true,
                hasCallNo: true,
                hasSubjects: true,
                recommended: true,
              },
            ],
          },
          {
            groupId: 'title:clean code',
            reason: 'Title (245)',
            key: 'clean code',
            recommendedKeepIndex: 4,
            items: [
              {
                rowIndex: 4,
                origIndex: 4,
                title: 'Clean Code',
                score: 60,
                filledFields: 10,
                totalFields: 10,
                recommended: true,
              },
              {
                rowIndex: 5,
                origIndex: 5,
                title: 'Clean Code',
                score: 20,
                filledFields: 4,
                totalFields: 4,
                recommended: false,
              },
            ],
          },
        ]}
        totalDuplicates={2}
        reasons={{ 'ISBN (020)': 1, 'Title (245)': 1 }}
        matchBy="smart"
        matchByOptions={MARC_MATCH_BY_OPTIONS}
        onChangeMatchBy={onChangeMatchBy}
        strategy="merge952"
        strategyOptions={MARC_DEDUP_STRATEGY_OPTIONS}
        onChangeStrategy={onChangeStrategy}
        onApplyAutoDedup={onApplyAutoDedup}
        deletedIndices={new Set()}
        useOrigIndex={true}
        onDeleteIndices={onDeleteIndices}
        onRestoreIndices={onRestoreIndices}
        onInspectRecord={onInspectRecord}
        filename="catalog.mrk"
      />,
    );

    // Shows Recommended Keep badge and holdings badge
    expect(screen.getAllByText(/Recommended Keep/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/2× 952/i)).toBeInTheDocument();

    // Filter by ISBN (020) pill -> hides Clean Code group
    fireEvent.click(screen.getByRole('button', { name: /ISBN \(020\)/i }));
    expect(screen.queryByText('Clean Code')).not.toBeInTheDocument();

    // Click Mark 1 Duplicate Deleted -> marks only non-recommended origIndex 0
    fireEvent.click(screen.getByRole('button', { name: /Mark 1 Duplicate Deleted/i }));
    expect(onDeleteIndices).toHaveBeenCalledWith([0]);

    // Change Match By & Strategy
    fireEvent.change(screen.getByLabelText(/Duplicate match criterion/i), {
      target: { value: '952p' },
    });
    expect(onChangeMatchBy).toHaveBeenCalledWith('952p');

    fireEvent.change(screen.getByLabelText(/Duplicate resolution strategy/i), {
      target: { value: 'merge' },
    });
    expect(onChangeStrategy).toHaveBeenCalledWith('merge');

    // Click Apply Auto-Dedup / Merge
    fireEvent.click(screen.getByRole('button', { name: /Apply Auto-Dedup \/ Merge/i }));
    expect(onApplyAutoDedup).toHaveBeenCalledTimes(1);
  });

  it('DublinCoreQaView filters issues, jumps to row, and deletes flagged rows', () => {
    const onDeleteIndices = vi.fn();
    const onInspectRow = vi.fn();
    render(
      <DublinCoreQaView
        summary={{
          totalActive: 5,
          cleanRows: 3,
          missingTitle: 1,
          missingAuthor: 0,
          invalidYear: 0,
          missingDoi: 1,
          missingAbstract: 0,
          oversizedField: 0,
          retracted: 1,
          totalIssues: 3,
        }}
        issues={[
          {
            rowIndex: 2,
            kind: 'retracted',
            severity: 'error',
            field: 'dc.identifier.doi',
            message: 'Flagged as retracted in CrossRef',
            title: 'Retracted Paper',
          },
          {
            rowIndex: 4,
            kind: 'missingTitle',
            severity: 'error',
            field: 'dc.title',
            message: 'Missing required dc.title',
            title: '(untitled)',
          },
        ]}
        deletedIndices={new Set()}
        onDeleteIndices={onDeleteIndices}
        onRestoreIndices={vi.fn()}
        onInspectRow={onInspectRow}
        filename="scopus.csv"
      />,
    );

    // Filter to Retracted only
    fireEvent.click(screen.getByRole('button', { name: /Retracted/i }));
    expect(screen.queryByText('(untitled)')).not.toBeInTheDocument();

    // Jump to row #3 (rowIndex 2)
    fireEvent.click(screen.getByRole('button', { name: /View/i }));
    expect(onInspectRow).toHaveBeenCalledWith(2);

    // Bulk delete flagged rows
    fireEvent.click(screen.getByRole('button', { name: /Delete 1 Flagged Row/i }));
    expect(onDeleteIndices).toHaveBeenCalledWith([2]);
  });

  it('DublinCoreColumnsView toggles export columns, adds custom constant column, and sets bulk fill', () => {
    const onChangeExcluded = vi.fn();
    const onChangeCustomColumns = vi.fn();
    const onChangeBulkFill = vi.fn();

    render(
      <DublinCoreColumnsView
        allColumns={['id', 'collection', 'dc.title', 'dc.publisher']}
        excludedColumns={new Set()}
        onChangeExcluded={onChangeExcluded}
        customColumns={[]}
        onChangeCustomColumns={onChangeCustomColumns}
        bulkFill={{}}
        onChangeBulkFill={onChangeBulkFill}
      />,
    );

    // Exclude dc.publisher
    fireEvent.click(screen.getByLabelText('dc.publisher'));
    expect(onChangeExcluded).toHaveBeenCalledTimes(1);
    expect((onChangeExcluded.mock.calls[0][0] as Set<string>).has('dc.publisher')).toBe(true);

    // Add custom constant column
    fireEvent.change(screen.getByPlaceholderText(/dc\.contributor\.department/i), {
      target: { value: 'dc.contributor.department' },
    });
    fireEvent.change(screen.getByPlaceholderText(/IIT Hyderabad/i), {
      target: { value: 'CSE' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add Column/i }));
    expect(onChangeCustomColumns).toHaveBeenCalledWith([
      { name: 'dc.contributor.department', value: 'CSE' },
    ]);

    // Apply bulk fill
    fireEvent.change(screen.getByPlaceholderText(/Open Access/i), {
      target: { value: 'IITH Press' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Apply Bulk Fill/i }));
    expect(onChangeBulkFill).toHaveBeenCalledWith({
      'dc.title': { value: 'IITH Press', onlyIfEmpty: true },
    });
  });

  it('DublinCoreDataGrid supports double-click inline cell editing and displays custom columns', () => {
    const onEditCell = vi.fn();
    render(
      <DublinCoreDataGrid
        baseHeader={['id', 'dc.title', 'dc.publisher']}
        rows={[['+', 'Original Title', '']]}
        rowIndices={[0]}
        pageOffset={0}
        collectionHandle=""
        enrichedOverlay={null}
        customColumns={[{ name: 'dc.campus', value: 'IITH' }]}
        bulkFill={{ 'dc.publisher': { value: 'Default Pub', onlyIfEmpty: true } }}
        cellEdits={{}}
        excludedColumns={new Set()}
        deletedIndices={new Set()}
        selectedIndices={new Set()}
        onToggleSelectRow={vi.fn()}
        onSetPageSelection={vi.fn()}
        onToggleDeleteRow={vi.fn()}
        onEditCell={onEditCell}
      />,
    );

    expect(screen.getByText('IITH')).toBeInTheDocument();
    expect(screen.getByText('Default Pub')).toBeInTheDocument();

    // Double-click title cell -> edit -> Enter commits
    const titleCell = screen.getByText('Original Title').closest('td')!;
    fireEvent.doubleClick(titleCell);
    const input = screen.getByDisplayValue('Original Title');
    fireEvent.change(input, { target: { value: 'Updated Title' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onEditCell).toHaveBeenCalledWith(0, 'dc.title', 'Updated Title');
  });

  it('MarcLinksView supports resumable Check Next batch and 1-click Delete Broken Records', () => {
    const onRunAudit = vi.fn();
    const onDeleteBrokenRecords = vi.fn();

    render(
      <MarcLinksView
        linkAudit={{
          summary: {
            totalUniqueUrls: 120,
            checked: 50,
            offset: 0,
            nextOffset: 50,
            hasMore: true,
            ok: 48,
            restricted: 0,
            broken: 2,
          },
          results: [
            {
              url: 'https://example.org/dead',
              state: 'broken',
              status: 404,
              finalUrl: 'https://example.org/dead',
              latencyMs: 120,
              note: 'HTTP 404',
              recordIndices: [3, 9],
              title: 'Dead eBook',
              ind2: '0',
            },
          ],
        }}
        visibleLinks={[
          {
            url: 'https://example.org/dead',
            state: 'broken',
            status: 404,
            finalUrl: 'https://example.org/dead',
            latencyMs: 120,
            note: 'HTTP 404',
            recordIndices: [3, 9],
            title: 'Dead eBook',
            ind2: '0',
          },
        ]}
        brokenLinksOnly={false}
        isCheckingLinks={false}
        onToggleBrokenOnly={vi.fn()}
        onRunAudit={onRunAudit}
        onCancelAudit={vi.fn()}
        onInspectRecord={vi.fn()}
        onDeleteBrokenRecords={onDeleteBrokenRecords}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Check Next/i }));
    expect(onRunAudit).toHaveBeenCalledWith(50, true);

    fireEvent.click(screen.getByRole('button', { name: /Delete 2 Broken/i }));
    expect(onDeleteBrokenRecords).toHaveBeenCalledWith([3, 9]);
  });

  it('applyPresetToMappings applies Koha Accession Register rules onto matching spreadsheet columns', () => {
    const sampleMappings = [
      { sourceColumn: 'Book Title', tag: '', ind1: ' ', ind2: ' ', subfield: '', splitDelimiter: '', enabled: false },
      { sourceColumn: 'Accession No', tag: '', ind1: ' ', ind2: ' ', subfield: '', splitDelimiter: '', enabled: false },
      { sourceColumn: 'Branch', tag: '', ind1: ' ', ind2: ' ', subfield: '', splitDelimiter: '', enabled: false },
    ];
    const kohaPreset = BUILTIN_DELIMITED_PRESETS[0];
    const { next, matchedCount } = applyPresetToMappings(sampleMappings, kohaPreset);
    expect(matchedCount).toBe(3);
    expect(next[0]).toMatchObject({ tag: '245', subfield: 'a', enabled: true });
    expect(next[1]).toMatchObject({ tag: '952', subfield: 'p', enabled: true });
    expect(next[2]).toMatchObject({ tag: '952', subfield: 'a', enabled: true });
  });

  it('MarcKoha952Section supports unpadded barcodes, continue-after-max, extra $z subfield, and live preview', () => {
    const onAddOperation = vi.fn();
    render(
      <MarcKoha952Section
        isOpen={true}
        onToggle={vi.fn()}
        libraryDefaults={DEFAULT_LIBRARY_DEFAULTS}
        holdingsSummary={{
          totalBibs: 10,
          totalItems: 14,
          bibsWith952: 8,
          bibsMissing952: 2,
          multiItemBibs: 3,
          itemsWithBarcode: 12,
          itemsMissingBarcode: 2,
          bibsMissingBarcode: 2,
          duplicateBarcodesCount: 1,
          duplicateBarcodes: [{ barcode: 'IITH-0412', count: 2, recordIndices: [1, 2] }],
          highestBarcode: {
            raw: 'IITH-0412',
            prefix: 'IITH-',
            number: 412,
            padDigits: 4,
            nextNumber: 413,
            suffix: '',
          },
        }}
        totalRecords={10}
        activeRecordIndex={0}
        selectedRecordIndices={[0, 1]}
        onAddOperation={onAddOperation}
      />,
    );

    // Displays bibs vs total items summary
    expect(screen.getByText(/10 Bibs · 14 Items \(952\)/i)).toBeInTheDocument();

    // Click "After IITH-0412 -> 413" to auto-fill sequential barcode engine
    fireEvent.click(screen.getByRole('button', { name: /After IITH-0412 → 413/i }));
    expect(screen.getByText(/\$pIITH-0413/)).toBeInTheDocument();

    // Switch Zero-Pad to None -> removes forced 0000 gap
    fireEvent.change(screen.getByLabelText(/Zero-Pad/i), { target: { value: '0' } });
    expect(screen.getByText(/\$pIITH-413/)).toBeInTheDocument();

    // Add extra $z public note subfield
    fireEvent.change(screen.getByLabelText(/Extra subfield value/i), {
      target: { value: 'Reference Copy' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add extra 952 subfield/i }));
    expect(screen.getByText(/\$zReference Copy/)).toBeInTheDocument();

    // Queue rule
    fireEvent.click(screen.getByRole('button', { name: /Queue Koha 952 Rule/i }));
    expect(onAddOperation).toHaveBeenCalledTimes(1);
    expect(onAddOperation.mock.calls[0][0]).toMatchObject({
      type: 'koha952',
      barcodeMode: 'sequential',
      barcodePrefix: 'IITH-',
      barcodeStart: 413,
      barcodePadDigits: 0,
      extraSubfields: [{ code: 'z', value: 'Reference Copy' }],
    });
  });

  it('MarcHoldingsView displays item register, duplicate alert, and export callbacks', () => {
    const onExport = vi.fn();
    const onInspectBib = vi.fn();
    render(
      <MarcHoldingsView
        data={{
          filter: 'all',
          totalRows: 1,
          offset: 0,
          limit: 100,
          holdingsSummary: {
            totalBibs: 2,
            totalItems: 3,
            bibsWith952: 2,
            bibsMissing952: 0,
            multiItemBibs: 1,
            itemsWithBarcode: 3,
            itemsMissingBarcode: 0,
            bibsMissingBarcode: 0,
            duplicateBarcodesCount: 1,
            duplicateBarcodes: [{ barcode: 'ACC-10', count: 2, recordIndices: [0, 1] }],
            highestBarcode: null,
          },
          rows: [
            {
              bibIndex: 0,
              origIndex: 0,
              itemOccurrence: 1,
              itemsInBib: 2,
              title: 'Clean Code',
              isbn: '9780132350884',
              homeBranch: 'IITH',
              holdingBranch: 'IITH',
              location: 'GEN',
              callNumber: 'QA76.76',
              barcode: 'ACC-10',
              itemType: 'BK',
              collectionCode: 'CS',
              dateAcquired: '2026-12-30',
              source: 'OUP',
              price: '950',
              copyNumber: '1',
              publicNote: 'Core',
              url: '',
              extraSubfields: '',
              isDuplicateBarcode: true,
              isMissingRequired: false,
            },
          ],
        }}
        filter="all"
        query=""
        isLoading={false}
        isExporting={false}
        onChangeFilter={vi.fn()}
        onChangeQuery={vi.fn()}
        onPageChange={vi.fn()}
        onRefresh={vi.fn()}
        onExport={onExport}
        onInspectBib={onInspectBib}
      />,
    );

    expect(screen.getByText('Clean Code')).toBeInTheDocument();
    expect(screen.getByText('ACC-10')).toBeInTheDocument();
    expect(screen.getByText(/duplicate barcode collision/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Export \.xlsx/i }));
    expect(onExport).toHaveBeenCalledWith('xlsx');

    fireEvent.click(screen.getByRole('button', { name: /^Bib$/i }));
    expect(onInspectBib).toHaveBeenCalledWith(0);
  });

  it('P0-9: BUILTIN_DELIMITED_PRESETS map Date Acquired -> 952$d, Co-Author -> 700$a, eBook URL -> 856$u, Subtitle -> 245$b without collisions', () => {
    const sampleMappings = [
      { sourceColumn: 'Date Acquired', tag: '', ind1: ' ', ind2: ' ', subfield: '', splitDelimiter: '', enabled: false },
      { sourceColumn: 'Published Year', tag: '', ind1: ' ', ind2: ' ', subfield: '', splitDelimiter: '', enabled: false },
      { sourceColumn: 'Co-Author', tag: '', ind1: ' ', ind2: ' ', subfield: '', splitDelimiter: '', enabled: false },
      { sourceColumn: 'eBook URL', tag: '', ind1: ' ', ind2: ' ', subfield: '', splitDelimiter: '', enabled: false },
      { sourceColumn: 'Subtitle', tag: '', ind1: ' ', ind2: ' ', subfield: '', splitDelimiter: '', enabled: false },
      { sourceColumn: 'Book Title', tag: '', ind1: ' ', ind2: ' ', subfield: '', splitDelimiter: '', enabled: false },
    ];
    const ebookPreset = BUILTIN_DELIMITED_PRESETS.find((p) => p.id === 'builtin-vendor-ebook')!;
    const { next: eb } = applyPresetToMappings(sampleMappings, ebookPreset);
    expect(eb[1]).toMatchObject({ tag: '264', subfield: 'c', enabled: true });
    expect(eb[2]).toMatchObject({ tag: '700', subfield: 'a', enabled: true });
    expect(eb[3]).toMatchObject({ tag: '856', subfield: 'u', enabled: true });
    expect(eb[4]).toMatchObject({ tag: '245', subfield: 'b', enabled: true });
    expect(eb[5]).toMatchObject({ tag: '245', subfield: 'a', enabled: true });

    const kohaPreset = BUILTIN_DELIMITED_PRESETS.find((p) => p.id === 'builtin-koha-accession')!;
    const { next: ka } = applyPresetToMappings(sampleMappings, kohaPreset);
    expect(ka[0]).toMatchObject({ tag: '952', subfield: 'd', enabled: true });
    expect(ka[1]).toMatchObject({ tag: '264', subfield: 'c', enabled: true });
  });

  it('P0-1: MarcBreakerView parses empty adjacent subfields ($a$e) without swallowing $e and preserves currency $49.99', () => {
    const onSaveEdit = vi.fn();
    const mrk = [
      '=LDR  00200nam a2200085 i 4500',
      '=020  \\\\$a9780190050108$c$49.99',
      '=100  1\\$a$eauthor.',
      '=245  00$aEmpty Subfield Test',
    ].join('\n');

    render(
      <MarcBreakerView
        recordIndex={0}
        mrkText={mrk}
        isManuallyEdited={false}
        onSaveEdit={onSaveEdit}
        onRevertEdit={vi.fn()}
      />,
    );

    expect(screen.getByText('$49.99')).toBeInTheDocument();
    expect(screen.getByText('author.')).toBeInTheDocument();
  });

  it('P1-21: DublinCoreDataGrid does NOT dirty cellEdits when double-clicking and confirming an unchanged value', () => {
    const onEditCell = vi.fn();
    render(
      <DublinCoreDataGrid
        baseHeader={['id', 'dc.title']}
        rows={[['+', 'Unchanged Title']]}
        rowIndices={[0]}
        pageOffset={0}
        collectionHandle=""
        enrichedOverlay={null}
        customColumns={[]}
        bulkFill={{}}
        cellEdits={{}}
        excludedColumns={new Set()}
        deletedIndices={new Set()}
        selectedIndices={new Set()}
        onToggleSelectRow={vi.fn()}
        onSetPageSelection={vi.fn()}
        onToggleDeleteRow={vi.fn()}
        onEditCell={onEditCell}
      />,
    );

    const cell = screen.getByText('Unchanged Title').closest('td')!;
    fireEvent.doubleClick(cell);
    const input = screen.getByDisplayValue('Unchanged Title');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onEditCell).not.toHaveBeenCalled();
  });

  it('P1-22 & P1-23: DublinCoreColumnsView ignores orphaned excludedColumns and blocks reserved or colliding custom column names', () => {
    const onChangeCustomColumns = vi.fn();
    render(
      <DublinCoreColumnsView
        allColumns={['id', 'collection', 'dc.title']}
        excludedColumns={new Set(['orphaned_nonexistent_col'])}
        onChangeExcluded={vi.fn()}
        customColumns={[]}
        onChangeCustomColumns={onChangeCustomColumns}
        bulkFill={{}}
        onChangeBulkFill={vi.fn()}
      />,
    );

    // Orphaned exclusion does NOT trigger Include All
    expect(screen.queryByRole('button', { name: /Include All/i })).not.toBeInTheDocument();

    // Reserved "id" is rejected
    const nameInput = screen.getByPlaceholderText(/dc\.contributor\.department/i);
    fireEvent.change(nameInput, { target: { value: 'id' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Column/i }));
    expect(screen.getByText(/Reserved DSpace column/i)).toBeInTheDocument();
    expect(onChangeCustomColumns).not.toHaveBeenCalled();

    // Case-insensitive collision "DC.TITLE" is rejected
    fireEvent.change(nameInput, { target: { value: 'DC.TITLE' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Column/i }));
    expect(screen.getByText(/already exists in this dataset/i)).toBeInTheDocument();
    expect(onChangeCustomColumns).not.toHaveBeenCalled();
  });

  it('P0-7: DuplicatesInspectorView invokes atomic onKeepOnlyIndex when clicking Keep Only This', () => {
    const onKeepOnlyIndex = vi.fn();
    render(
      <DuplicatesInspectorView
        groups={[
          {
            groupId: 'doi:10.1/x',
            reason: 'DOI',
            key: '10.1/x',
            recommendedKeepIndex: 0,
            items: [
              { rowIndex: 0, title: 'Paper A', score: 90, filledFields: 8, totalFields: 10, recommended: true },
              { rowIndex: 1, title: 'Paper A dup', score: 40, filledFields: 4, totalFields: 10, recommended: false },
            ],
          },
        ]}
        totalDuplicates={1}
        reasons={{ DOI: 1 }}
        matchBy="smart"
        matchByOptions={MARC_MATCH_BY_OPTIONS}
        onChangeMatchBy={vi.fn()}
        strategy="richest"
        strategyOptions={MARC_DEDUP_STRATEGY_OPTIONS}
        onChangeStrategy={vi.fn()}
        deletedIndices={new Set([0])}
        onDeleteIndices={vi.fn()}
        onRestoreIndices={vi.fn()}
        onKeepOnlyIndex={onKeepOnlyIndex}
      />,
    );

    const keepBtn = screen.getByRole('button', { name: /Keep Richest Only/i });
    fireEvent.click(keepBtn);
    expect(onKeepOnlyIndex).toHaveBeenCalledWith(0, [1]);
  });

  it('MarcBreakerView supports drag/keyboard field & subfield reordering and 1-click Sort Tags (001->999)', () => {
    const onSaveEdit = vi.fn();
    const mrk = [
      '=LDR  00200nam a2200085 i 4500',
      '=100  1\\$aFalola, Toyin',
      '=700  1\\$aHeaton, Matthew M.',
      '=245  00$aHistory of Nigeria',
      '=651  \\0$aNigeria',
    ].join('\n');

    render(
      <MarcBreakerView
        recordIndex={0}
        mrkText={mrk}
        isManuallyEdited={false}
        onSaveEdit={onSaveEdit}
        onRevertEdit={vi.fn()}
      />,
    );

    // 700 is out of order before 245 -> Sort Tags button is enabled
    const sortBtn = screen.getByRole('button', { name: /Sort Tags/i });
    expect(sortBtn).not.toBeDisabled();
    fireEvent.click(sortBtn);

    // Now reorder =651 up via keyboard handle (Alt+ArrowUp) before =245
    const drag651 = screen.getByRole('button', { name: /Drag to reorder =651/i });
    fireEvent.keyDown(drag651, { key: 'ArrowUp', altKey: true });

    // Apply and confirm saved order: 100, 651, 245, 700
    fireEvent.click(screen.getByRole('button', { name: /Apply Changes/i }));
    expect(onSaveEdit).toHaveBeenCalledTimes(1);
    const savedLines = (onSaveEdit.mock.calls[0][1] as string).split('\n').map((l) => l.slice(0, 4));
    expect(savedLines).toEqual(['=LDR', '=100', '=651', '=245', '=700']);
  });

  it('DublinCoreColumnsView supports column reordering via handle and MarcQuickFixesSection queues Sort Fields', () => {
    const onReorderColumns = vi.fn();
    render(
      <DublinCoreColumnsView
        allColumns={['id', 'collection', 'dc.title', 'dc.publisher']}
        excludedColumns={new Set()}
        onChangeExcluded={vi.fn()}
        hasCustomOrder={false}
        onReorderColumns={onReorderColumns}
        onResetOrder={vi.fn()}
        customColumns={[]}
        onChangeCustomColumns={vi.fn()}
        bulkFill={{}}
        onChangeBulkFill={vi.fn()}
      />,
    );

    const dragPub = screen.getByRole('button', { name: /Drag to reorder column dc\.publisher/i });
    fireEvent.keyDown(dragPub, { key: 'ArrowUp', altKey: true });
    expect(onReorderColumns).toHaveBeenCalledWith(['id', 'collection', 'dc.publisher', 'dc.title']);

    const onAddOp = vi.fn();
    render(
      <MarcQuickFixesSection
        isOpen={true}
        onToggle={vi.fn()}
        operations={[]}
        onAddOperation={onAddOp}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Sort Fields by Tag/i }));
    expect(onAddOp).toHaveBeenCalledWith(expect.objectContaining({ type: 'sortFields' }));
  });

  it('ScholarlyEnrichPanel reports 0-change runs honestly, hides duplicate download button, and switches to Re-check All', async () => {
    const spy = vi.spyOn(api, 'enrichDublinCoreApi').mockResolvedValueOnce({
      header: ['id', 'dc.title'],
      rows: [
        ['+', 'Row 1 Deleted'],
        ['+', 'Row 2 Active'],
      ],
      modifiedIndices: [],
      startRow: 0,
      endRow: 2,
      hasMore: false,
      totalRows: 2,
      stats: {
        startRow: 0,
        endRow: 2,
        checked: 1,
        skippedDeleted: 1,
        modifiedRows: 0,
        totalRows: 2,
        hasMore: false,
        abstractsAdded: 0,
        keywordsAdded: 0,
        doisFound: 0,
        oaLinksFound: 0,
        doajVerified: 0,
        retractedCount: 0,
      },
      retractions: [],
    });

    const onEnrichedPatches = vi.fn();
    const dummyFile = new File(['TY  - JOUR\nER  -\n'], 'sample_citations.ris', { type: 'text/plain' });

    render(
      <ScholarlyEnrichPanel
        module="citations"
        file={dummyFile}
        totalRows={2}
        collectionHandle=""
        maxAuthors={20}
        deduplicate={false}
        csvEncoding="utf8"
        deletedIndices={[0]}
        onEnrichedPatches={onEnrichedPatches}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Enrich #1–#2/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Checked 1 active row \(1 deleted skipped\) — no new metadata found in Open APIs\./i),
      ).toBeInTheDocument();
    });

    // No fake "Enriched 2/2" banner, no redundant Download button, no non-empty patches pushed
    expect(screen.queryByText(/Enriched 2\/2/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Download/i })).not.toBeInTheDocument();
    expect(onEnrichedPatches).not.toHaveBeenCalled();

    // Button reflects completed check instead of wrapping back to Enrich #1–#2
    expect(screen.getByRole('button', { name: /Re-check All \(1 active\)/i })).toBeInTheDocument();

    spy.mockRestore();
  });

  it('renderMarcLine preserves raw .mrk text while visually spacing subsequent subfields', () => {
    const rawLine = '=336  \\\\$atext$btxt$2rdacontent';
    const { container } = render(<code>{renderMarcLine(rawLine)}</code>);
    expect(container.textContent).toBe(rawLine);
    const subfieldA = screen.getByText('$a');
    const subfieldB = screen.getByText('$b');
    const subfield2 = screen.getByText('$2');
    expect(subfieldA.className).not.toContain('ml-1');
    expect(subfieldB.className).toContain('ml-1');
    expect(subfield2.className).toContain('ml-1');
  });

  it('MarcBreakerView LDR Helper detects legacy MARC-8, applies material preset preserving byte offsets, and saves', () => {
    const onSaveEdit = vi.fn();
    const legacyMrk = [
      '=LDR  00520nam  2200181   4500',
      '=245  00$aSample Legacy Book',
    ].join('\n');

    render(
      <MarcBreakerView
        recordIndex={0}
        mrkText={legacyMrk}
        isManuallyEdited={false}
        onSaveEdit={onSaveEdit}
        onRevertEdit={vi.fn()}
      />,
    );

    // Flags MARC-8 on pos 09 blank
    const helperToggle = screen.getByRole('button', { name: /am · MARC-8!/i });
    fireEvent.click(helperToggle);

    // Apply Thesis / Manuscript (tm) preset -> preserves 00520 & 2200181, upgrades pos 06/07/09/18
    fireEvent.click(screen.getByRole('button', { name: /Thesis \/ Manuscript \(tm\)/i }));
    const ldrInput = screen.getByLabelText(/MARC Leader/i) as HTMLInputElement;
    expect(ldrInput.value).toBe('00520ntm a2200181 i 4500');

    // Verify helper pure functions as well
    const info = parseLeaderFields('00000nmm a2200000 i 4500');
    expect(info.isUtf8).toBe(true);
    expect(info.isPlaceholderLength).toBe(true);
    expect(info.matchedPreset?.id).toBe('computer');
    expect(applyLeaderMaterialPreset('00520nmm  2200181   4500', LDR_MATERIAL_PRESETS[0])).toBe(
      '00520nam a2200181 i 4500',
    );

    fireEvent.click(screen.getByRole('button', { name: /Apply Changes/i }));
    expect(onSaveEdit).toHaveBeenCalledTimes(1);
    expect(onSaveEdit.mock.calls[0][1]).toContain('=LDR  00520ntm a2200181 i 4500');
  });

  it('MarcValidationView switches to Re-check All once all records are checked and shows honest Unpaywall/DOAB label', () => {
    const mockPreview = {
      inputFormat: 'mrk' as const,
      recordCount: 4,
      previewCount: 1,
      warningsCount: 0,
      warnings: [],
      detailedWarnings: [],
      tags: [{ tag: '245', count: 4, label: 'Title Statement' }],
      tagStats: [],
      activeRecordIndex: 0,
      activeRecordMrk: '=LDR  00000nam a2200000 i 4500\n=245  00$aBook',
      recordSummaries: [],
      header: ['LDR', '245$a'],
      labelRow: ['Leader', 'Title'],
      rows: [['00000nam a2200000 i 4500', 'Book']],
      duplicateCount: 0,
    };

    render(
      <MarcValidationView
        preview={mockPreview}
        kohaMode={false}
        isEnriching={false}
        enrichProgress={null}
        enrichCursor={{ full: 4, doab: 0, viaf: 4 }}
        isExportingQa={false}
        isQuickFixQueued={() => false}
        onToggleKohaMode={vi.fn()}
        onEnrichBatch={vi.fn()}
        onResetEnrichCursor={vi.fn()}
        onCancelEnrich={vi.fn()}
        onDownloadQaReport={vi.fn()}
        onInspectRecord={vi.fn()}
        onQuickFix={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /Re-check All \(4\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tag OA \(Unpaywall\/DOAB\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Re-check VIAF/i })).toBeInTheDocument();
  });

  it('MarcFixedFieldsSection queues batch setLeader and set008 rules cleanly', () => {
    const onAddOp = vi.fn();
    render(
      <MarcFixedFieldsSection
        isOpen={true}
        onToggle={vi.fn()}
        totalRecords={50}
        selectedRecordOrigIndices={[0, 2]}
        onAddOperation={onAddOp}
      />,
    );

    // Queue Batch Leader (switch scope to matchType nmm -> nam)
    fireEvent.change(screen.getByLabelText(/Target Records/i), { target: { value: 'matchType' } });
    fireEvent.click(screen.getByRole('button', { name: /Queue Batch Leader Rule/i }));
    expect(onAddOp).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'setLeader',
        targetScope: 'matchType',
        matchTypeCode: 'm',
        matchBibLevel: 'm',
        typeCode: 'a',
        bibLevel: 'm',
        encoding: 'a',
        catalogingForm: 'i',
      }),
    );

    // Switch to 008 Fixed Field tab and queue batch 008 update
    fireEvent.click(screen.getByRole('button', { name: /008 Fixed Field/i }));
    fireEvent.change(screen.getByLabelText(/Pos 35–37 Language/i), { target: { value: 'fixed' } });
    fireEvent.change(screen.getByLabelText(/Language Code/i), { target: { value: 'hin' } });
    fireEvent.click(screen.getByRole('button', { name: /Queue Batch 008 Rule/i }));
    expect(onAddOp).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'set008',
        mode: 'updateExisting',
        countryMode: 'auto',
        formMode: 'auto',
        languageMode: 'fixed',
        languageCode: 'hin',
      }),
    );
  });

  it('MarcBreakerView supports +008 auto-creation, interactive 008 Helper, and Apply LDR to All Records', () => {
    const onSaveEdit = vi.fn();
    const onApplyLeaderToAll = vi.fn();
    const mrkNo008 = [
      '=LDR  00520nam a2200181 i 4500',
      '=245  00$aHandbook of Indian History',
      '=264  \\1$aNew Delhi :$bOUP,$c2025.',
      '=856  40$uhttps://example.org/ebook',
    ].join('\n');

    render(
      <MarcBreakerView
        recordIndex={0}
        mrkText={mrkNo008}
        isManuallyEdited={false}
        onSaveEdit={onSaveEdit}
        onRevertEdit={vi.fn()}
        onApplyLeaderToAll={onApplyLeaderToAll}
      />,
    );

    // Click + 008 pill -> creates valid 40-char 008 (2025, ii , Online, eng) and opens helper
    fireEvent.click(screen.getByRole('button', { name: /^008$/i }));
    const langSelect = screen.getByLabelText(/008 position 35-37 language/i) as HTMLSelectElement;
    expect(langSelect.value).toBe('eng');
    fireEvent.change(langSelect, { target: { value: 'hin' } });

    // Open LDR Helper and click Apply this LDR to All Records
    fireEvent.click(screen.getByRole('button', { name: /am · UTF-8/i }));
    fireEvent.click(screen.getByRole('button', { name: /Apply this LDR to All Records/i }));
    expect(onApplyLeaderToAll).toHaveBeenCalledWith('00520nam a2200181 i 4500');

    // Apply edits and verify exact 40-char 008 with ii , o, hin
    fireEvent.click(screen.getByRole('button', { name: /Apply Changes/i }));
    expect(onSaveEdit).toHaveBeenCalledTimes(1);
    const saved = onSaveEdit.mock.calls[0][1] as string;
    const line008 = saved.split('\n').find((l) => l.startsWith('=008')) || '';
    const val008 = line008.slice(6);
    expect(val008).toHaveLength(40);
    expect(val008.slice(7, 11)).toBe('2025');
    expect(val008.slice(15, 18)).toBe('ii ');
    expect(val008[23]).toBe('o');
    expect(val008.slice(35, 38)).toBe('hin');
  });

  it('GuidePage renders dedicated Leader (=LDR) and 008 Fixed Field guide sections', () => {
    render(<GuidePage onNavigateModule={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /Leader \(=LDR\) Detailed Guide/i }));
    expect(screen.getByText(/MARC21 Leader \(=LDR\) — Complete 24-Character Guide/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /008 Fixed Field Guide/i }));
    expect(screen.getByText(/MARC21 =008 Fixed-Length Data Elements — Complete 40-Character Guide/i)).toBeInTheDocument();
  });

  it('Deep Audit v2: MarcFixedFieldsSection shows untruncated dropdown labels and MarcKoha952Section keeps custom subfield open', () => {
    const onAddOp = vi.fn();
    render(
      <>
        <MarcFixedFieldsSection
          isOpen={true}
          onToggle={vi.fn()}
          totalRecords={10}
          selectedRecordOrigIndices={[]}
          onAddOperation={vi.fn()}
        />
        <MarcKoha952Section
          isOpen={true}
          onToggle={vi.fn()}
          libraryDefaults={DEFAULT_LIBRARY_DEFAULTS}
          totalRecords={10}
          activeRecordIndex={0}
          selectedRecordIndices={[]}
          onAddOperation={onAddOp}
        />
      </>,
    );

    // Untruncated Pos 06 label should include full "Language material" text
    expect(screen.getByRole('option', { name: /a — Language material/i })).toBeInTheDocument();

    // Selecting "Custom subfield code ($…)" in Koha 952 Builder stays selected and lets user type a custom code
    const sfSelect = screen.getByLabelText(/Koha 952 extra subfield preset/i) as HTMLSelectElement;
    fireEvent.change(sfSelect, { target: { value: '__custom__' } });
    expect(sfSelect.value).toBe('__custom__');
    const customInput = screen.getByLabelText(/^Extra subfield code$/i) as HTMLInputElement;
    expect(customInput.value).toBe('');
    fireEvent.change(customInput, { target: { value: 'q' } });
    fireEvent.change(screen.getByLabelText(/^Extra subfield value$/i), {
      target: { value: 'CustomVal' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add extra 952 subfield/i }));
    expect(screen.getByText('CustomVal')).toBeInTheDocument();
  });

  it('Deep Audit v2: DuplicatesInspectorView renders unique Orig # labels for Auto-Dedup dropped rows and DublinCoreQaView uses full flaggedByKind', () => {
    const onDeleteQa = vi.fn();
    render(
      <>
        <DuplicatesInspectorView
          groups={[
            {
              groupId: 'doi:10.1000/dup',
              reason: 'DOI',
              key: '10.1000/dup',
              recommendedKeepIndex: 0,
              items: [
                {
                  rowIndex: 0,
                  origIndex: 0,
                  title: 'Primary Paper',
                  score: 80,
                  filledFields: 10,
                  totalFields: 12,
                  recommended: true,
                },
                {
                  rowIndex: 0,
                  origIndex: 3,
                  droppedByDedup: true,
                  title: 'Merged Duplicate Paper',
                  score: 40,
                  filledFields: 5,
                  totalFields: 12,
                  recommended: false,
                },
              ],
            },
          ]}
          totalDuplicates={1}
          reasons={{ DOI: 1 }}
          matchBy="smart"
          matchByOptions={MARC_MATCH_BY_OPTIONS}
          onChangeMatchBy={vi.fn()}
          strategy="merge"
          strategyOptions={MARC_DEDUP_STRATEGY_OPTIONS}
          onChangeStrategy={vi.fn()}
          autoDedupActive={true}
          deletedIndices={new Set()}
          onDeleteIndices={vi.fn()}
          onRestoreIndices={vi.fn()}
        />
        <DublinCoreQaView
          summary={{
            totalActive: 500,
            cleanRows: 100,
            totalIssues: 400,
            missingTitle: 0,
            missingAuthor: 0,
            invalidYear: 0,
            missingDoi: 400,
            missingAbstract: 0,
            oversizedField: 0,
            retracted: 0,
          }}
          issues={[
            {
              rowIndex: 0,
              severity: 'info',
              kind: 'missingDoi',
              field: 'dc.identifier.doi',
              title: 'First Paper',
              message: 'No DOI present',
            },
          ]}
          flaggedByKind={{ missingDoi: [0, 1, 2, 3, 4] }}
          truncated={true}
          deletedIndices={new Set()}
          onDeleteIndices={onDeleteQa}
          onRestoreIndices={vi.fn()}
          onInspectRow={vi.fn()}
        />
      </>,
    );

    expect(screen.getByText('Orig #4')).toBeInTheDocument();
    expect(screen.getByText(/Merged into Row #1/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Delete 5 Flagged Rows/i }));
    expect(onDeleteQa).toHaveBeenCalledWith([0, 1, 2, 3, 4]);
  });

  it('Deep Audit v2: DublinCoreDataGrid respects cellEdits > bulkFill > customColumns > enrichedOverlay > baseRow precedence', () => {
    render(
      <DublinCoreDataGrid
        baseHeader={['id', 'collection', 'dc.title', 'dc.publisher']}
        rows={[['+', '', 'Base Title', '']]}
        pageOffset={0}
        collectionHandle="123456789/9"
        enrichedOverlay={{
          header: ['id', 'collection', 'dc.title', 'dc.publisher', 'oa_pdf_url'],
          patches: { 0: ['+', '', 'Base Title', 'Enriched Pub', 'https://oa.example/p.pdf'] },
        }}
        customColumns={[{ name: 'dc.department', value: 'CSE' }]}
        bulkFill={{
          'dc.publisher': { value: 'Bulk Pub', onlyIfEmpty: true },
          'dc.department': { value: 'AI Dept', onlyIfEmpty: false },
        }}
        cellEdits={{ 0: { 'dc.title': 'Manually Edited Title' } }}
        excludedColumns={new Set()}
        deletedIndices={new Set()}
        selectedIndices={new Set()}
        onToggleSelectRow={vi.fn()}
        onSetPageSelection={vi.fn()}
        onToggleDeleteRow={vi.fn()}
        onEditCell={vi.fn()}
      />,
    );

    expect(screen.getByText('Manually Edited Title')).toBeInTheDocument();
    // onlyIfEmpty bulkFill should NOT overwrite enriched publisher
    expect(screen.getByText('Enriched Pub')).toBeInTheDocument();
    // non-onlyIfEmpty bulkFill overrides customColumn
    expect(screen.getByText('AI Dept')).toBeInTheDocument();
    expect(screen.getByText('https://oa.example/p.pdf')).toBeInTheDocument();
  });
});
