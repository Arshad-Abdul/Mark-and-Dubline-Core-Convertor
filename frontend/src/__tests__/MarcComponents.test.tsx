import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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
});
