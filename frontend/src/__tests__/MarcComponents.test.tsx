import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import MarcBreakerView from '../components/MarcBreakerView';
import MarcAllRecordsView from '../components/MarcAllRecordsView';
import CsvEncodingPicker from '../components/CsvEncodingPicker';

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
});
