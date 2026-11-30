import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Sliders,
  RefreshCw,
  History,
} from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import StatusBadge from '../../components/common/StatusBadge';
import EmptyState from '../../components/common/EmptyState';
import { billingApi } from '../../api/billingApi';
import BillingNavTabs, { formatINR, formatShortDate, sanitizeNumericInput } from './components/BillingNavTabs';

const MAPPING_FIELDS = [
  { key: 'productName', label: 'Product Name / Particulars' },
  { key: 'description', label: 'Description' },
  { key: 'catalogueNumber', label: 'Catalogue / Part No.' },
  { key: 'brandName', label: 'Brand / Make' },
  { key: 'categoryName', label: 'Category' },
  { key: 'hsnCode', label: 'HSN Code' },
  { key: 'unit', label: 'Unit (UOM)' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'listPrice', label: 'List Price / Rate Each' },
  { key: 'discountRaw', label: 'Discount %' },
  { key: 'excelNetRate', label: 'Excel Net Rate' },
  { key: 'excelTotal', label: 'Excel Total' },
  { key: 'cableChargeRaw', label: 'Cable Addl. Charge %' },
  { key: 'frameSize', label: 'Motor Frame Size' },
  { key: 'hp', label: 'HP / kW Rating' },
  { key: 'gstPercentage', label: 'GST %' },
];

const BillingExcelImportPage = () => {
  const [selectedFile, setSelectedFile] = useState(null);
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().split('T')[0]);
  const [preview, setPreview] = useState(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [sheetConfigs, setSheetConfigs] = useState({});
  const [selectedSheets, setSelectedSheets] = useState({});
  const [showColumnMapper, setShowColumnMapper] = useState(false);
  const [ambiguousConfirmed, setAmbiguousConfirmed] = useState(false);

  const [analysing, setAnalysing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');

  const fetchHistory = useCallback(async () => {
    try {
      const res = await billingApi.getExcelImportHistory();
      setHistory(res.data || []);
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const handleAnalyseFile = async (fileToUse = selectedFile, customConfigs = sheetConfigs) => {
    if (!fileToUse) {
      setError('Please select an Excel workbook (.xlsx, .xls, or .csv).');
      return;
    }
    setAnalysing(true);
    setError('');
    setCommitResult(null);
    try {
      const res = await billingApi.previewExcel(fileToUse, customConfigs);
      const data = res.data;
      setPreview(data);

      // Initialize per-sheet config & selection state preserving user overrides
      const nextSel = {};
      const nextCfg = { ...customConfigs };
      (data.worksheets || []).forEach((ws) => {
        nextSel[ws.worksheetName] = !ws.isEmpty && (ws.summary?.productRows || 0) > 0;
        if (!nextCfg[ws.worksheetName]) {
          nextCfg[ws.worksheetName] = {
            pricingRuleType: ws.pricingRuleType || 'STANDARD',
            discountFormat: ws.discountFormat || 'AUTO',
            defaultGstPercentage: 18,
            defaultBrand: ws.detectedProfile?.defaultBrand || '',
            cableAdditionalChargePct: 0,
            motorFrameDiscounts: [],
            priceListName: `${data.fileName.replace(/\.[^.]+$/, '')} - ${ws.worksheetName}`,
            headerRowIndex: ws.headerRowIndex ?? 0,
            columnMapping: ws.columnMapping || {},
          };
        }
      });
      setSelectedSheets(nextSel);
      setSheetConfigs(nextCfg);
      setActiveSheetIdx(0);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to parse Excel workbook');
    } finally {
      setAnalysing(false);
    }
  };

  const activeSheet = preview?.worksheets?.[activeSheetIdx] || null;

  const updateSheetConfig = (sheetName, patch) => {
    setSheetConfigs((prev) => ({
      ...prev,
      [sheetName]: {
        ...(prev[sheetName] || {}),
        ...patch,
      },
    }));
  };

  const updateRowField = (sheetIdx, rowIndex, patch) => {
    setPreview((prev) => {
      if (!prev) return prev;
      const worksheets = prev.worksheets.map((ws, idx) => {
        if (idx !== sheetIdx) return ws;
        const rows = ws.rows.map((r, rIdx) => (rIdx === rowIndex ? { ...r, ...patch } : r));
        return { ...ws, rows };
      });
      return { ...prev, worksheets };
    });
  };

  const setBulkDuplicateAction = (sheetIdx, action) => {
    setPreview((prev) => {
      if (!prev) return prev;
      const worksheets = prev.worksheets.map((ws, idx) => {
        if (idx !== sheetIdx) return ws;
        const rows = ws.rows.map((r) =>
          r.rowType === 'PRODUCT' && r.duplicateMatch
            ? { ...r, duplicateResolution: action }
            : r
        );
        return { ...ws, rows };
      });
      return { ...prev, worksheets };
    });
  };

  const totalAmbiguousSelected = useMemo(() => {
    if (!preview) return 0;
    let count = 0;
    preview.worksheets.forEach((ws) => {
      if (!selectedSheets[ws.worksheetName]) return;
      ws.rows.forEach((r) => {
        if (r.rowType === 'PRODUCT' && r.includeInImport && r.ambiguousDiscount) count++;
      });
    });
    return count;
  }, [preview, selectedSheets]);

  const handleCommitImport = async () => {
    if (!preview) return;
    if (totalAmbiguousSelected > 0 && !ambiguousConfirmed) {
      setError('Please confirm the ambiguous discount format warning before committing the import.');
      return;
    }

    setCommitting(true);
    setError('');
    try {
      const worksheetsPayload = preview.worksheets.map((ws) => {
        const cfg = sheetConfigs[ws.worksheetName] || {};
        return {
          worksheetName: ws.worksheetName,
          selected: Boolean(selectedSheets[ws.worksheetName]),
          pricingRuleType: cfg.pricingRuleType || ws.pricingRuleType,
          discountFormat: cfg.discountFormat || ws.discountFormat,
          defaultBrand: cfg.defaultBrand ?? ws.detectedProfile?.defaultBrand,
          defaultGstPercentage: Number(cfg.defaultGstPercentage ?? 18),
          cableAdditionalChargePct: Number(cfg.cableAdditionalChargePct ?? 0),
          motorFrameDiscounts: cfg.motorFrameDiscounts || [],
          priceListName: cfg.priceListName || `${preview.fileName.replace(/\.[^.]+$/, '')} - ${ws.worksheetName}`,
          pricingConfig: {
            discountFormat: cfg.discountFormat || 'AUTO',
            cableAdditionalChargePct: Number(cfg.cableAdditionalChargePct ?? 0),
            motorFrameDiscounts: cfg.motorFrameDiscounts || [],
            defaultGstPercentage: Number(cfg.defaultGstPercentage ?? 18),
          },
          rows: ws.rows,
        };
      });

      const res = await billingApi.commitExcelImport({
        fileName: preview.fileName,
        fileSize: selectedFile?.size || 0,
        effectiveDate,
        ambiguousRulesConfirmed: ambiguousConfirmed,
        worksheets: worksheetsPayload,
      });
      setCommitResult(res.data);
      fetchHistory();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to commit Excel import');
    } finally {
      setCommitting(false);
    }
  };

  const duplicateRowsInActive = useMemo(
    () => (activeSheet?.rows || []).filter((r) => r.rowType === 'PRODUCT' && r.duplicateMatch),
    [activeSheet]
  );

  return (
    <div className="erp-fade-in pb-4">
      <PageHeader
        title="Excel Import Center"
        subtitle="Multi-worksheet product & price list extractor with configurable BOM, Cable, Motor & HP pricing rules"
        breadcrumbs={[{ label: 'Billing' }, { label: 'Excel Import Center' }]}
      />

      <BillingNavTabs />

      {error && <div className="alert alert-danger small py-2 mb-3">{error}</div>}

      {commitResult && (
        <div className="alert alert-success py-3 mb-4 border-0 shadow-xs">
          <div className="fw-bold d-flex align-items-center gap-2 mb-1">
            <CheckCircle2 size={18} /> Import Completed — {commitResult.importCode} ({commitResult.status})
          </div>
          <div className="small">
            Created: <strong>{commitResult.importedCount}</strong> •
            Updated Prices: <strong>{commitResult.updatedCount}</strong> •
            New Variants: <strong>{commitResult.variantCount}</strong> •
            Skipped: <strong>{commitResult.skippedCount}</strong> •
            Failed: <strong>{commitResult.failedCount}</strong>
          </div>
        </div>
      )}

      {/* Step 1: Upload Bar */}
      <div className="erp-card p-4 mb-4">
        <div className="row g-3 align-items-end">
          <div className="col-md-5">
            <label className="erp-label">Select Excel Workbook (.xlsx, .xls, .csv) *</label>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="form-control"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                setSelectedFile(file);
                setSheetConfigs({});
                setPreview(null);
                setAmbiguousConfirmed(false);
              }}
            />
          </div>
          <div className="col-md-3">
            <label className="erp-label">Price List Effective Date</label>
            <input
              type="date"
              className="erp-input"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
            />
          </div>
          <div className="col-md-4 d-flex gap-2">
            <button
              type="button"
              className="erp-btn erp-btn-primary w-100"
              disabled={!selectedFile || analysing}
              onClick={() => handleAnalyseFile(selectedFile, {})}
            >
              <Upload size={16} /> {analysing ? 'Analysing Worksheets...' : 'Upload & Analyse Workbook'}
            </button>
          </div>
        </div>
      </div>

      {/* Step 2: Worksheet Preview & Rule Configuration */}
      {preview && (
        <div className="erp-card p-4 mb-4">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
            <div>
              <h5 className="fw-bold mb-0">{preview.fileName}</h5>
              <small className="text-muted">
                Detected {preview.totalWorksheets} worksheet(s): {preview.worksheetNames.join(', ')}
              </small>
            </div>
            <div className="d-flex align-items-center gap-2">
              {totalAmbiguousSelected > 0 && (
                <label className="d-flex align-items-center gap-1.5 small fw-semibold text-warning-emphasis bg-warning-subtle px-2.5 py-1.5 rounded-2" style={{ cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={ambiguousConfirmed}
                    onChange={(e) => setAmbiguousConfirmed(e.target.checked)}
                  />
                  Confirm {totalAmbiguousSelected} ambiguous discount value(s)
                </label>
              )}
              <button
                type="button"
                className="erp-btn erp-btn-success"
                disabled={committing}
                onClick={handleCommitImport}
              >
                <CheckCircle2 size={16} /> {committing ? 'Committing Import...' : 'Commit Selected Worksheets'}
              </button>
            </div>
          </div>

          {/* Worksheet Tabs */}
          <div className="d-flex flex-wrap gap-1.5 border-bottom pb-2 mb-3">
            {preview.worksheets.map((ws, idx) => {
              const isSelected = Boolean(selectedSheets[ws.worksheetName]);
              return (
                <div
                  key={ws.worksheetName}
                  className={`d-inline-flex align-items-center gap-1.5 px-2.5 py-1.5 rounded-2 border ${
                    activeSheetIdx === idx ? 'border-primary bg-primary-subtle fw-bold' : 'bg-light'
                  }`}
                  style={{ cursor: 'pointer', fontSize: '0.8rem' }}
                  onClick={() => setActiveSheetIdx(idx)}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      setSelectedSheets((prev) => ({ ...prev, [ws.worksheetName]: e.target.checked }))
                    }
                  />
                  <span>{ws.worksheetName}</span>
                  <span className="badge bg-secondary-subtle text-dark">{ws.summary?.productRows || 0}</span>
                </div>
              );
            })}
          </div>

          {activeSheet && (
            <div>
              {activeSheet.isEmpty ? (
                <EmptyState icon={FileSpreadsheet} title="Empty Worksheet" description="No populated rows found in this worksheet." />
              ) : (
                <>
                  {/* Sheet Pricing Rules Config */}
                  <div className="p-3 rounded-3 bg-light border mb-3">
                    <div className="d-flex justify-content-between align-items-center mb-2">
                      <span className="fw-bold small">
                        Worksheet Configuration: {activeSheet.worksheetName}
                      </span>
                      <div className="d-flex gap-2">
                        <button
                          type="button"
                          className="erp-btn erp-btn-secondary erp-btn-sm"
                          onClick={() => setShowColumnMapper((p) => !p)}
                        >
                          <Sliders size={13} /> {showColumnMapper ? 'Hide Column Mapper' : 'Manual Column Mapping'}
                        </button>
                        <button
                          type="button"
                          className="erp-btn erp-btn-primary erp-btn-sm"
                          onClick={() => handleAnalyseFile(selectedFile, sheetConfigs)}
                          disabled={analysing}
                        >
                          <RefreshCw size={13} /> Re-Analyse Sheet
                        </button>
                      </div>
                    </div>

                    <div className="row g-2">
                      <div className="col-md-3">
                        <label className="erp-label">Price List Name</label>
                        <input
                          type="text"
                          className="erp-input"
                          value={sheetConfigs[activeSheet.worksheetName]?.priceListName || ''}
                          onChange={(e) => updateSheetConfig(activeSheet.worksheetName, { priceListName: e.target.value })}
                        />
                      </div>
                      <div className="col-md-2">
                        <label className="erp-label">Pricing Rule</label>
                        <select
                          className="erp-select"
                          value={sheetConfigs[activeSheet.worksheetName]?.pricingRuleType || activeSheet.pricingRuleType}
                          onChange={(e) => updateSheetConfig(activeSheet.worksheetName, { pricingRuleType: e.target.value })}
                        >
                          <option value="STANDARD">Standard</option>
                          <option value="BOM">BOM Pricing</option>
                          <option value="CABLE">Cable Pricing</option>
                          <option value="MOTOR_DISCOUNT">Motor Discount</option>
                          <option value="QUOTATION_HP">Quotation HP</option>
                        </select>
                      </div>
                      <div className="col-md-2">
                        <label className="erp-label">Discount Format</label>
                        <select
                          className="erp-select"
                          value={sheetConfigs[activeSheet.worksheetName]?.discountFormat || 'AUTO'}
                          onChange={(e) => updateSheetConfig(activeSheet.worksheetName, { discountFormat: e.target.value })}
                        >
                          <option value="AUTO">Auto Detect</option>
                          <option value="DECIMAL">Decimal (0.67 = 67%)</option>
                          <option value="PERCENTAGE">Number (67 = 67%)</option>
                        </select>
                      </div>
                      <div className="col-md-2">
                        <label className="erp-label">Default Brand</label>
                        <input
                          type="text"
                          className="erp-input"
                          value={sheetConfigs[activeSheet.worksheetName]?.defaultBrand ?? ''}
                          onChange={(e) => updateSheetConfig(activeSheet.worksheetName, { defaultBrand: e.target.value })}
                        />
                      </div>
                      <div className="col-md-1">
                        <label className="erp-label">GST %</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="erp-input"
                          value={sheetConfigs[activeSheet.worksheetName]?.defaultGstPercentage ?? 18}
                          onChange={(e) => updateSheetConfig(activeSheet.worksheetName, { defaultGstPercentage: sanitizeNumericInput(e.target.value) })}
                        />
                      </div>
                      <div className="col-md-2">
                        <label className="erp-label">Cable Addl. %</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="erp-input"
                          value={sheetConfigs[activeSheet.worksheetName]?.cableAdditionalChargePct ?? 0}
                          onChange={(e) => updateSheetConfig(activeSheet.worksheetName, { cableAdditionalChargePct: sanitizeNumericInput(e.target.value) })}
                        />
                      </div>
                    </div>

                    {/* Manual Column Mapping Drawer */}
                    {showColumnMapper && (
                      <div className="mt-3 pt-3 border-top">
                        <div className="row g-2 mb-2">
                          <div className="col-md-2">
                            <label className="erp-label">Header Row # (0-idx)</label>
                            <input
                              type="text"
                              inputMode="numeric"
                              className="erp-input"
                              value={sheetConfigs[activeSheet.worksheetName]?.headerRowIndex ?? activeSheet.headerRowIndex}
                              onChange={(e) => updateSheetConfig(activeSheet.worksheetName, { headerRowIndex: sanitizeNumericInput(e.target.value, { allowDecimal: false }) })}
                            />
                          </div>
                        </div>
                        <div className="row g-2">
                          {MAPPING_FIELDS.map((mf) => {
                            const currentMap = sheetConfigs[activeSheet.worksheetName]?.columnMapping || activeSheet.columnMapping || {};
                            return (
                              <div className="col-md-3" key={mf.key}>
                                <label className="erp-label">{mf.label}</label>
                                <select
                                  className="erp-select"
                                  value={currentMap[mf.key] ?? ''}
                                  onChange={(e) =>
                                    updateSheetConfig(activeSheet.worksheetName, {
                                      columnMapping: {
                                        ...currentMap,
                                        [mf.key]: e.target.value === '' ? undefined : Number(e.target.value),
                                      },
                                    })
                                  }
                                >
                                  <option value="">— Not Mapped —</option>
                                  {(activeSheet.headers || []).map((h) => (
                                    <option key={h.colIndex} value={h.colIndex}>
                                      [{h.colLetter}] {h.headerName}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Sheet Summary Strip */}
                  <div className="d-flex flex-wrap gap-3 small mb-3 px-2">
                    <span>Populated Rows: <strong>{activeSheet.summary.totalPopulatedRows}</strong></span>
                    <span className="text-primary">Products: <strong>{activeSheet.summary.productRows}</strong></span>
                    <span>Headings: <strong>{activeSheet.summary.sectionHeadings}</strong></span>
                    <span>Subtotals/Formulas Skipped: <strong>{activeSheet.summary.subtotalRows + activeSheet.summary.formulaRows}</strong></span>
                    <span className="text-warning-emphasis">Duplicates: <strong>{activeSheet.summary.duplicates}</strong></span>
                    <span className="text-danger">Ambiguous/Price Warnings: <strong>{activeSheet.summary.ambiguousDiscounts + activeSheet.summary.priceWarnings}</strong></span>
                  </div>

                  {/* Separate Duplicate Review Panel */}
                  {duplicateRowsInActive.length > 0 && (
                    <div className="p-3 rounded-3 border border-warning bg-warning-subtle mb-3">
                      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                        <div className="fw-bold small d-flex align-items-center gap-1">
                          <AlertTriangle size={15} /> {duplicateRowsInActive.length} Potential Duplicate Product(s) Detected
                        </div>
                        <div className="d-flex gap-1">
                          <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => setBulkDuplicateAction(activeSheetIdx, 'SKIP')}>Skip All</button>
                          <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => setBulkDuplicateAction(activeSheetIdx, 'UPDATE_PRICE')}>Update Price All</button>
                          <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => setBulkDuplicateAction(activeSheetIdx, 'CREATE_VARIANT')}>Create Variants All</button>
                        </div>
                      </div>
                      <div className="table-responsive bg-white rounded-2">
                        <table className="erp-table">
                          <thead>
                            <tr>
                              <th>Row #</th>
                              <th>Imported Product</th>
                              <th>Matched Existing Product</th>
                              <th>New Price</th>
                              <th>Resolution Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {activeSheet.rows.map((r, rIdx) => {
                              if (r.rowType !== 'PRODUCT' || !r.duplicateMatch) return null;
                              const ex = r.duplicateMatch.existingProduct;
                              return (
                                <tr key={r.excelRowNumber}>
                                  <td className="small">{r.excelRowNumber}</td>
                                  <td className="small">
                                    <strong>{r.productName}</strong>
                                    <div className="text-muted">Cat: {r.catalogueNumber || '—'} • {r.brandName || '—'}</div>
                                  </td>
                                  <td className="small">
                                    <strong>{ex.productCode}: {ex.productName}</strong>
                                    <div className="text-muted">Current Final: {formatINR(ex.finalUnitPrice)} ({r.duplicateMatch.matchType})</div>
                                  </td>
                                  <td className="small fw-bold">{formatINR(r.finalUnitPrice)}</td>
                                  <td>
                                    <select
                                      className="erp-select"
                                      value={r.duplicateResolution || 'SKIP'}
                                      onChange={(e) => updateRowField(activeSheetIdx, rIdx, { duplicateResolution: e.target.value })}
                                    >
                                      <option value="SKIP">Skip</option>
                                      <option value="UPDATE_PRICE">Update Existing Price</option>
                                      <option value="CREATE_VARIANT">Create Separate Variant</option>
                                    </select>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Extracted Rows Preview Table */}
                  <div className="table-responsive border rounded-3" style={{ maxHeight: '460px', overflowY: 'auto' }}>
                    <table className="erp-table">
                      <thead>
                        <tr>
                          <th>Inc</th>
                          <th>Row</th>
                          <th>Type</th>
                          <th>Product / Description</th>
                          <th>Cat. No. / Brand</th>
                          <th className="text-end">Qty</th>
                          <th className="text-end">List Price</th>
                          <th className="text-end">Disc %</th>
                          <th className="text-end">App Net Rate</th>
                          <th className="text-end">Final (GST)</th>
                          <th>Validation</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeSheet.rows.map((r, rIdx) => (
                          <tr
                            key={`${r.excelRowNumber}-${rIdx}`}
                            style={{
                              backgroundColor:
                                r.rowType === 'SECTION_HEADING'
                                  ? '#f1f5f9'
                                  : r.rowType !== 'PRODUCT'
                                  ? '#fff7ed'
                                  : undefined,
                            }}
                          >
                            <td>
                              {r.rowType === 'PRODUCT' && (
                                <input
                                  type="checkbox"
                                  checked={Boolean(r.includeInImport)}
                                  onChange={(e) => updateRowField(activeSheetIdx, rIdx, { includeInImport: e.target.checked })}
                                />
                              )}
                            </td>
                            <td className="small text-muted">{r.excelRowNumber}</td>
                            <td><StatusBadge status={r.rowType} size="sm" /></td>
                            <td className="small">
                              <div className="fw-semibold">{r.productName}</div>
                              {r.pricingMetadata?.frameSize && <small className="text-muted">Frame: {r.pricingMetadata.frameSize} </small>}
                              {r.pricingMetadata?.hp && <small className="text-muted">HP: {r.pricingMetadata.hp}</small>}
                            </td>
                            <td className="small">
                              <div>{r.catalogueNumber || '—'}</div>
                              <small className="text-muted">{r.brandName || '—'}</small>
                            </td>
                            <td className="small text-end">{r.rowType === 'PRODUCT' ? `${r.quantity} ${r.unit}` : '—'}</td>
                            <td className="small text-end">{r.rowType === 'PRODUCT' ? formatINR(r.listPrice) : '—'}</td>
                            <td className="small text-end">{r.rowType === 'PRODUCT' ? `${r.discountPercentage}%` : '—'}</td>
                            <td className="small text-end fw-semibold">{r.rowType === 'PRODUCT' ? formatINR(r.netRate) : '—'}</td>
                            <td className="small text-end fw-bold text-primary">{r.rowType === 'PRODUCT' ? formatINR(r.finalUnitPrice) : '—'}</td>
                            <td className="small">
                              {r.warnings?.length > 0 ? (
                                <span className="text-warning-emphasis">{r.warnings.join(' | ')}</span>
                              ) : r.rowType === 'PRODUCT' ? (
                                <span className="text-success">OK</span>
                              ) : (
                                <span className="text-muted">Excluded</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Import History */}
      <div className="erp-card p-4">
        <div className="d-flex align-items-center gap-2 mb-3">
          <History size={16} className="text-primary" />
          <h6 className="fw-bold mb-0">Excel Import History</h6>
        </div>
        {history.length === 0 ? (
          <EmptyState icon={FileSpreadsheet} title="No Excel imports yet" description="Upload a multi-sheet Excel price list above to preview and import products." />
        ) : (
          <div className="table-responsive">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Import Code</th>
                  <th>Workbook</th>
                  <th>Effective Date</th>
                  <th className="text-end">Created</th>
                  <th className="text-end">Updated</th>
                  <th className="text-end">Variants</th>
                  <th className="text-end">Skipped</th>
                  <th className="text-end">Failed</th>
                  <th>Status</th>
                  <th>Imported By</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h._id}>
                    <td className="font-monospace small fw-bold">{h.importCode}</td>
                    <td className="small">
                      <div className="fw-semibold">{h.fileName}</div>
                      <small className="text-muted">{(h.worksheetsProcessed || []).length} sheet(s) processed</small>
                    </td>
                    <td className="small">{formatShortDate(h.effectiveDate)}</td>
                    <td className="small text-end fw-bold text-success">{h.importedCount}</td>
                    <td className="small text-end text-primary">{h.updatedCount}</td>
                    <td className="small text-end">{h.variantCount}</td>
                    <td className="small text-end text-muted">{h.skippedCount}</td>
                    <td className="small text-end text-danger">{h.failedCount}</td>
                    <td><StatusBadge status={h.status} size="sm" /></td>
                    <td className="small">{h.importedByName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default BillingExcelImportPage;
