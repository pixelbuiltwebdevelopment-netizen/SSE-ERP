import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Ticket as TicketIcon,
  Clock,
  Play,
  Square,
  Plus,
  Search,
  Building2,
  MapPin,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Eye,
  Filter,
  CheckSquare,
  ExternalLink,
  User,
  ChevronLeft,
  ChevronRight,
  Calendar,
  FileText,
  FileSpreadsheet,
  Download,
  X,
  ChevronDown,
  Check,
} from 'lucide-react';
import { erpApi } from '../../api/erpApi';
import { useAuth } from '../../hooks/useAuth';
import PageHeader from '../../components/common/PageHeader';
import StatCard from '../../components/common/StatCard';
import StatusBadge from '../../components/common/StatusBadge';
import EmptyState from '../../components/common/EmptyState';
import { TableSkeleton } from '../../components/common/Skeleton';
import PermissionGate from '../../components/permissions/PermissionGate';
import { calculateWorkingDuration } from '../../utils/geoUtils';
import {
  exportTicketsPDF,
  exportTicketsXLSX,
  exportTicketsCSV,
} from '../../utils/exportUtils';

// Modals
import TicketBookingModal from './TicketBookingModal';
import StartTicketModal from './StartTicketModal';
import StopTicketModal from './StopTicketModal';
import TicketDetailModal from './TicketDetailModal';
import TicketWorkingDuration from './TicketWorkingDuration';

const TICKET_TYPE_OPTIONS = [
  'ALL',
  'Normal Ticket',
  'Rewinding Ticket',
  'Out Door Ticket',
  'AMC Ticket',
  'Panel Board Ticket',
];

const toLocalDateString = (d) => {
  if (!d) return '';
  const dateObj = new Date(d);
  if (isNaN(dateObj.getTime())) return '';
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const isSameDay = (d1, d2) => {
  if (!d1 || !d2) return false;
  const a = new Date(d1);
  const b = new Date(d2);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
};

const TicketDashboard = () => {
  const { user } = useAuth();
  const location = useLocation();

  // Tickets, Companies & Employees state
  const [tickets, setTickets] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState(Date.now());

  // Date Filtering State: By default show ALL tickets ('all')
  const [viewMode, setViewMode] = useState('all'); // 'all' | 'day' | 'week' | 'month'
  const [anchorDate, setAnchorDate] = useState(new Date());
  const datePickerInputRef = useRef(null);

  // Company Filter State
  const [selectedCompanyId, setSelectedCompanyId] = useState(
    location.state?.selectedCompanyId || 'ALL'
  );
  const [companySearch, setCompanySearch] = useState('');
  const [showCompanyMenu, setShowCompanyMenu] = useState(false);
  const companyDropdownRef = useRef(null);

  // Employee Filter State
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('ALL');
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [showEmployeeMenu, setShowEmployeeMenu] = useState(false);
  const employeeDropdownRef = useRef(null);

  // Search, Status & Type Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');

  // Dynamic KPI Metrics from Backend (with fallback)
  const [backendMetrics, setBackendMetrics] = useState(null);

  // Pagination State
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 15,
    totalPages: 1,
  });

  // Export State & Notification
  const [exportingFormat, setExportingFormat] = useState(null); // 'pdf' | 'excel' | 'csv' | null
  const [notification, setNotification] = useState(null); // { type: 'success' | 'danger' | 'warning', message: string }

  // Modals state
  const [openBookingModal, setOpenBookingModal] = useState(false);
  const [startTicketTarget, setStartTicketTarget] = useState(null);
  const [stopTicketTarget, setStopTicketTarget] = useState(null);
  const [detailTicketTarget, setDetailTicketTarget] = useState(null);

  // Open booking modal if redirected from dashboard shortcut
  useEffect(() => {
    if (location.state?.openBooking) {
      setOpenBookingModal(true);
    }
  }, [location.state]);

  // Active Timer Tick for live duration in-progress
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Dismiss notification automatically after 6 seconds
  useEffect(() => {
    if (notification) {
      const timer = setTimeout(() => setNotification(null), 6000);
      return () => clearTimeout(timer);
    }
  }, [notification]);

  // Close company or employee dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (companyDropdownRef.current && !companyDropdownRef.current.contains(e.target)) {
        setShowCompanyMenu(false);
      }
      if (employeeDropdownRef.current && !employeeDropdownRef.current.contains(e.target)) {
        setShowEmployeeMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Compute Active Date Range & Dynamic Labels (All, Day, Week, Month)
  const rangeInfo = useMemo(() => {
    if (viewMode === 'all') {
      return {
        startDate: undefined,
        endDate: undefined,
        dateStr: '',
        label: 'All recorded tickets',
        displayLabel: 'All Recorded Dates',
        mode: 'all',
      };
    }

    const d = new Date(anchorDate);

    if (viewMode === 'day') {
      const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
      const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
      const isToday = isSameDay(d, new Date());
      const label = d.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });

      return {
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        dateStr: toLocalDateString(d),
        label: isToday ? `Today (${label})` : label,
        displayLabel: label,
        mode: 'day',
      };
    }

    if (viewMode === 'week') {
      const dayOfWeek = d.getDay(); // 0 is Sun, 1 is Mon...
      const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const monday = new Date(d);
      monday.setDate(d.getDate() + diffToMonday);
      monday.setHours(0, 0, 0, 0);

      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      sunday.setHours(23, 59, 59, 999);

      const startMonth = monday.toLocaleDateString('en-US', { month: 'short' });
      const endMonth = sunday.toLocaleDateString('en-US', { month: 'short' });
      const startDay = String(monday.getDate()).padStart(2, '0');
      const endDay = String(sunday.getDate()).padStart(2, '0');
      const year = sunday.getFullYear();

      const label =
        startMonth === endMonth
          ? `${startDay} – ${endDay} ${startMonth} ${year}`
          : `${startDay} ${startMonth} – ${endDay} ${endMonth} ${year}`;

      return {
        startDate: monday.toISOString(),
        endDate: sunday.toISOString(),
        dateStr: toLocalDateString(monday),
        label,
        displayLabel: label,
        mode: 'week',
      };
    }

    if (viewMode === 'month') {
      const firstDay = new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
      const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
      const label = d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

      return {
        startDate: firstDay.toISOString(),
        endDate: lastDay.toISOString(),
        dateStr: toLocalDateString(firstDay),
        label,
        displayLabel: label,
        mode: 'month',
      };
    }

    return {
      startDate: undefined,
      endDate: undefined,
      dateStr: '',
      label: 'All recorded tickets',
      displayLabel: 'All Recorded Dates',
      mode: 'all',
    };
  }, [anchorDate, viewMode]);

  // Fetch Companies registered in Company Profiles
  const fetchCompanies = async () => {
    try {
      const res = await erpApi.getCompaniesForTicket();
      const raw =
        res?.data?.data?.companies ||
        res?.data?.companies ||
        res?.data?.data ||
        res?.data ||
        [];
      setCompanies(Array.isArray(raw) ? raw : []);
    } catch (err) {
      console.error('Failed to fetch companies:', err);
    }
  };

  // Fetch Employees / Technicians for Ticket Filtering
  const fetchEmployees = async () => {
    try {
      const res = await erpApi.getEmployeesForTicket();
      const raw =
        res?.data?.data?.employees ||
        res?.data?.employees ||
        res?.data?.data ||
        res?.data ||
        [];
      setEmployees(Array.isArray(raw) ? raw : []);
    } catch (err) {
      console.error('Failed to fetch employees:', err);
    }
  };

  useEffect(() => {
    fetchCompanies();
    fetchEmployees();
  }, []);

  // Fetch Tickets with Combined Filtering from Backend
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        page,
        limit: pageSize,
        startDate: rangeInfo.startDate || undefined,
        endDate: rangeInfo.endDate || undefined,
        companyId: selectedCompanyId !== 'ALL' ? selectedCompanyId : undefined,
        employeeId: selectedEmployeeId !== 'ALL' ? selectedEmployeeId : undefined,
        status: statusFilter !== 'ALL' ? statusFilter : undefined,
        ticketType: typeFilter !== 'ALL' ? typeFilter : undefined,
        search: search.trim() || undefined,
      };

      const res = await erpApi.getTickets(params);
      const rawTickets =
        res?.data?.data?.tickets ||
        res?.data?.tickets ||
        res?.data?.data ||
        res?.data ||
        [];
      setTickets(Array.isArray(rawTickets) ? rawTickets : []);

      if (res?.data?.data?.pagination) {
        setPagination(res.data.data.pagination);
      } else {
        setPagination({
          total: rawTickets.length,
          page: 1,
          limit: pageSize,
          totalPages: 1,
        });
      }

      if (res?.data?.data?.metrics) {
        setBackendMetrics(res.data.data.metrics);
      }
    } catch (err) {
      console.error('Failed to fetch service tickets:', err);
      setNotification({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load tickets from server.',
      });
    } finally {
      setLoading(false);
    }
  }, [
    page,
    pageSize,
    rangeInfo.startDate,
    rangeInfo.endDate,
    selectedCompanyId,
    selectedEmployeeId,
    statusFilter,
    typeFilter,
    search,
  ]);

  // Refetch when filters or date range change
  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Selected company entity
  const selectedCompanyObj = useMemo(() => {
    if (!selectedCompanyId || selectedCompanyId === 'ALL') return null;
    return companies.find((c) => String(c._id) === String(selectedCompanyId));
  }, [companies, selectedCompanyId]);

  // Filtered companies in searchable dropdown
  const filteredCompanyList = useMemo(() => {
    if (!companySearch.trim()) return companies;
    const q = companySearch.toLowerCase();
    return companies.filter(
      (c) =>
        (c.company && c.company.toLowerCase().includes(q)) ||
        (c.profileCode && c.profileCode.toLowerCase().includes(q)) ||
        (c.contactPerson && c.contactPerson.toLowerCase().includes(q)) ||
        (c.city && c.city.toLowerCase().includes(q))
    );
  }, [companies, companySearch]);

  // Selected employee entity
  const selectedEmployeeObj = useMemo(() => {
    if (!selectedEmployeeId || selectedEmployeeId === 'ALL') return null;
    return employees.find((e) => String(e._id) === String(selectedEmployeeId));
  }, [employees, selectedEmployeeId]);

  // Filtered employees in searchable dropdown
  const filteredEmployeeList = useMemo(() => {
    if (!employeeSearch.trim()) return employees;
    const q = employeeSearch.toLowerCase();
    return employees.filter(
      (e) =>
        (e.name && e.name.toLowerCase().includes(q)) ||
        (e.employeeId && e.employeeId.toLowerCase().includes(q)) ||
        (e.email && e.email.toLowerCase().includes(q))
    );
  }, [employees, employeeSearch]);

  // KPI Metrics calculation
  const metrics = useMemo(() => {
    if (backendMetrics && typeof backendMetrics.total === 'number') {
      return backendMetrics;
    }
    const total = tickets.length;
    const inProgress = tickets.filter(
      (t) => t.status === 'In Progress' || t.status === 'IN_PROGRESS'
    ).length;
    const completed = tickets.filter(
      (t) => t.status === 'Completed' || t.status === 'Resolved' || t.status === 'RESOLVED'
    ).length;
    const pending = tickets.filter(
      (t) => t.status === 'Pending' || t.status === 'Open' || t.status === 'OPEN'
    ).length;
    return { total, inProgress, completed, pending };
  }, [backendMetrics, tickets]);

  // Check if non-default filters are active
  const hasActiveFilters = useMemo(() => {
    const isDefaultDate = viewMode === 'all';
    const isDefaultCompany = !selectedCompanyId || selectedCompanyId === 'ALL';
    const isDefaultEmployee = !selectedEmployeeId || selectedEmployeeId === 'ALL';
    const isDefaultStatus = statusFilter === 'ALL';
    const isDefaultType = typeFilter === 'ALL';
    const isDefaultSearch = !search;

    return (
      !isDefaultDate ||
      !isDefaultCompany ||
      !isDefaultEmployee ||
      !isDefaultStatus ||
      !isDefaultType ||
      !isDefaultSearch
    );
  }, [viewMode, selectedCompanyId, selectedEmployeeId, statusFilter, typeFilter, search]);

  // Date Navigation Handlers
  const handlePrevDate = () => {
    const d = new Date(anchorDate);
    if (viewMode === 'all' || viewMode === 'day') {
      if (viewMode === 'all') setViewMode('day');
      d.setDate(d.getDate() - 1);
    } else if (viewMode === 'week') {
      d.setDate(d.getDate() - 7);
    } else if (viewMode === 'month') {
      d.setMonth(d.getMonth() - 1);
    }
    setAnchorDate(d);
    setPage(1);
  };

  const handleNextDate = () => {
    const d = new Date(anchorDate);
    if (viewMode === 'all' || viewMode === 'day') {
      if (viewMode === 'all') setViewMode('day');
      d.setDate(d.getDate() + 1);
    } else if (viewMode === 'week') {
      d.setDate(d.getDate() + 7);
    } else if (viewMode === 'month') {
      d.setMonth(d.getMonth() + 1);
    }
    setAnchorDate(d);
    setPage(1);
  };

  const handleToday = () => {
    setAnchorDate(new Date());
    setViewMode('day');
    setPage(1);
  };

  // Reset all filters to default "All Tickets" view
  const handleResetFilters = () => {
    setViewMode('all');
    setAnchorDate(new Date());
    setSelectedCompanyId('ALL');
    setCompanySearch('');
    setSelectedEmployeeId('ALL');
    setEmployeeSearch('');
    setStatusFilter('ALL');
    setTypeFilter('ALL');
    setSearch('');
    setPage(1);
  };

  // Export Data Handler (PDF, Excel, CSV)
  const handleExport = async (format) => {
    setExportingFormat(format);
    try {
      // Fetch complete matching dataset (all: true) respecting all active filters
      const exportParams = {
        all: 'true',
        startDate: rangeInfo.startDate || undefined,
        endDate: rangeInfo.endDate || undefined,
        companyId: selectedCompanyId !== 'ALL' ? selectedCompanyId : undefined,
        employeeId: selectedEmployeeId !== 'ALL' ? selectedEmployeeId : undefined,
        status: statusFilter !== 'ALL' ? statusFilter : undefined,
        ticketType: typeFilter !== 'ALL' ? typeFilter : undefined,
        search: search.trim() || undefined,
      };

      const res = await erpApi.getTickets(exportParams);
      const exportDataset =
        res?.data?.data?.tickets ||
        res?.data?.tickets ||
        res?.data?.data ||
        [];

      if (!Array.isArray(exportDataset) || exportDataset.length === 0) {
        setNotification({
          type: 'warning',
          message: 'No service tickets available for the current filter selection to export.',
        });
        return;
      }

      const companyNameLabel = selectedCompanyObj
        ? selectedCompanyObj.company
        : 'All Companies';
      const employeeNameLabel = selectedEmployeeObj
        ? selectedEmployeeObj.name
        : 'All Employees';

      const filtersApplied = {
        'View Period': viewMode === 'all' ? 'All Recorded Dates' : `${viewMode.toUpperCase()} (${rangeInfo.displayLabel})`,
        'Company': companyNameLabel,
        'Employee': employeeNameLabel,
        'Status': statusFilter !== 'ALL' ? statusFilter : '',
        'Type': typeFilter !== 'ALL' ? typeFilter : '',
        'Search': search || '',
      };

      const exportDateLabel = viewMode === 'all' ? 'All_Dates' : rangeInfo.displayLabel;

      if (format === 'pdf') {
        exportTicketsPDF({
          dateRange: exportDateLabel,
          companyName: companyNameLabel,
          tickets: exportDataset,
          filtersApplied,
          metrics: res?.data?.data?.metrics || metrics,
        });
      } else if (format === 'excel') {
        exportTicketsXLSX({
          dateRange: exportDateLabel,
          companyName: companyNameLabel,
          tickets: exportDataset,
        });
      } else if (format === 'csv') {
        exportTicketsCSV({
          dateRange: exportDateLabel,
          companyName: companyNameLabel,
          tickets: exportDataset,
        });
      }

      setNotification({
        type: 'success',
        message: `Successfully exported ${exportDataset.length} ticket${
          exportDataset.length > 1 ? 's' : ''
        } as ${format.toUpperCase()}!`,
      });
    } catch (err) {
      console.error(`Export ${format} failed:`, err);
      setNotification({
        type: 'danger',
        message: `Failed to export tickets as ${format.toUpperCase()}: ${
          err.message || 'Unknown error'
        }`,
      });
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div className="erp-fade-in pb-4">
      {/* ── Page Header ── */}
      <PageHeader
        title="Service Desk & Field Tickets"
        subtitle="Manage dynamic service tickets, track technician GPS locations, start/stop service hours, and inspect equipment photos"
        breadcrumbs={[{ label: 'Operations' }, { label: 'Service Tickets' }]}
        actions={
          <div className="d-flex align-items-center gap-2">
            <button
              type="button"
              className="erp-btn erp-btn-secondary"
              onClick={fetchData}
              title="Refresh tickets"
            >
              <RotateCcw size={15} /> Refresh
            </button>

            <PermissionGate module="tickets" action="create">
              <button
                type="button"
                className="erp-btn erp-btn-primary"
                onClick={() => setOpenBookingModal(true)}
              >
                <Plus size={16} /> Book Service Ticket
              </button>
            </PermissionGate>
          </div>
        }
      />

      {/* ── Notification Banner ── */}
      {notification && (
        <div
          className={`alert alert-${notification.type} small py-2 px-3 mb-3 d-flex align-items-center justify-content-between border-0 shadow-xs erp-fade-in`}
        >
          <div className="d-flex align-items-center gap-2">
            {notification.type === 'success' ? (
              <CheckCircle2 size={16} />
            ) : (
              <AlertCircle size={16} />
            )}
            <span>{notification.message}</span>
          </div>
          <button
            type="button"
            className="btn-close shadow-none p-2"
            onClick={() => setNotification(null)}
          />
        </div>
      )}

      {/* ── Dynamic KPI Statistics Row ── */}
      <div className="row g-3 mb-4">
        <div className="col-12 col-sm-6 col-xl-3">
          <div
            role="button"
            onClick={() => {
              setStatusFilter('ALL');
              setPage(1);
            }}
            style={{
              cursor: 'pointer',
              boxShadow:
                statusFilter === 'ALL' ? '0 0 0 2px var(--erp-primary)' : 'none',
              borderRadius: 'var(--erp-radius-lg)',
              transition: 'var(--erp-transition-fast)',
            }}
            title="Click to view all tickets"
          >
            <StatCard
              title="Total Service Tickets"
              value={metrics.total}
              subtitle={viewMode === 'all' ? 'All recorded tickets' : rangeInfo.label}
              icon={TicketIcon}
              variant="primary"
            />
          </div>
        </div>

        <div className="col-12 col-sm-6 col-xl-3">
          <div
            role="button"
            onClick={() => {
              setStatusFilter((prev) => (prev === 'IN_PROGRESS' ? 'ALL' : 'IN_PROGRESS'));
              setPage(1);
            }}
            style={{
              cursor: 'pointer',
              boxShadow:
                statusFilter === 'IN_PROGRESS'
                  ? '0 0 0 2px var(--erp-warning)'
                  : 'none',
              borderRadius: 'var(--erp-radius-lg)',
              transition: 'var(--erp-transition-fast)',
            }}
            title="Click to filter by In Progress"
          >
            <StatCard
              title="In Progress (Active)"
              value={metrics.inProgress}
              subtitle="Engineers on-site"
              icon={Clock}
              variant="warning"
            />
          </div>
        </div>

        <div className="col-12 col-sm-6 col-xl-3">
          <div
            role="button"
            onClick={() => {
              setStatusFilter((prev) => (prev === 'COMPLETED' ? 'ALL' : 'COMPLETED'));
              setPage(1);
            }}
            style={{
              cursor: 'pointer',
              boxShadow:
                statusFilter === 'COMPLETED'
                  ? '0 0 0 2px var(--erp-success)'
                  : 'none',
              borderRadius: 'var(--erp-radius-lg)',
              transition: 'var(--erp-transition-fast)',
            }}
            title="Click to filter by Completed"
          >
            <StatCard
              title="Completed Tickets"
              value={metrics.completed}
              subtitle="Resolved and hours logged"
              icon={CheckCircle2}
              variant="success"
            />
          </div>
        </div>

        <div className="col-12 col-sm-6 col-xl-3">
          <div
            role="button"
            onClick={() => {
              setStatusFilter((prev) => (prev === 'PENDING' ? 'ALL' : 'PENDING'));
              setPage(1);
            }}
            style={{
              cursor: 'pointer',
              boxShadow:
                statusFilter === 'PENDING'
                  ? '0 0 0 2px var(--erp-danger)'
                  : 'none',
              borderRadius: 'var(--erp-radius-lg)',
              transition: 'var(--erp-transition-fast)',
            }}
            title="Click to filter by Pending"
          >
            <StatCard
              title="Pending / Queued"
              value={metrics.pending}
              subtitle="Awaiting technician start"
              icon={AlertCircle}
              variant="danger"
            />
          </div>
        </div>
      </div>

      {/* ── Enterprise Filter Section: Date, Company, Employee & Exports ── */}
      <div className="erp-card p-3 mb-4">
        {/* Row 1: Date Controller + Company Dropdown + Employee Dropdown + Export Buttons */}
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2.5 pb-3 border-bottom">
          {/* Left: Date Navigation Controller */}
          <div className="d-flex flex-wrap align-items-center gap-2">
            {/* View Mode Toggle: All | Day | Week | Month */}
            <div
              className="btn-group p-0.5 rounded-3 bg-light border shadow-none"
              role="group"
            >
              {[
                { id: 'all', label: 'All' },
                { id: 'day', label: 'Day' },
                { id: 'week', label: 'Week' },
                { id: 'month', label: 'Month' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`btn btn-sm fw-bold px-3 py-1.5 rounded-2 ${
                    viewMode === m.id
                      ? 'bg-white shadow-xs text-primary'
                      : 'text-muted border-0'
                  }`}
                  style={{ fontSize: '0.78rem' }}
                  onClick={() => {
                    setViewMode(m.id);
                    setPage(1);
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Date Arrow Navigation & Label */}
            <div className="d-flex align-items-center gap-1 bg-white rounded-3 px-2 py-1 border shadow-xs">
              <button
                type="button"
                className="btn btn-sm p-1 rounded-2 text-muted border-0 d-flex align-items-center justify-content-center"
                style={{ width: '28px', height: '28px' }}
                onClick={handlePrevDate}
                title={viewMode === 'all' ? 'Switch to previous day' : 'Previous'}
              >
                <ChevronLeft size={16} />
              </button>

              <span
                className="fw-bold px-2 text-dark font-monospace text-center text-truncate"
                style={{
                  fontSize: '0.82rem',
                  minWidth: viewMode === 'week' ? '180px' : '145px',
                }}
              >
                {rangeInfo.displayLabel}
              </span>

              {/* Direct Native Date Picker */}
              <input
                type="date"
                ref={datePickerInputRef}
                className="visually-hidden"
                value={toLocalDateString(anchorDate)}
                onChange={(e) => {
                  if (e.target.value) {
                    const [y, m, d] = e.target.value.split('-').map(Number);
                    setAnchorDate(new Date(y, m - 1, d));
                    setViewMode('day');
                    setPage(1);
                  }
                }}
              />
              <button
                type="button"
                className="btn btn-sm p-1 text-muted border-0 d-flex align-items-center justify-content-center"
                style={{ width: '24px', height: '24px' }}
                onClick={() => {
                  if (datePickerInputRef.current) {
                    if (typeof datePickerInputRef.current.showPicker === 'function') {
                      datePickerInputRef.current.showPicker();
                    } else {
                      datePickerInputRef.current.click();
                    }
                  }
                }}
                title="Select specific date"
              >
                <Calendar size={13} />
              </button>

              <button
                type="button"
                className="btn btn-sm p-1 rounded-2 text-muted border-0 d-flex align-items-center justify-content-center"
                style={{ width: '28px', height: '28px' }}
                onClick={handleNextDate}
                title={viewMode === 'all' ? 'Switch to next day' : 'Next'}
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {/* Quick Today Button */}
            <button
              type="button"
              className={`btn btn-sm fw-semibold px-2.5 py-1.5 rounded-3 shadow-none d-flex align-items-center gap-1.5 ${
                viewMode === 'day' && isSameDay(anchorDate, new Date())
                  ? 'btn-primary text-white'
                  : 'btn-outline-primary'
              }`}
              style={{ fontSize: '0.78rem', height: '36px' }}
              onClick={handleToday}
              title="Jump to Today's Tickets"
            >
              <RotateCcw size={13} />
              <span>Today</span>
            </button>
          </div>

          {/* Center / Right: Company Searchable Dropdown + Employee Dropdown + Data Export Suite */}
          <div className="d-flex flex-wrap align-items-center gap-2">
            {/* Searchable Company Dropdown */}
            <div className="position-relative" ref={companyDropdownRef}>
              <button
                type="button"
                className={`erp-btn erp-btn-secondary d-flex align-items-center justify-content-between gap-2 px-3 py-1.5 ${
                  selectedCompanyId !== 'ALL'
                    ? 'border-primary bg-primary-subtle text-primary'
                    : ''
                }`}
                style={{ minWidth: '195px', height: '36px', fontSize: '0.82rem' }}
                onClick={() => setShowCompanyMenu((prev) => !prev)}
              >
                <div
                  className="d-flex align-items-center gap-2 text-truncate"
                  style={{ maxWidth: '150px' }}
                >
                  <Building2
                    size={15}
                    className={
                      selectedCompanyId !== 'ALL' ? 'text-primary' : 'text-muted'
                    }
                  />
                  <span className="text-truncate fw-medium">
                    {selectedCompanyObj
                      ? selectedCompanyObj.company
                      : 'All Companies'}
                  </span>
                </div>
                <div className="d-flex align-items-center gap-1">
                  {selectedCompanyId !== 'ALL' && (
                    <span
                      role="button"
                      className="text-muted hover-text-danger p-0.5"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCompanyId('ALL');
                        setPage(1);
                      }}
                      title="Clear company filter"
                    >
                      <X size={13} />
                    </span>
                  )}
                  <ChevronDown size={14} className="text-muted" />
                </div>
              </button>

              {/* Company Dropdown Menu */}
              {showCompanyMenu && (
                <div
                  className="position-absolute bg-white rounded-3 shadow-lg border p-2 mt-1"
                  style={{
                    width: '320px',
                    zIndex: 1050,
                    top: '100%',
                    right: 0,
                  }}
                >
                  <div className="erp-search-group mb-2">
                    <span className="erp-search-icon">
                      <Search size={14} />
                    </span>
                    <input
                      type="text"
                      className="erp-input erp-search-input py-1"
                      style={{ fontSize: '0.8rem' }}
                      placeholder="Search company or code..."
                      value={companySearch}
                      onChange={(e) => setCompanySearch(e.target.value)}
                      autoFocus
                    />
                    {companySearch && (
                      <button
                        type="button"
                        className="btn btn-link btn-sm text-muted p-0 me-2"
                        onClick={() => setCompanySearch('')}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>

                  <div style={{ maxHeight: '220px', overflowY: 'auto' }}>
                    <button
                      type="button"
                      className={`dropdown-item rounded-2 py-1.5 px-2 d-flex align-items-center justify-content-between text-start w-100 ${
                        selectedCompanyId === 'ALL'
                          ? 'active bg-primary text-white'
                          : 'text-dark hover-bg-light'
                      }`}
                      style={{ fontSize: '0.8rem' }}
                      onClick={() => {
                        setSelectedCompanyId('ALL');
                        setShowCompanyMenu(false);
                        setPage(1);
                      }}
                    >
                      <span className="fw-semibold">All Companies</span>
                      {selectedCompanyId === 'ALL' && <Check size={14} />}
                    </button>

                    <hr className="my-1 border-secondary-subtle" />

                    {filteredCompanyList.length === 0 ? (
                      <div className="text-muted text-center py-2 small">
                        No companies match "{companySearch}"
                      </div>
                    ) : (
                      filteredCompanyList.map((c) => {
                        const isSelected = String(c._id) === String(selectedCompanyId);
                        return (
                          <button
                            key={c._id}
                            type="button"
                            className={`dropdown-item rounded-2 py-1.5 px-2 d-flex align-items-center justify-content-between text-start w-100 ${
                              isSelected
                                ? 'active bg-primary text-white'
                                : 'text-dark hover-bg-light'
                            }`}
                            style={{ fontSize: '0.8rem' }}
                            onClick={() => {
                              setSelectedCompanyId(c._id);
                              setShowCompanyMenu(false);
                              setPage(1);
                            }}
                          >
                            <div className="text-truncate pe-2">
                              <div className="fw-medium text-truncate">{c.company}</div>
                              <div
                                className={
                                  isSelected ? 'text-white-50' : 'text-muted'
                                }
                                style={{ fontSize: '0.72rem' }}
                              >
                                {c.profileCode || ''}{' '}
                                {c.city ? `• ${c.city}` : ''}
                              </div>
                            </div>
                            {isSelected && (
                              <Check size={14} className="flex-shrink-0" />
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Searchable Employee / Technician Dropdown */}
            <div className="position-relative" ref={employeeDropdownRef}>
              <button
                type="button"
                className={`erp-btn erp-btn-secondary d-flex align-items-center justify-content-between gap-2 px-3 py-1.5 ${
                  selectedEmployeeId !== 'ALL'
                    ? 'border-primary bg-primary-subtle text-primary'
                    : ''
                }`}
                style={{ minWidth: '195px', height: '36px', fontSize: '0.82rem' }}
                onClick={() => setShowEmployeeMenu((prev) => !prev)}
              >
                <div
                  className="d-flex align-items-center gap-2 text-truncate"
                  style={{ maxWidth: '150px' }}
                >
                  <User
                    size={15}
                    className={
                      selectedEmployeeId !== 'ALL' ? 'text-primary' : 'text-muted'
                    }
                  />
                  <span className="text-truncate fw-medium">
                    {selectedEmployeeObj
                      ? selectedEmployeeObj.name
                      : 'All Employees'}
                  </span>
                </div>
                <div className="d-flex align-items-center gap-1">
                  {selectedEmployeeId !== 'ALL' && (
                    <span
                      role="button"
                      className="text-muted hover-text-danger p-0.5"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEmployeeId('ALL');
                        setPage(1);
                      }}
                      title="Clear employee filter"
                    >
                      <X size={13} />
                    </span>
                  )}
                  <ChevronDown size={14} className="text-muted" />
                </div>
              </button>

              {/* Employee Dropdown Menu */}
              {showEmployeeMenu && (
                <div
                  className="position-absolute bg-white rounded-3 shadow-lg border p-2 mt-1"
                  style={{
                    width: '300px',
                    zIndex: 1050,
                    top: '100%',
                    right: 0,
                  }}
                >
                  <div className="erp-search-group mb-2">
                    <span className="erp-search-icon">
                      <Search size={14} />
                    </span>
                    <input
                      type="text"
                      className="erp-input erp-search-input py-1"
                      style={{ fontSize: '0.8rem' }}
                      placeholder="Search employee or ID..."
                      value={employeeSearch}
                      onChange={(e) => setEmployeeSearch(e.target.value)}
                      autoFocus
                    />
                    {employeeSearch && (
                      <button
                        type="button"
                        className="btn btn-link btn-sm text-muted p-0 me-2"
                        onClick={() => setEmployeeSearch('')}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>

                  <div style={{ maxHeight: '220px', overflowY: 'auto' }}>
                    <button
                      type="button"
                      className={`dropdown-item rounded-2 py-1.5 px-2 d-flex align-items-center justify-content-between text-start w-100 ${
                        selectedEmployeeId === 'ALL'
                          ? 'active bg-primary text-white'
                          : 'text-dark hover-bg-light'
                      }`}
                      style={{ fontSize: '0.8rem' }}
                      onClick={() => {
                        setSelectedEmployeeId('ALL');
                        setShowEmployeeMenu(false);
                        setPage(1);
                      }}
                    >
                      <span className="fw-semibold">All Employees</span>
                      {selectedEmployeeId === 'ALL' && <Check size={14} />}
                    </button>

                    <hr className="my-1 border-secondary-subtle" />

                    {filteredEmployeeList.length === 0 ? (
                      <div className="text-muted text-center py-2 small">
                        No employees match "{employeeSearch}"
                      </div>
                    ) : (
                      filteredEmployeeList.map((emp) => {
                        const isSelected = String(emp._id) === String(selectedEmployeeId);
                        return (
                          <button
                            key={emp._id}
                            type="button"
                            className={`dropdown-item rounded-2 py-1.5 px-2 d-flex align-items-center justify-content-between text-start w-100 ${
                              isSelected
                                ? 'active bg-primary text-white'
                                : 'text-dark hover-bg-light'
                            }`}
                            style={{ fontSize: '0.8rem' }}
                            onClick={() => {
                              setSelectedEmployeeId(emp._id);
                              setShowEmployeeMenu(false);
                              setPage(1);
                            }}
                          >
                            <div className="text-truncate pe-2">
                              <div className="fw-medium text-truncate">{emp.name}</div>
                              <div
                                className={
                                  isSelected ? 'text-white-50' : 'text-muted'
                                }
                                style={{ fontSize: '0.72rem' }}
                              >
                                {emp.employeeId ? `ID: ${emp.employeeId} • ` : ''}
                                {emp.roleId?.name || emp.email || 'Technician'}
                              </div>
                            </div>
                            {isSelected && (
                              <Check size={14} className="flex-shrink-0" />
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Export Buttons: PDF, Excel, CSV */}
            <div className="btn-group shadow-xs" role="group">
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1.5 fw-semibold"
                style={{ height: '36px', fontSize: '0.78rem' }}
                onClick={() => handleExport('pdf')}
                disabled={!!exportingFormat || loading}
                title={`Export PDF for ${rangeInfo.displayLabel}`}
              >
                <FileText size={15} className="text-danger" />
                <span>{exportingFormat === 'pdf' ? 'Exporting...' : 'PDF'}</span>
              </button>
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1.5 fw-semibold"
                style={{ height: '36px', fontSize: '0.78rem' }}
                onClick={() => handleExport('excel')}
                disabled={!!exportingFormat || loading}
                title={`Export Excel for ${rangeInfo.displayLabel}`}
              >
                <FileSpreadsheet size={15} className="text-success" />
                <span>{exportingFormat === 'excel' ? 'Exporting...' : 'Excel'}</span>
              </button>
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1.5 fw-semibold"
                style={{ height: '36px', fontSize: '0.78rem' }}
                onClick={() => handleExport('csv')}
                disabled={!!exportingFormat || loading}
                title={`Export CSV for ${rangeInfo.displayLabel}`}
              >
                <Download size={15} className="text-primary" />
                <span>{exportingFormat === 'csv' ? 'Exporting...' : 'CSV'}</span>
              </button>
            </div>

            {/* Reset Filters Option */}
            {hasActiveFilters && (
              <button
                type="button"
                className="btn btn-sm btn-light border text-danger d-inline-flex align-items-center gap-1 fw-semibold shadow-xs"
                style={{ fontSize: '0.78rem', height: '36px', borderRadius: '8px' }}
                onClick={handleResetFilters}
                title="Reset to default All Tickets view"
              >
                <RotateCcw size={13} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Search Input, Status Filter, Type Filter & Counter */}
        <div className="row g-2 align-items-center pt-3">
          <div className="col-12 col-md-5">
            <div className="erp-search-group">
              <span className="erp-search-icon">
                <Search size={16} />
              </span>
              <input
                type="text"
                className="erp-input erp-search-input"
                placeholder="Search ticket #, fault subject, contact person, mill..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
              {search && (
                <button
                  type="button"
                  className="btn btn-link btn-sm text-muted p-0 me-2"
                  onClick={() => {
                    setSearch('');
                    setPage(1);
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          <div className="col-6 col-md-3">
            <select
              className="erp-select"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="ALL">All Ticket Statuses</option>
              <option value="PENDING">Pending / Open</option>
              <option value="IN_PROGRESS">In Progress (Active)</option>
              <option value="COMPLETED">Completed / Resolved</option>
            </select>
          </div>

          <div className="col-6 col-md-2">
            <select
              className="erp-select"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="ALL">All Ticket Types</option>
              {TICKET_TYPE_OPTIONS.filter((t) => t !== 'ALL').map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="col-12 col-md-2 text-md-end text-muted small">
            <span>
              Showing {pagination.total > 0 ? (page - 1) * pageSize + 1 : 0}–
              {Math.min(page * pageSize, pagination.total)} of {pagination.total} tickets
            </span>
          </div>
        </div>
      </div>

      {/* ── Tickets Table ── */}
      {loading ? (
        <TableSkeleton rows={6} cols={8} />
      ) : tickets.length === 0 ? (
        <div className="erp-card p-4">
          <EmptyState
            icon={TicketIcon}
            title={
              selectedEmployeeObj
                ? `No service tickets found for ${selectedEmployeeObj.name}`
                : selectedCompanyObj
                ? `No service tickets found for ${selectedCompanyObj.company}`
                : `No service tickets found for ${rangeInfo.displayLabel}`
            }
            description={
              hasActiveFilters
                ? `No tickets match your active filter criteria (${rangeInfo.displayLabel}). Click 'Reset Filters' to view all tickets.`
                : "No service tickets recorded in the system. Click 'Book Service Ticket' above to dispatch a new service job."
            }
            actionLabel={hasActiveFilters ? "Reset Filters to All" : "Book Service Ticket"}
            onAction={
              hasActiveFilters
                ? handleResetFilters
                : () => setOpenBookingModal(true)
            }
          />
        </div>
      ) : (
        <>
          <div className="erp-table-container">
            <div className="table-responsive">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th style={{ width: '52px', textAlign: 'center' }}>S.No</th>
                    <th>Ticket # & Category</th>
                    <th>Client & Site Contact</th>
                    <th>Unit & Parameters</th>
                    <th>Fault Subject & Details</th>
                    <th>Working Duration</th>
                    <th>Status</th>
                    <th className="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((t, index) => {
                    const isRunning =
                      t.status === 'In Progress' || t.status === 'IN_PROGRESS';
                    const isCompleted =
                      t.status === 'Completed' || t.status === 'Resolved';
                    const isPending = !isRunning && !isCompleted;
                    const serialNumber = (page - 1) * pageSize + index + 1;

                    return (
                      <tr key={t._id}>
                        {/* S.No */}
                        <td className="text-center font-monospace text-muted small fw-semibold">
                          {serialNumber}
                        </td>

                        {/* Ticket # & Category */}
                        <td>
                          <div
                            className="fw-bold font-monospace text-primary small"
                            style={{ cursor: 'pointer' }}
                            onClick={() => setDetailTicketTarget(t)}
                            title="Click to view complete ticket audit"
                          >
                            {t.ticketNo || `#TK-${t._id?.slice(-5).toUpperCase()}`}
                          </div>
                          <div className="mt-1">
                            <StatusBadge
                              status={t.ticketType || 'Normal Ticket'}
                              size="sm"
                            />
                          </div>
                          <div
                            className="d-flex align-items-center gap-1 text-muted mt-1.5"
                            style={{ fontSize: '0.73rem' }}
                            title={`Booked by: ${
                              t.createdBy?.name || t.createdByName || 'Authorized Staff'
                            }`}
                          >
                            <User size={11} className="text-secondary flex-shrink-0" />
                            <span
                              className="text-truncate"
                              style={{ maxWidth: '140px' }}
                            >
                              <span className="text-secondary fw-medium">By:</span>{' '}
                              {t.createdBy?.name || t.createdByName || '—'}
                            </span>
                          </div>
                        </td>

                        {/* Client & Site */}
                        <td>
                          <div
                            className="fw-semibold text-truncate"
                            style={{
                              maxWidth: '200px',
                              color: 'var(--erp-text-main)',
                            }}
                          >
                            {t.companyId?.company ||
                              t.companyName ||
                              'Enterprise Client'}
                          </div>
                          <div
                            className="text-muted small text-truncate"
                            style={{ maxWidth: '200px' }}
                          >
                            {t.contactPerson || 'Site Contact'}{' '}
                            {t.phoneNumber ? `(${t.phoneNumber})` : ''}
                          </div>
                        </td>

                        {/* Unit & Dynamic Specifications */}
                        <td>
                          <span
                            className="erp-badge erp-badge-neutral mb-1"
                            style={{ fontSize: '0.72rem' }}
                          >
                            {t.unit || 'Plant'}
                          </span>
                          {(t.hp || t.rpm) && (
                            <div
                              className="text-muted small"
                              style={{ fontSize: '0.72rem' }}
                            >
                              {t.hp ? `${t.hp} HP` : ''}{' '}
                              {t.rpm ? `• ${t.rpm} RPM` : ''}
                            </div>
                          )}
                          {t.millName && (
                            <div
                              className="text-muted small text-truncate"
                              style={{ maxWidth: '160px', fontSize: '0.72rem' }}
                            >
                              Mill: <strong>{t.millName}</strong>
                            </div>
                          )}
                        </td>

                        {/* Issue Subject */}
                        <td>
                          <div
                            className="fw-medium text-truncate"
                            style={{ maxWidth: '220px' }}
                          >
                            {t.subject || '—'}
                          </div>
                          <small
                            className="text-muted text-truncate d-block"
                            style={{ maxWidth: '220px' }}
                          >
                            {t.description || 'No description logged'}
                          </small>
                        </td>

                        {/* Working Duration (Created Date, Start, Stop & Total) */}
                        <td>
                          <TicketWorkingDuration
                            ticket={t}
                            currentTime={currentTime}
                          />
                        </td>

                        {/* Status */}
                        <td>
                          <StatusBadge status={t.status || 'Pending'} size="sm" />
                        </td>

                        {/* Actions */}
                        <td className="text-end">
                          <div className="d-inline-flex align-items-center gap-1.5">
                            {/* View Audit Details Button */}
                            <button
                              type="button"
                              className="btn btn-outline-secondary btn-sm p-1"
                              onClick={() => setDetailTicketTarget(t)}
                              title="View full ticket details & service photos"
                            >
                              <Eye size={14} />
                            </button>

                            <PermissionGate module="tickets" action="edit">
                              {/* Start Ticket Button (Only for Pending/Open) */}
                              {isPending && (
                                <button
                                  type="button"
                                  className="erp-btn erp-btn-success erp-btn-sm"
                                  onClick={() => setStartTicketTarget(t)}
                                  title="Start GPS service tracking"
                                >
                                  <Play size={13} fill="currentColor" /> Start Ticket
                                </button>
                              )}

                              {/* Stop Ticket Button (Only for In Progress) */}
                              {isRunning && (
                                <button
                                  type="button"
                                  className="erp-btn erp-btn-danger erp-btn-sm"
                                  onClick={() => setStopTicketTarget(t)}
                                  title="Stop service & calculate working hours"
                                >
                                  <Square size={13} fill="currentColor" /> Stop Ticket
                                </button>
                              )}

                              {/* Completed Status Checkmark */}
                              {isCompleted && (
                                <span
                                  className="badge bg-success-subtle text-success border border-success d-inline-flex align-items-center gap-1 py-1 px-2"
                                  style={{ fontSize: '0.72rem' }}
                                >
                                  <CheckSquare size={12} /> Completed
                                </span>
                              )}
                            </PermissionGate>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* ── Table Pagination ── */}
          {pagination.totalPages > 1 && (
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 p-3 erp-card mt-3">
              <div className="text-muted small">
                Showing{' '}
                <span className="fw-bold text-dark">
                  {pagination.total > 0 ? (page - 1) * pageSize + 1 : 0}
                </span>{' '}
                to{' '}
                <span className="fw-bold text-dark">
                  {Math.min(page * pageSize, pagination.total)}
                </span>{' '}
                of <span className="fw-bold text-dark">{pagination.total}</span> tickets
              </div>

              <div className="d-flex align-items-center gap-1">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary px-2.5 py-1 rounded-2"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(p - 1, 1))}
                >
                  <ChevronLeft size={14} className="me-1" /> Prev
                </button>

                <div className="d-flex align-items-center gap-1 mx-1">
                  {Array.from({ length: pagination.totalPages }, (_, i) => i + 1)
                    .filter(
                      (p) =>
                        p === 1 ||
                        p === pagination.totalPages ||
                        Math.abs(p - page) <= 1
                    )
                    .map((p, idx, arr) => (
                      <React.Fragment key={p}>
                        {idx > 0 && arr[idx - 1] !== p - 1 && (
                          <span className="px-1 text-muted small">...</span>
                        )}
                        <button
                          type="button"
                          className={`btn btn-sm px-2.5 py-1 rounded-2 fw-semibold ${
                            p === page
                              ? 'btn-primary text-white'
                              : 'btn-outline-secondary'
                          }`}
                          style={{ minWidth: '32px' }}
                          onClick={() => setPage(p)}
                        >
                          {p}
                        </button>
                      </React.Fragment>
                    ))}
                </div>

                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary px-2.5 py-1 rounded-2"
                  disabled={page >= pagination.totalPages || loading}
                  onClick={() => setPage((p) => Math.min(p + 1, pagination.totalPages))}
                >
                  Next <ChevronRight size={14} className="ms-1" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* ── Book Ticket Modal ── */}
      <TicketBookingModal
        show={openBookingModal}
        companies={companies}
        initialCompanyId={location.state?.selectedCompanyId}
        onClose={() => setOpenBookingModal(false)}
        onCreated={() => {
          fetchData();
        }}
      />

      {/* ── Start Ticket GPS Modal ── */}
      <StartTicketModal
        show={!!startTicketTarget}
        ticket={startTicketTarget}
        onClose={() => setStartTicketTarget(null)}
        onStarted={() => {
          fetchData();
        }}
      />

      {/* ── Stop Ticket GPS & Remarks Modal ── */}
      <StopTicketModal
        show={!!stopTicketTarget}
        ticket={stopTicketTarget}
        onClose={() => setStopTicketTarget(null)}
        onStopped={() => {
          fetchData();
        }}
      />

      {/* ── Ticket Detail Audit Modal ── */}
      <TicketDetailModal
        show={!!detailTicketTarget}
        ticket={detailTicketTarget}
        onClose={() => setDetailTicketTarget(null)}
        onRefresh={() => {
          fetchData();
          if (detailTicketTarget) {
            erpApi.getTicketById(detailTicketTarget._id).then((res) => {
              const updated = res?.data?.data || res?.data;
              if (updated) setDetailTicketTarget(updated);
            });
          }
        }}
      />
    </div>
  );
};

export default TicketDashboard;
