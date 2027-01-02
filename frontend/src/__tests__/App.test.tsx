import { render, screen, fireEvent, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

describe('App Shell — Tab Order, Purpose Lines, Accessibility & History', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          limits: {
            maxFileSizeMb: 50,
            maxRecords: 50000,
            maxXlsxRecords: 20000,
            maxBatchFiles: 25,
            maxBatchTotalMb: 150,
          },
        }),
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the 5 workspaces in exact order with Catalog -> Book CSV hidden', () => {
    render(<App />);
    const tabs = screen.getAllByRole('tab');
    const labels = tabs.map((t) => t.id);
    expect(labels).toEqual([
      'tab-marc',
      'tab-scopus',
      'tab-wos',
      'tab-delimited',
      'tab-citations',
    ]);
    expect(screen.queryByText(/Catalog → Book CSV/i)).not.toBeInTheDocument();
  });

  it('displays plain-English single-line purpose once per module and supports ArrowRight navigation', () => {
    render(<App />);

    // MARC21 Workbench active by default
    expect(
      screen.getByText(/View, edit, check for errors, and convert library catalog files/i),
    ).toBeInTheDocument();

    // ArrowRight moves focus & selection from MARC21 -> Scopus
    const marcTab = document.getElementById('tab-marc')!;
    fireEvent.keyDown(marcTab, { key: 'ArrowRight' });
    expect(document.getElementById('tab-scopus')).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByText(/Convert one or multiple Scopus exports/i),
    ).toBeInTheDocument();

    // Click BibTeX / RIS tab at the end
    fireEvent.click(document.getElementById('tab-citations')!);
    expect(document.getElementById('tab-citations')).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByText(/Convert reference files \(\.bib, \.ris\) from Zotero/i),
    ).toBeInTheDocument();
  });

  it('opens accessible History drawer (aria-modal) and closes on Escape', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /History/i }));
    const dialog = screen.getByRole('dialog', { name: /Recent conversions/i });
    expect(dialog).toHaveAttribute('aria-modal', 'true');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /Recent conversions/i })).not.toBeInTheDocument();
  });

  it('opens Guide & MARC21 Reference page with section navigation, dropdowns, tag search, and module launcher', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Guide/i }));
    expect(await screen.findByText(/Recommended Format for Bulk Upload/i)).toBeInTheDocument();
    expect(screen.getByText(/User Guide & MARC21 Reference/i)).toBeInTheDocument();

    // Navigate to Important for Koha and verify accordions start collapsed
    fireEvent.click(screen.getByRole('button', { name: /Important for Koha/i }));
    const kohaBtn = screen.getByRole('button', { name: /Best Format for Koha Bulk Upload/i });
    expect(kohaBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(kohaBtn);
    expect(kohaBtn).toHaveAttribute('aria-expanded', 'true');

    // Navigate to Important for DSpace
    fireEvent.click(screen.getByRole('button', { name: /Important for DSpace/i }));
    expect(screen.getByText(/Best Format for DSpace Bulk Import/i)).toBeInTheDocument();

    // Navigate to Important for MARC21 & File Formats and filter file types by Citation
    fireEvent.click(screen.getByRole('button', { name: /Important for MARC21 & File Formats/i }));
    fireEvent.change(screen.getByLabelText(/Filter file types by category/i), {
      target: { value: 'Citation' },
    });
    expect(screen.getAllByText('.bib').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('.ris').length).toBeGreaterThanOrEqual(1);

    // Navigate to MARC21 Tag Reference section and filter for 952
    fireEvent.click(screen.getByRole('button', { name: /MARC21 Tag Reference/i }));
    fireEvent.change(screen.getByLabelText(/Filter MARC tags/i), { target: { value: '952' } });
    expect(screen.getByText(/Koha Holdings \/ Item Data/i)).toBeInTheDocument();
    expect(screen.getByText(/Barcode \/ Accession Number/i)).toBeInTheDocument();

    // Navigate to FAQs & Troubleshooting (Open APIs removed)
    fireEvent.click(screen.getByRole('button', { name: /FAQs & Troubleshooting/i }));
    expect(screen.getByText(/Frequently Asked Questions & Troubleshooting/i)).toBeInTheDocument();

    // Use Quick Launch Module dropdown to jump directly to BibTeX / RIS workspace
    fireEvent.change(screen.getByLabelText(/Launch a workspace module/i), {
      target: { value: 'citations' },
    });
    expect(document.getElementById('tab-citations')).toHaveAttribute('aria-selected', 'true');
  });

  it('survives corrupt localStorage history entries without crashing History drawer', () => {
    localStorage.setItem(
      'marc-convertor-history-v2',
      JSON.stringify([{ id: 'bad-1', filename: 'broken.mrc' }, null, 'junk']),
    );
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /History/i }));
    const dialog = screen.getByRole('dialog', { name: /Recent conversions/i });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText('broken.mrc')).toBeInTheDocument();
    expect(within(dialog).getByText(/^0 records$/i)).toBeInTheDocument();
  });
});
