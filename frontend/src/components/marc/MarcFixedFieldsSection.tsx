import { useState } from 'react';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import {
  LDR_BIB_LEVEL_OPTIONS,
  LDR_CATALOGING_FORM_OPTIONS,
  LDR_ENCODING_LEVEL_OPTIONS,
  LDR_ENCODING_OPTIONS,
  LDR_MATERIAL_PRESETS,
  LDR_RECORD_STATUS_OPTIONS,
  LDR_TYPE_OPTIONS,
} from '../../constants/marcLeader';
import {
  MARC_008_CONFERENCE_OPTIONS,
  MARC_008_LITERARY_FORM_OPTIONS,
  MARC_008_NATURE_OPTIONS,
  MARC_008_PUB_STATUS_OPTIONS,
  MARC_008_SOURCE_OPTIONS,
  MARC_COUNTRY_OPTIONS,
  MARC_LANGUAGE_OPTIONS,
} from '../../constants/marc008';
import type { MarcOperation } from '../../types';
import { generateId } from '../../utils';
import HoverTip from '../HoverTip';

interface MarcFixedFieldsSectionProps {
  isOpen: boolean;
  onToggle: () => void;
  totalRecords?: number;
  selectedRecordOrigIndices?: number[];
  onAddOperation: (op: MarcOperation) => void;
}

const INPUT_CLS =
  'w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400';

const SELECT_CLS =
  'w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400';

export default function MarcFixedFieldsSection({
  isOpen,
  onToggle,
  totalRecords = 0,
  selectedRecordOrigIndices = [],
  onAddOperation,
}: MarcFixedFieldsSectionProps) {
  const [subTab, setSubTab] = useState<'ldr' | '008'>('ldr');

  // Batch Leader (=LDR) state
  const [ldrScope, setLdrScope] = useState<'all' | 'selected' | 'nonUtf8' | 'matchType'>('all');
  const [matchMat, setMatchMat] = useState('mm'); // common fix: nmm -> nam
  const [ldrPresetId, setLdrPresetId] = useState('book');
  const [ldrStatus, setLdrStatus] = useState('keep');
  const [ldrType, setLdrType] = useState('a');
  const [ldrLevel, setLdrLevel] = useState('m');
  const [ldrEncoding, setLdrEncoding] = useState('a');
  const [ldrEncLevel, setLdrEncLevel] = useState('keep');
  const [ldrCatForm, setLdrCatForm] = useState('i');

  // Batch =008 state
  const [f008Mode, setF008Mode] = useState<'updateExisting' | 'missingOnly' | 'rebuildAll'>('updateExisting');
  const [f008Scope, setF008Scope] = useState<'all' | 'selected'>('all');
  const [pubStatus, setPubStatus] = useState('keep');
  const [date1Mode, setDate1Mode] = useState<'keep' | 'auto' | 'fixed'>('keep');
  const [date1Value, setDate1Value] = useState('');
  const [date2Mode, setDate2Mode] = useState<'keep' | 'auto' | 'fixed'>('keep');
  const [date2Value, setDate2Value] = useState('');
  const [countryMode, setCountryMode] = useState<'keep' | 'auto' | 'fixed'>('auto');
  const [countryCode, setCountryCode] = useState('ii ');
  const [formMode, setFormMode] = useState<'keep' | 'auto' | 'o' | ' '>('auto');
  const [languageMode, setLanguageMode] = useState<'keep' | 'auto' | 'fixed'>('keep');
  const [languageCode, setLanguageCode] = useState('eng');
  const [natureOfContents, setNatureOfContents] = useState('keep');
  const [conference, setConference] = useState('keep');
  const [literaryForm, setLiteraryForm] = useState('keep');
  const [catalogingSource, setCatalogingSource] = useState('keep');

  const applyLdrPresetChoice = (presetId: string) => {
    setLdrPresetId(presetId);
    const preset = LDR_MATERIAL_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setLdrType(preset.typeCode);
    setLdrLevel(preset.bibLevel);
    setLdrEncoding('a');
    setLdrCatForm('i');
  };

  const handleQueueLeaderOp = () => {
    if (ldrScope === 'selected' && selectedRecordOrigIndices.length === 0) return;
    const matLabel =
      ldrType !== 'keep' && ldrLevel !== 'keep'
        ? `${ldrType}${ldrLevel}`
        : ldrType !== 'keep'
          ? `type=${ldrType}`
          : ldrLevel !== 'keep'
            ? `lvl=${ldrLevel}`
            : '';
    const parts = [
      matLabel,
      ldrStatus !== 'keep' ? `st=${ldrStatus}` : '',
      ldrEncoding === 'a' ? 'UTF-8' : ldrEncoding === ' ' ? 'MARC-8' : '',
      ldrEncLevel !== 'keep' ? `enc=${ldrEncLevel === ' ' ? 'full' : ldrEncLevel}` : '',
      ldrCatForm === 'i' ? 'RDA' : ldrCatForm === 'a' ? 'AACR2' : ldrCatForm !== 'keep' ? `form=${ldrCatForm}` : '',
    ].filter(Boolean);
    const scopeLabel =
      ldrScope === 'selected'
        ? `${selectedRecordOrigIndices.length} sel`
        : ldrScope === 'nonUtf8'
          ? 'MARC-8 only'
          : ldrScope === 'matchType'
            ? `where ${matchMat}`
            : 'all';

    onAddOperation({
      id: generateId(),
      enabled: true,
      type: 'setLeader',
      targetScope: ldrScope,
      targetOrigIndices: ldrScope === 'selected' ? [...selectedRecordOrigIndices] : undefined,
      matchTypeCode: ldrScope === 'matchType' ? matchMat[0] : undefined,
      matchBibLevel: ldrScope === 'matchType' ? matchMat[1] : undefined,
      status: ldrStatus === 'keep' ? undefined : ldrStatus,
      typeCode: ldrType === 'keep' ? undefined : ldrType,
      bibLevel: ldrLevel === 'keep' ? undefined : ldrLevel,
      encoding: ldrEncoding === 'keep' ? undefined : ldrEncoding,
      encodingLevel: ldrEncLevel === 'keep' ? undefined : ldrEncLevel,
      catalogingForm: ldrCatForm === 'keep' ? undefined : ldrCatForm,
      label: `Set LDR (${parts.join(' · ') || 'normalize'} · ${scopeLabel})`,
    });
  };

  const handleQueue008Op = () => {
    if (f008Scope === 'selected' && selectedRecordOrigIndices.length === 0) return;
    const summaryBits: string[] = [];
    if (countryMode === 'auto') summaryBits.push('country=auto');
    else if (countryMode === 'fixed') summaryBits.push(`country=${countryCode.trim()}`);
    if (formMode === 'auto') summaryBits.push('form=auto');
    else if (formMode === 'o') summaryBits.push('Online');
    else if (formMode === ' ') summaryBits.push('Print');
    if (languageMode === 'fixed') summaryBits.push(`lang=${languageCode}`);
    else if (languageMode === 'auto') summaryBits.push('lang=auto');
    if (pubStatus !== 'keep') summaryBits.push(`st=${pubStatus}`);
    if (date1Mode === 'auto') summaryBits.push('yr=auto');
    else if (date1Mode === 'fixed' && date1Value.trim()) summaryBits.push(`yr=${date1Value.trim()}`);
    if (date2Mode === 'auto') summaryBits.push('d2=auto');
    else if (date2Mode === 'fixed' && date2Value.trim()) summaryBits.push(`d2=${date2Value.trim()}`);
    if (natureOfContents !== 'keep' && natureOfContents !== 'clear') {
      summaryBits.push(`cont=${natureOfContents}`);
    } else if (natureOfContents === 'clear') {
      summaryBits.push('cont=clear');
    }
    if (conference !== 'keep') summaryBits.push(`conf=${conference}`);
    if (literaryForm !== 'keep') summaryBits.push(`lit=${literaryForm}`);
    if (catalogingSource !== 'keep') summaryBits.push(`src=${catalogingSource === ' ' ? 'nat' : catalogingSource}`);
    const modeShort =
      f008Mode === 'missingOnly' ? 'missing' : f008Mode === 'rebuildAll' ? 'rebuild' : 'update';
    const scopeShort =
      f008Scope === 'selected' ? `${selectedRecordOrigIndices.length} sel` : 'all';

    onAddOperation({
      id: generateId(),
      enabled: true,
      type: 'set008',
      mode: f008Mode,
      targetScope: f008Scope,
      targetOrigIndices: f008Scope === 'selected' ? [...selectedRecordOrigIndices] : undefined,
      pubStatus,
      date1Mode,
      date1Value: date1Mode === 'fixed' ? date1Value.trim() : undefined,
      date2Mode,
      date2Value: date2Mode === 'fixed' ? date2Value.trim() : undefined,
      countryMode,
      countryCode: countryMode === 'fixed' ? countryCode : undefined,
      formMode,
      languageMode,
      languageCode: languageMode === 'fixed' ? languageCode : undefined,
      natureOfContents,
      conference,
      literaryForm,
      catalogingSource,
      label: `Set 008 [${modeShort}] (${summaryBits.join(', ') || 'defaults'} · ${scopeShort})`,
    });
  };

  const previewLdrString = (() => {
    const s = ldrStatus === 'keep' ? '*' : ldrStatus;
    const t = ldrType === 'keep' ? '*' : ldrType;
    const b = ldrLevel === 'keep' ? '*' : ldrLevel;
    const e = ldrEncoding === 'keep' ? '*' : ldrEncoding;
    const el = ldrEncLevel === 'keep' ? '*' : ldrEncLevel;
    const cf = ldrCatForm === 'keep' ? '*' : ldrCatForm;
    return `00000${s}${t}${b} ${e}2200000${el}${cf} 4500`;
  })();

  const hasAny008Change =
    f008Mode !== 'updateExisting' ||
    pubStatus !== 'keep' ||
    date1Mode !== 'keep' ||
    date2Mode !== 'keep' ||
    countryMode !== 'keep' ||
    formMode !== 'keep' ||
    languageMode !== 'keep' ||
    natureOfContents !== 'keep' ||
    conference !== 'keep' ||
    literaryForm !== 'keep' ||
    catalogingSource !== 'keep';

  return (
    <div>
      <HoverTip
        side="left"
        block
        heading="Batch Leader (=LDR) & 008 Fixed Fields"
        text="Apply MARC21 Leader presets (Book/eBook nam, Journal nas, Thesis ntm, Dataset nmm, Video ngm) or batch-update 40-char =008 fields (Year, Country, Online/Print, Language) across ALL or selected records at once."
      >
        <button
          type="button"
          onClick={onToggle}
          className="w-full px-3 py-2 flex items-center justify-between font-medium text-zinc-800 dark:text-zinc-200 hover:bg-[#F3F3F3] dark:hover:bg-[#1E222A] cursor-pointer"
        >
          <span>Leader (LDR) &amp; 008 Batch</span>
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
          )}
        </button>
      </HoverTip>

      {isOpen && (
        <div className="px-3 pb-3 pt-1 flex flex-col gap-2">
          {/* Sub-mode switcher */}
          <div className="grid grid-cols-2 rounded border border-[#CECECE] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 gap-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setSubTab('ldr')}
              className={`py-1 rounded font-mono cursor-pointer ${
                subTab === 'ldr'
                  ? 'bg-white dark:bg-[#252A33] text-[#0F4C81] dark:text-blue-300 font-semibold'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Leader (=LDR)
            </button>
            <button
              type="button"
              onClick={() => setSubTab('008')}
              className={`py-1 rounded font-mono cursor-pointer ${
                subTab === '008'
                  ? 'bg-white dark:bg-[#252A33] text-[#0F4C81] dark:text-blue-300 font-semibold'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              008 Fixed Field
            </button>
          </div>

          {subTab === 'ldr' ? (
            <div className="flex flex-col gap-2">
              <div>
                <label htmlFor="batch-ldr-scope" className="block text-[11px] text-zinc-500 mb-0.5">
                  Target Records
                </label>
                <select
                  id="batch-ldr-scope"
                  value={ldrScope}
                  onChange={(e) =>
                    setLdrScope(e.target.value as 'all' | 'selected' | 'nonUtf8' | 'matchType')
                  }
                  className={SELECT_CLS}
                >
                  <option value="all">All records ({totalRecords.toLocaleString()})</option>
                  <option value="selected">
                    Selected records ({selectedRecordOrigIndices.length} checked)
                  </option>
                  <option value="nonUtf8">Only legacy MARC-8 (pos 09 ≠ a)</option>
                  <option value="matchType">Only matching type (e.g. nmm → nam)</option>
                </select>
              </div>

              {ldrScope === 'matchType' && (
                <div>
                  <label htmlFor="batch-ldr-match" className="block text-[11px] text-zinc-500 mb-0.5">
                    Replace records currently having Pos 06+07:
                  </label>
                  <select
                    id="batch-ldr-match"
                    value={matchMat}
                    onChange={(e) => setMatchMat(e.target.value)}
                    className={SELECT_CLS}
                  >
                    {LDR_MATERIAL_PRESETS.map((p) => (
                      <option key={p.id} value={`${p.typeCode}${p.bibLevel}`}>
                        {p.typeCode}
                        {p.bibLevel} — {p.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="batch-ldr-preset" className="block text-[11px] text-zinc-500 mb-0.5">
                  1-Click Material Preset
                </label>
                <select
                  id="batch-ldr-preset"
                  value={ldrPresetId}
                  onChange={(e) => applyLdrPresetChoice(e.target.value)}
                  className={SELECT_CLS}
                >
                  <option value="">Custom position edits…</option>
                  {LDR_MATERIAL_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.shortLabel} — {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label htmlFor="batch-ldr-type" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 06 Type
                  </label>
                  <select
                    id="batch-ldr-type"
                    value={ldrType}
                    onChange={(e) => {
                      setLdrType(e.target.value);
                      setLdrPresetId('');
                    }}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    {LDR_TYPE_OPTIONS.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="batch-ldr-lvl" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 07 Bib Level
                  </label>
                  <select
                    id="batch-ldr-lvl"
                    value={ldrLevel}
                    onChange={(e) => {
                      setLdrLevel(e.target.value);
                      setLdrPresetId('');
                    }}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    {LDR_BIB_LEVEL_OPTIONS.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="batch-ldr-enc" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 09 Encoding
                  </label>
                  <select
                    id="batch-ldr-enc"
                    value={ldrEncoding}
                    onChange={(e) => setLdrEncoding(e.target.value)}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    {LDR_ENCODING_OPTIONS.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.code === 'a' ? 'a — UTF-8' : 'blank — MARC-8'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="batch-ldr-cat" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 18 Rules
                  </label>
                  <select
                    id="batch-ldr-cat"
                    value={ldrCatForm}
                    onChange={(e) => setLdrCatForm(e.target.value)}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    {LDR_CATALOGING_FORM_OPTIONS.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="batch-ldr-status" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 05 Status
                  </label>
                  <select
                    id="batch-ldr-status"
                    value={ldrStatus}
                    onChange={(e) => setLdrStatus(e.target.value)}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    {LDR_RECORD_STATUS_OPTIONS.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="batch-ldr-enclvl" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 17 Enc Level
                  </label>
                  <select
                    id="batch-ldr-enclvl"
                    value={ldrEncLevel}
                    onChange={(e) => setLdrEncLevel(e.target.value)}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    {LDR_ENCODING_LEVEL_OPTIONS.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="px-2 py-1 rounded bg-[#F4F8FC] dark:bg-[#131C28] border border-[#DDE6F0] dark:border-[#242C38] font-mono text-[11px] text-[#0F4C81] dark:text-blue-300">
                =LDR  {previewLdrString}
                <div className="font-sans text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Preserves each record&rsquo;s own byte offsets (00–04 &amp; 12–16).
                </div>
              </div>

              <button
                type="button"
                disabled={ldrScope === 'selected' && selectedRecordOrigIndices.length === 0}
                onClick={handleQueueLeaderOp}
                className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black dark:hover:bg-blue-500 disabled:opacity-45 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Queue Batch Leader Rule</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label htmlFor="batch-008-mode" className="block text-[11px] text-zinc-500 mb-0.5">
                    Action Mode
                  </label>
                  <select
                    id="batch-008-mode"
                    value={f008Mode}
                    onChange={(e) =>
                      setF008Mode(e.target.value as 'updateExisting' | 'missingOnly' | 'rebuildAll')
                    }
                    className={SELECT_CLS}
                  >
                    <option value="updateExisting">Update chosen pos</option>
                    <option value="missingOnly">Only missing/short</option>
                    <option value="rebuildAll">Rebuild fresh 008</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="batch-008-scope" className="block text-[11px] text-zinc-500 mb-0.5">
                    Target Scope
                  </label>
                  <select
                    id="batch-008-scope"
                    value={f008Scope}
                    onChange={(e) => setF008Scope(e.target.value as 'all' | 'selected')}
                    className={SELECT_CLS}
                  >
                    <option value="all">All ({totalRecords.toLocaleString()})</option>
                    <option value="selected">Selected ({selectedRecordOrigIndices.length})</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label htmlFor="batch-008-country" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 15–17 Country
                  </label>
                  <select
                    id="batch-008-country"
                    value={countryMode}
                    onChange={(e) => setCountryMode(e.target.value as 'keep' | 'auto' | 'fixed')}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    <option value="auto">Auto from 264$a</option>
                    <option value="fixed">Set specific…</option>
                  </select>
                </div>

                {countryMode === 'fixed' ? (
                  <div>
                    <label htmlFor="batch-008-ccode" className="block text-[11px] text-zinc-500 mb-0.5">
                      Country Code
                    </label>
                    <select
                      id="batch-008-ccode"
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value)}
                      className={SELECT_CLS}
                    >
                      {MARC_COUNTRY_OPTIONS.map((o) => (
                        <option key={o.code} value={o.code}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label htmlFor="batch-008-form" className="block text-[11px] text-zinc-500 mb-0.5">
                      Pos 23 Form
                    </label>
                    <select
                      id="batch-008-form"
                      value={formMode}
                      onChange={(e) => setFormMode(e.target.value as 'keep' | 'auto' | 'o' | ' ')}
                      className={SELECT_CLS}
                    >
                      <option value="keep">Keep existing</option>
                      <option value="auto">Auto (856→Online)</option>
                      <option value="o">o — Online / eBook</option>
                      <option value=" ">blank — Print</option>
                    </select>
                  </div>
                )}

                {countryMode === 'fixed' && (
                  <div>
                    <label htmlFor="batch-008-form-2" className="block text-[11px] text-zinc-500 mb-0.5">
                      Pos 23 Form
                    </label>
                    <select
                      id="batch-008-form-2"
                      value={formMode}
                      onChange={(e) => setFormMode(e.target.value as 'keep' | 'auto' | 'o' | ' ')}
                      className={SELECT_CLS}
                    >
                      <option value="keep">Keep existing</option>
                      <option value="auto">Auto (856→Online)</option>
                      <option value="o">o — Online / eBook</option>
                      <option value=" ">blank — Print</option>
                    </select>
                  </div>
                )}

                <div>
                  <label htmlFor="batch-008-lang" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 35–37 Language
                  </label>
                  <select
                    id="batch-008-lang"
                    value={languageMode}
                    onChange={(e) => setLanguageMode(e.target.value as 'keep' | 'auto' | 'fixed')}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    <option value="auto">Auto (041$a / eng)</option>
                    <option value="fixed">Set specific…</option>
                  </select>
                </div>

                {languageMode === 'fixed' && (
                  <div>
                    <label htmlFor="batch-008-lcode" className="block text-[11px] text-zinc-500 mb-0.5">
                      Language Code
                    </label>
                    <select
                      id="batch-008-lcode"
                      value={languageCode}
                      onChange={(e) => setLanguageCode(e.target.value)}
                      className={SELECT_CLS}
                    >
                      {MARC_LANGUAGE_OPTIONS.map((o) => (
                        <option key={o.code} value={o.code}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label htmlFor="batch-008-d1" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 07–10 Date 1
                  </label>
                  <select
                    id="batch-008-d1"
                    value={date1Mode}
                    onChange={(e) => setDate1Mode(e.target.value as 'keep' | 'auto' | 'fixed')}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    <option value="auto">Auto from 264$c</option>
                    <option value="fixed">Fixed year…</option>
                  </select>
                </div>

                {date1Mode === 'fixed' && (
                  <div>
                    <label htmlFor="batch-008-d1v" className="block text-[11px] text-zinc-500 mb-0.5">
                      Year (YYYY)
                    </label>
                    <input
                      id="batch-008-d1v"
                      type="text"
                      maxLength={4}
                      value={date1Value}
                      onChange={(e) => setDate1Value(e.target.value.replace(/[^0-9u]/gi, ''))}
                      placeholder="2025"
                      className={INPUT_CLS}
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="batch-008-pub" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 06 Pub Status
                  </label>
                  <select
                    id="batch-008-pub"
                    value={pubStatus}
                    onChange={(e) => setPubStatus(e.target.value)}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    <option value="auto">Auto (LDR/Year)</option>
                    {MARC_008_PUB_STATUS_OPTIONS.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="batch-008-d2" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 11–14 Date 2
                  </label>
                  <select
                    id="batch-008-d2"
                    value={date2Mode}
                    onChange={(e) => setDate2Mode(e.target.value as 'keep' | 'auto' | 'fixed')}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    <option value="auto">Auto (9999 serial)</option>
                    <option value="fixed">Fixed…</option>
                  </select>
                </div>

                {date2Mode === 'fixed' && (
                  <div>
                    <label htmlFor="batch-008-d2v" className="block text-[11px] text-zinc-500 mb-0.5">
                      Date 2 (4 chars)
                    </label>
                    <input
                      id="batch-008-d2v"
                      type="text"
                      maxLength={4}
                      value={date2Value}
                      onChange={(e) => setDate2Value(e.target.value.replace(/[^0-9u ]/gi, ''))}
                      placeholder="9999"
                      className={INPUT_CLS}
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="batch-008-nat" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 24 Contents
                  </label>
                  <select
                    id="batch-008-nat"
                    value={natureOfContents}
                    onChange={(e) => setNatureOfContents(e.target.value)}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    <option value="clear">Clear (blank)</option>
                    {MARC_008_NATURE_OPTIONS.filter((o) => o.code !== ' ').map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="batch-008-conf" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 29 Conference
                  </label>
                  <select
                    id="batch-008-conf"
                    value={conference}
                    onChange={(e) => setConference(e.target.value)}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    {MARC_008_CONFERENCE_OPTIONS.filter((o) => o.code !== ' ').map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="batch-008-lit" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 33 Fiction
                  </label>
                  <select
                    id="batch-008-lit"
                    value={literaryForm}
                    onChange={(e) => setLiteraryForm(e.target.value)}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    {MARC_008_LITERARY_FORM_OPTIONS.filter((o) => o.code !== ' ').map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="batch-008-src" className="block text-[11px] text-zinc-500 mb-0.5">
                    Pos 39 Source
                  </label>
                  <select
                    id="batch-008-src"
                    value={catalogingSource}
                    onChange={(e) => setCatalogingSource(e.target.value)}
                    className={SELECT_CLS}
                  >
                    <option value="keep">Keep existing</option>
                    {MARC_008_SOURCE_OPTIONS.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="button"
                disabled={
                  !hasAny008Change ||
                  (f008Scope === 'selected' && selectedRecordOrigIndices.length === 0)
                }
                onClick={handleQueue008Op}
                className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black dark:hover:bg-blue-500 disabled:opacity-45 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Queue Batch 008 Rule</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
