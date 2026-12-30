import { render, screen, fireEvent } from '@testing-library/react';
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
});
