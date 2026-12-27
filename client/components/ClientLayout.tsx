'use client';

import { useState, useEffect, useRef, useMemo, memo, useCallback } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ToastContainer, toast } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { useAuth } from '@/contexts/AuthContext';
import { requestMobileNotificationPermissions, triggerNativeDeviceNotification, setupNativeNotificationActionListener } from '@/utils/nativeNotifications';
import { installMobilePrint } from '@/utils/nativePrint';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { AnnouncementPopup } from '@/components/announcements/AnnouncementPopup';
import { GlobalSearch } from '@/components/GlobalSearch';

if (typeof window !== 'undefined') {
  installMobilePrint();
}

const API = process.env.NEXT_PUBLIC_API_URL || "https://shaheenschool.onrender.com";

function GlobalNotificationRunner({ user }: { user: any }) {
  const router = useRouter();
  const notifiedIdsRef = useRef<Set<number>>(new Set());
  const isInitialPollRef = useRef(true);

  useEffect(() => {
    if (!user) return;

    notifiedIdsRef.current.clear();
    isInitialPollRef.current = true;

    // 1. Request permissions & setup native Android channel
    requestMobileNotificationPermissions();

    // 2. Attach native action listener to navigate on notification tap
    setupNativeNotificationActionListener((url) => {
      if (url) {
        const isStudent = (user?.role_name || '').toLowerCase().includes('student') || user?.dashboard_access === 'student';
        if (isStudent && (url.startsWith('/fees/collect') || url.startsWith('/students/profile'))) {
          router.push('/');
        } else {
          router.push(url);
        }
      }
    });

    // 3. Polling runner for real-time background notifications across all pages
    const pollNotifications = async () => {
      try {
        const params = new URLSearchParams();
        if (user.id) params.append('user_id', String(user.id));
        if (user.role_name) params.append('role', user.role_name);
        if (user.family_id) params.append('family_id', String(user.family_id));
        if (user.student_id) params.append('student_id', String(user.student_id));

        const res = await fetch(`${API}/notifications?${params.toString()}&limit=20`);
        if (res.ok) {
          const data = await res.json();
          const list = data.notifications || [];
          
          if (isInitialPollRef.current) {
            // Seed current unread IDs so we only alert for fresh incoming notices
            for (const n of list) {
              notifiedIdsRef.current.add(n.id);
            }
            isInitialPollRef.current = false;
          } else {
            for (const n of list) {
              if (!n.is_read && !notifiedIdsRef.current.has(n.id)) {
                notifiedIdsRef.current.add(n.id);
                triggerNativeDeviceNotification(n.id, n.title, n.message, n.link);
              }
            }
          }
        }
      } catch (e) { }
    };

    pollNotifications();
    const interval = setInterval(pollNotifications, 12000);
    return () => clearInterval(interval);
  }, [user, router]);

  return null;
}

function useAutoBackup(isLoggedIn: boolean) {
  useEffect(() => {
    if (!isLoggedIn) return;

    let timeoutId: ReturnType<typeof setTimeout>;

    const checkAndSchedule = async () => {
      try {
        const res = await fetch(`${API}/system`);
        const settings = await res.json();

        const enabledSetting = settings.find((s: any) => s.setting_key === 'auto_backup_enabled');
        const timeSetting = settings.find((s: any) => s.setting_key === 'backup_time');

        if (enabledSetting?.setting_value === 'true' && timeSetting?.setting_value) {
          const [hour, minute] = timeSetting.setting_value.split(':');

          const scheduleNextCheck = () => {
            const now = new Date();
            const target = new Date();
            target.setHours(parseInt(hour, 10), parseInt(minute, 10), 0, 0);

            // If the time has already passed today, schedule for tomorrow
            if (target.getTime() <= now.getTime()) {
              target.setDate(target.getDate() + 1);
            }

            const delay = target.getTime() - now.getTime();
            timeoutId = setTimeout(async () => {
              // Time has arrived! Trigger backup creation and download
              try {
                const createRes = await fetch(`${API}/system/backups/create`, { method: 'POST' });
                const data = await createRes.json();
                if (createRes.ok && data.message && data.message.includes('success')) {
                  // The API response might not return filename directly but the scheduler returns `{message: 'Backup completed successfully...'}`, wait, let's check what /create returns.
                  // Actually, fetchBackups() gets the list. The easiest is to just hit /system/backups to get the latest file.
                  const listRes = await fetch(`${API}/system/backups`);
                  const list = await listRes.json();
                  if (list && list.length > 0) {
                    const latest = list[0].name; // Assuming sorted by latest
                    // Trigger download
                    const a = document.createElement('a');
                    a.href = `${API}/system/backups/download/${latest}`;
                    a.download = latest;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    toast.success('Auto-backup triggered and downloading!');
                  }
                }
              } catch (e) {
                console.error("Auto backup download failed", e);
              }
              // Schedule for next day
              scheduleNextCheck();
            }, delay);
          };

          scheduleNextCheck();
        }
      } catch (err) {
        console.error("Failed to fetch settings for auto backup", err);
      }
    };

    checkAndSchedule();

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [isLoggedIn]);
}

type SubItem = { label: string; href: string };
type NavGroup = { key: string; label: string; icon: string; href: string; permission?: string; subs?: SubItem[] };

const NAV_GROUPS: NavGroup[] = [
  { key: 'dashboard', label: 'Dashboard', icon: 'bi-speedometer2', href: '/' },
  {
    key: 'students', label: 'Students', icon: 'bi-people-fill', href: '/students/details', permission: 'students',
    subs: [{ label: 'New Admission', href: '/students/admission' }, { label: 'Import Students', href: '/students/import' }, { label: 'Students Details', href: '/students/details' }, { label: 'Family Directory', href: '/students/families' }, { label: 'School Cards', href: '/students/id-cards' }]
  },
  {
    key: 'academic', label: 'Academic', icon: 'bi-mortarboard-fill', href: '/academic/classes', permission: 'academic',
    subs: [{ label: 'Class Setting', href: '/academic/classes' }, { label: 'Section Setting', href: '/academic/sections' }, { label: 'Subject Setting', href: '/academic/subjects' }, { label: 'Teacher Assign', href: '/academic/teachers' }, { label: 'Student Promotion', href: '/academic/promotion' }]
  },
  {
    key: 'hrm', label: 'HR Management', icon: 'bi-person-badge-fill', href: '/hrm', permission: 'hrm',
    subs: [{ label: 'Departments', href: '/hrm/departments' }, { label: 'Employees', href: '/hrm/employees' }, { label: 'Staff Cards', href: '/hrm/id-cards' }]
  },
  {
    key: 'examination', label: 'Examination', icon: 'bi-clipboard-check-fill', href: '/examination/marks', permission: '__exam__',
    subs: [{ label: 'Marks Entry', href: '/examination/marks' }, { label: 'Result Card', href: '/examination/result-card' }, { label: 'Marks Sheet', href: '/examination/marks-sheet' }, { label: 'Test Marking', href: '/examination/test-marking' }, { label: 'Marks Approval & Publishing', href: '/examination/approvals' }]
  },
  {
    key: 'planning', label: 'Planning', icon: 'bi-journal-richtext', href: '/planning/papers', permission: 'planning',
    subs: [
      { label: 'New File', href: '/planning/papers/new' },
      { label: 'Review File', href: '/planning/papers' },
      { label: 'File Approval', href: '/planning/papers/approvals' },
      { label: 'Print File', href: '/planning/papers/print' },
      { label: 'Templates', href: '/planning/templates' },
      { label: 'Timetable Builder', href: '/planning/timetable' },
      { label: 'Timetable View', href: '/planning/timetable/view' },
      { label: 'Print Timetable', href: '/planning/timetable/print' },
    ]
  },
  {
    key: 'live', label: 'Online Class', icon: 'bi-camera-video-fill', href: '/live-classes', permission: 'live',
    subs: [
      { label: 'Settings', href: '/live-classes/settings' },
      { label: 'Create Live Class', href: '/live-classes/create' },
      { label: 'Class List', href: '/live-classes' },
    ]
  },
  {
    key: 'expenses', label: 'Expenses', icon: 'bi-wallet2', href: '/expenses/list', permission: 'expenses',
    subs: [{ label: 'Add Expense', href: '/expenses/add' }, { label: 'Expense List', href: '/expenses/list' }, { label: 'Categories', href: '/expenses/categories' }]
  },
  {
    key: 'income', label: 'Income', icon: 'bi-cash-stack', href: '/income/list', permission: 'income',
    subs: [{ label: 'Add Income', href: '/income/add' }, { label: 'Income List', href: '/income/list' }, { label: 'Income Heads', href: '/income/heads' }]
  },
  {
    key: 'fees', label: 'Fee Management', icon: 'bi-bank', href: '/fees/generate', permission: 'fees',
    subs: [{ label: 'Generate Slips', href: '/fees/generate' }, { label: 'Print Slips', href: '/fees/print' }, { label: 'Collect Fee', href: '/fees/collect' }, { label: 'Admission Fees', href: '/fees/admission' }, { label: 'Exam Collection', href: '/fees/exam-collection' }, { label: 'Fee Plans', href: '/fees/plans' }, { label: 'Fee Heads', href: '/fees/heads' }, { label: 'OP Balance', href: '/fees/opening-balance' }]
  },
  {
    key: 'attendance', label: 'Attendance', icon: 'bi-calendar-check-fill', href: '/attendance/students', permission: 'attendance',
    subs: [
      { label: 'Student Attendance', href: '/attendance/students' },
      { label: 'Student History', href: '/attendance/students/history' },
      { label: 'Staff Attendance', href: '/attendance/staff' },
      { label: 'Staff History', href: '/attendance/staff/history' },
      { label: 'QR Scan', href: '/attendance/scan' },
      { label: 'QR Settings', href: '/attendance/settings/qr' },
      { label: 'Attendance Settings', href: '/attendance/settings/students' }
    ]
  },
  {
    key: 'announcements', label: 'Announcements', icon: 'bi-megaphone-fill', href: '/announcements', permission: 'announcements',
    subs: [
      { label: 'Announcement Board', href: '/announcements' },
      { label: 'Create Announcement', href: '/announcements/create' }
    ]
  },
  {
    key: 'reports', label: 'Reports', icon: 'bi-bar-chart-fill', href: '/reports/monthly', permission: 'reports',
    subs: [{ label: 'Monthly Report', href: '/reports/monthly' }, { label: 'Student Report', href: '/reports/students' }, { label: 'Results Report', href: '/reports/results' }, { label: 'Expense Report', href: '/reports/expenses' }, { label: 'Income Report', href: '/reports/income' }, { label: 'Family Fee Report', href: '/reports/family-fee' }, { label: 'Defaulters Report', href: '/reports/defaulters' }, { label: 'Admission Report', href: '/reports/admission' }]
  },
  {
    key: 'settings', label: 'Settings', icon: 'bi-gear-fill', href: '/settings', permission: 'settings',
    subs: [{ label: 'General Info', href: '/settings/general' }, { label: 'Academic Setup', href: '/settings/academic' }, { label: 'User Roles', href: '/settings/roles' }, { label: 'System Users', href: '/settings/users' }, { label: 'System Config', href: '/settings/system' }]
  },
];

const NAV_PERMISSION_MAP: Record<string, string> = {
  '/students/admission': 'students.admission',
  '/students/import': 'students.import',
  '/students/details': 'students.details',
  '/students/families': 'students.families',
  '/students/id-cards': 'students.id-cards',
  '/academic/classes': 'academic.classes',
  '/academic/sections': 'academic.sections',
  '/academic/subjects': 'academic.subjects',
  '/academic/teachers': 'academic.teachers',
  '/academic/promotion': 'academic.promotion',
  '/examination/marks': 'academic.examination',
  '/examination/result-card': 'academic.result-card',
  '/examination/marks-sheet': 'academic.marks-sheet',
  '/examination/test-marking': 'academic.examination.test-marking',
  '/examination/approvals': 'academic.examination.approvals',
  '/planning': 'planning.papers',
  '/planning/papers': 'planning.papers',
  '/planning/papers/new': 'planning.papers',
  '/planning/papers/approvals': 'planning.approvals',
  '/planning/papers/print': 'planning.print',
  '/planning/templates': 'planning.templates',
  '/planning/timetable': 'planning.timetable',
  '/planning/timetable/view': 'planning.timetable-view',
  '/planning/timetable/print': 'planning.timetable-print',
  '/live-classes': 'live.classes',
  '/live-classes/create': 'live.create',
  '/live-classes/settings': 'live.settings',
  '/hrm/departments': 'hrm.departments',
  '/hrm/employees': 'hrm.employees',
  '/hrm/id-cards': 'hrm.id-cards',
  '/expenses/add': 'expenses.add',
  '/expenses/list': 'expenses.list',
  '/expenses/categories': 'expenses.categories',
  '/expenses/edit': 'expenses.edit',
  '/income/add': 'income.add',
  '/income/list': 'income.list',
  '/income/heads': 'income.heads',
  '/income/edit': 'income.edit',
  '/fees/generate': 'fees.generate',
  '/fees/print': 'fees.print',
  '/fees/collect': 'fees.collect',
  '/fees/admission': 'fees.admission',
  '/fees/exam-collection': 'fees.exam-collection',
  '/fees/plans': 'fees.plans',
  '/fees/heads': 'fees.heads',
  '/fees/opening-balance': 'fees.opening-balance',
  '/attendance/students': 'attendance.students',
  '/attendance/students/history': 'attendance.students.history',
  '/attendance/staff': 'attendance.staff',
  '/attendance/staff/history': 'attendance.staff.history',
  '/attendance/scan': 'attendance.scan',
  '/attendance/settings': 'attendance.settings',
  '/attendance/settings/students': 'attendance.settings',
  '/attendance/settings/qr': 'attendance.settings',
  '/announcements': 'announcements.list',
  '/announcements/create': 'announcements.create',
  '/announcements/edit': 'announcements.create',
  '/reports/monthly': 'reports.monthly',
  '/reports/students': 'reports.students',
  '/reports/results': 'reports.results',
  '/reports/expenses': 'reports.expenses',
  '/reports/income': 'reports.income',
  '/reports/family-fee': 'reports.family-fee',
  '/reports/defaulters': 'reports.defaulters',
  '/reports/admission': 'reports.admission',
  '/settings/general': 'settings.general',
  '/settings/academic': 'settings.academic',
  '/settings/roles': 'settings.roles',
  '/settings/users': 'settings.users',
  '/settings/system': 'settings.system',
};

const SUB_ICON_MAP: Record<string, string> = {
  '/': 'bi-house-door-fill',
  '/students/admission': 'bi-person-plus-fill',
  '/students/import': 'bi-file-earmark-arrow-up-fill',
  '/students/details': 'bi-person-lines-fill',
  '/students/families': 'bi-people-fill',
  '/students/id-cards': 'bi-person-badge-fill',
  '/academic/classes': 'bi-building-fill',
  '/academic/sections': 'bi-diagram-3-fill',
  '/academic/subjects': 'bi-book-half',
  '/academic/teachers': 'bi-person-workspace',
  '/academic/promotion': 'bi-graph-up-arrow',
  '/hrm/departments': 'bi-diagram-2-fill',
  '/hrm/employees': 'bi-person-vcard-fill',
  '/hrm/id-cards': 'bi-person-badge',
  '/examination/marks': 'bi-pencil-square',
  '/examination/result-card': 'bi-award-fill',
  '/examination/marks-sheet': 'bi-file-earmark-spreadsheet-fill',
  '/examination/test-marking': 'bi-check2-square',
  '/examination/approvals': 'bi-patch-check-fill',
  '/planning': 'bi-journal-richtext',
  '/planning/papers/new': 'bi-file-earmark-plus-fill',
  '/planning/papers': 'bi-file-earmark-text-fill',
  '/planning/papers/approvals': 'bi-shield-check',
  '/planning/papers/print': 'bi-printer-fill',
  '/planning/templates': 'bi-file-earmark-richtext-fill',
  '/planning/timetable': 'bi-calendar3',
  '/planning/timetable/view': 'bi-grid-3x3-gap-fill',
  '/planning/timetable/print': 'bi-file-earmark-spreadsheet-fill',
  '/live-classes': 'bi-list-ul',
  '/live-classes/create': 'bi-camera-video-fill',
  '/live-classes/settings': 'bi-sliders2',
  '/expenses/add': 'bi-plus-circle-fill',
  '/expenses/list': 'bi-receipt',
  '/expenses/categories': 'bi-tags-fill',
  '/income/add': 'bi-plus-circle-fill',
  '/income/list': 'bi-cash-stack',
  '/income/heads': 'bi-tags-fill',
  '/fees/generate': 'bi-file-earmark-plus-fill',
  '/fees/print': 'bi-printer-fill',
  '/fees/collect': 'bi-cash-coin',
  '/fees/admission': 'bi-currency-exchange',
  '/fees/exam-collection': 'bi-journal-check',
  '/fees/plans': 'bi-card-checklist',
  '/fees/heads': 'bi-list-columns-reverse',
  '/fees/opening-balance': 'bi-wallet-fill',
  '/attendance/students': 'bi-person-check-fill',
  '/attendance/students/history': 'bi-clock-history',
  '/attendance/staff': 'bi-person-badge-fill',
  '/attendance/staff/history': 'bi-calendar2-week-fill',
  '/attendance/scan': 'bi-qr-code-scan',
  '/attendance/settings/qr': 'bi-qr-code',
  '/attendance/settings/students': 'bi-sliders2',
  '/announcements': 'bi-megaphone-fill',
  '/announcements/create': 'bi-plus-circle-fill',
  '/reports/monthly': 'bi-calendar-month-fill',
  '/reports/students': 'bi-file-person-fill',
  '/reports/results': 'bi-trophy-fill',
  '/reports/expenses': 'bi-pie-chart-fill',
  '/reports/income': 'bi-graph-up-arrow',
  '/reports/family-fee': 'bi-journal-text',
  '/reports/defaulters': 'bi-exclamation-diamond-fill',
  '/reports/admission': 'bi-bar-chart-steps',
  '/settings/general': 'bi-building-gear',
  '/settings/academic': 'bi-calendar-range-fill',
  '/settings/roles': 'bi-shield-lock-fill',
  '/settings/users': 'bi-person-fill-gear',
  '/settings/system': 'bi-cpu-fill',
};

const MODULE_ACCENT_MAP: Record<string, { bg: string; color: string }> = {
  dashboard: { bg: 'rgba(33, 94, 97, 0.12)', color: '#215E61' },
  students: { bg: 'rgba(37, 99, 235, 0.11)', color: '#2563eb' },
  academic: { bg: 'rgba(124, 58, 237, 0.11)', color: '#7c3aed' },
  hrm: { bg: 'rgba(8, 145, 178, 0.11)', color: '#0891b2' },
  examination: { bg: 'rgba(217, 119, 6, 0.12)', color: '#d97706' },
  planning: { bg: 'rgba(33, 94, 97, 0.12)', color: '#215E61' },
  live: { bg: 'rgba(254, 127, 45, 0.13)', color: '#FE7F2D' },
  expenses: { bg: 'rgba(220, 38, 38, 0.10)', color: '#dc2626' },
  income: { bg: 'rgba(22, 163, 74, 0.11)', color: '#16a34a' },
  fees: { bg: 'rgba(22, 163, 74, 0.11)', color: '#16a34a' },
  attendance: { bg: 'rgba(254, 127, 45, 0.13)', color: '#e86a17' },
  announcements: { bg: 'rgba(2, 132, 199, 0.12)', color: '#0284c7' },
  reports: { bg: 'rgba(79, 70, 229, 0.11)', color: '#4f46e5' },
  settings: { bg: 'rgba(71, 85, 105, 0.11)', color: '#475569' },
};

function getInitials(name: string) {
  return name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
}

// ─────────────────────────────────────────────────────────────────────────────
// SidebarInner ALL sidebar state lives HERE so toggling never re-renders main
// ─────────────────────────────────────────────────────────────────────────────
type SidebarProps = {
  user: { full_name: string; role_name: string } | null;
  isLoggedIn: boolean;
  logout: () => void;
  hasPermission: (key: string) => boolean;
  schoolSettings: { school_name: string; logo_url: string; tagline: string };
};

const SidebarInner = memo(function SidebarInner({ user, isLoggedIn, logout, hasPermission, schoolSettings }: SidebarProps) {
  // pathname lives HERE not passed as prop so parent re-renders never break memo
  const pathname = usePathname() || '/';

  // ── Navigation loading overlay (dots) ────────────────────────────────────
  const [navLoading, setNavLoading] = useState(false);
  const [navDone, setNavDone] = useState(false);
  const navDoneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // When pathname actually changes → play the "done" animation then hide bar
  useEffect(() => {
    if (!navLoading) return;
    setNavDone(true);
    setNavLoading(false);
    if (navDoneTimer.current) clearTimeout(navDoneTimer.current);
    navDoneTimer.current = setTimeout(() => setNavDone(false), 240);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const startNav = useCallback(() => {
    setNavDone(false);
    setNavLoading(true);
  }, []);
  // activePath is set IMMEDIATELY on click so the highlight moves before the
  // page finishes loading. pathname useEffect keeps it in sync on forward/back.
  const [activePath, setActivePath] = useState(pathname);
  useEffect(() => { setActivePath(pathname); }, [pathname]);

  const [open, setOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore saved pin preference on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem('sidebar_pinned');
      if (saved === 'true') {
        setIsPinned(true);
      }
    } catch {}
  }, []);

  const togglePin = useCallback(() => {
    setIsPinned(prev => {
      const next = !prev;
      try {
        localStorage.setItem('sidebar_pinned', String(next));
      } catch {}
      return next;
    });
  }, []);

  const handleMouseEnter = useCallback(() => {
    if (isMobile) return;
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setIsHovered(true);
  }, [isMobile]);

  const handleMouseLeave = useCallback(() => {
    if (isMobile) return;
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      setIsHovered(false);
    }, 120);
  }, [isMobile]);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    };
  }, []);

  const [openMenu, setOpenMenu] = useState<string | null>(() => {
    // initialise synchronously so there's no delayed openMenu flash
    const g = NAV_GROUPS.find(g => {
      if (g.key === 'dashboard') return pathname === '/';
      return g.subs ? g.subs.some(s => pathname === s.href || pathname.startsWith(s.href + '/'))
        : pathname.startsWith(g.href);
    });
    return g?.key ?? null;
  });
  const [sheetOpen, setSheetOpen] = useState(false);

  // Close animated bottom sheet on route change or Escape
  useEffect(() => {
    setSheetOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSheetOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheetOpen]);

  // Responsive: track mobile breakpoint
  useEffect(() => {
    const handle = () => {
      const m = window.innerWidth <= 991;
      setIsMobile(m);
      if (m) {
        setOpen(false);
      }
    };
    handle();
    window.addEventListener('resize', handle);
    return () => window.removeEventListener('resize', handle);
  }, []);

  // Stable refs so inline-arrow callbacks in JSX don't break memo
  const logoutRef = useRef(logout); logoutRef.current = logout;
  const permRef = useRef(hasPermission); permRef.current = hasPermission;

  const canSeeRoute = useCallback((href: string) => {
    const permissionKey = NAV_PERMISSION_MAP[href];
    if (!permissionKey) return false;
    return permRef.current(permissionKey);
  }, []);

  // Pre-compute which groups to show only re-runs when permissions change
  const visibleGroups = useMemo(
    () => NAV_GROUPS.map(g => {
      if (g.key === 'dashboard') return g;

      const visibleSubs = g.subs?.filter(sub => canSeeRoute(sub.href)) ?? [];

      if (visibleSubs.length === 0) {
        return null;
      }

      return { ...g, subs: visibleSubs };
    }).filter(Boolean) as NavGroup[],
    [canSeeRoute]
  );

  // Calculated quick dock items for iPhone-style floating bottom bar (max 4 links + right-most Modules button)
  const dockQuickItems = useMemo(() => {
    const priorityPool = [
      { href: '/fees/collect', label: 'Collect Fee', icon: 'bi-cash-coin' },
      { href: '/attendance/students', label: 'Student Att.', icon: 'bi-person-check-fill' },
      { href: '/attendance/staff', label: 'Staff Att.', icon: 'bi-person-badge-fill' },
      { href: '/students/details', label: 'Students', icon: 'bi-people-fill' },
      { href: '/examination/marks', label: 'Marks', icon: 'bi-pencil-square' },
      { href: '/announcements', label: 'Announce', icon: 'bi-megaphone-fill' },
      { href: '/fees/generate', label: 'Vouchers', icon: 'bi-receipt-cutoff' },
      { href: '/reports/monthly', label: 'Reports', icon: 'bi-bar-chart-line-fill' },
      { href: '/expenses/list', label: 'Expenses', icon: 'bi-wallet2' },
      { href: '/income/list', label: 'Income', icon: 'bi-cash-stack' },
      { href: '/settings/general', label: 'Settings', icon: 'bi-gear-fill' },
    ];
    const picks = priorityPool.filter(item => canSeeRoute(item.href)).slice(0, 3);
    return [
      { href: '/', label: 'Home', icon: 'bi-house-door-fill' },
      ...picks,
    ];
  }, [canSeeRoute]);

  const currentPageLabel = useMemo(() => {
    if (activePath === '/') return 'Dashboard';
    let best: { label: string; href: string } | null = null;
    for (const g of NAV_GROUPS) {
      if (g.subs) {
        for (const s of g.subs) {
          if (activePath === s.href || activePath.startsWith(s.href + '/')) {
            if (!best || s.href.length > best.href.length) best = s;
          }
        }
      } else if (g.href && (activePath === g.href || activePath.startsWith(g.href + '/'))) {
        if (!best || g.href.length > best.href.length) best = { label: g.label, href: g.href };
      }
    }
    return best?.label || schoolSettings.tagline || 'School Portal';
  }, [activePath, schoolSettings.tagline]);

  const closeMobile = useCallback(() => { if (isMobile) setOpen(false); }, [isMobile]);

  // Uses activePath (optimistic) so highlight changes on click, not on nav-complete
  const isActive = useCallback((g: NavGroup) => {
    if (g.key === 'dashboard') return activePath === '/';
    return g.subs ? g.subs.some(s => activePath === s.href || activePath.startsWith(s.href + '/'))
      : activePath.startsWith(g.href);
  }, [activePath]);

  const handleGroup = useCallback((g: NavGroup) => {
    if (!g.subs) { closeMobile(); return; }
    setOpenMenu(prev => prev === g.key ? null : g.key);
  }, [closeMobile]);

  // Navigate to a sub-item: update active state immediately (no waiting for pathname)
  const handleSubClick = useCallback((href: string) => {
    setActivePath(href);
    startNav();
    if (isMobile) setOpen(false);
  }, [isMobile, startNav]);

  // Navigate to a top-level link item: set both active path and open menu key
  const handleLinkClick = useCallback((g: NavGroup) => {
    setActivePath(g.href);
    setOpenMenu(g.key);
    startNav();
    if (isMobile) setOpen(false);
  }, [isMobile, startNav]);

  const expanded = isMobile ? open : (isPinned || isHovered);
  const showSidebarContent = isMobile || expanded;

  return (
    <>
      {/* Navigation loading overlay */}
      {(navLoading || navDone) && (
        <div className={`nav-overlay${navDone ? ' nav-overlay-out' : ''}`}>
          <div className="nav-dots">
            <div className="nav-dot" />
            <div className="nav-dot" />
            <div className="nav-dot" />
          </div>
        </div>
      )}

      {/* Mobile iPhone-style frosted top bar */}
      <header className="sl-topbar">
        <button
          type="button"
          onClick={() => { setSheetOpen(false); setOpen(true); }}
          className="sl-hamburger"
          aria-label="Open Navigation Drawer"
        >
          <i className="bi bi-list" />
        </button>
        <Link href="/" onClick={() => { setActivePath('/'); startNav(); }} className="sl-topbar-center" style={{ textDecoration: 'none' }}>
          {schoolSettings.logo_url ? (
            <img src={schoolSettings.logo_url} alt="Logo" className="sl-topbar-logo" />
          ) : (
            <span className="sl-topbar-logo-emoji">🏫</span>
          )}
          <div className="sl-topbar-titles">
            <span className="sl-topbar-brand">{schoolSettings.school_name}</span>
            <span className="sl-topbar-sub">{currentPageLabel}</span>
          </div>
        </Link>
        <div className="sl-topbar-right">
          <GlobalSearch variant="mobile" />
          <NotificationBell variant="light" />
        </div>
      </header>

      {/* Mobile overlay (always mounted on mobile for smooth fade in/out) */}
      {isMobile && <div className={`sl-overlay${open ? ' is-open' : ''}`} onClick={() => setOpen(false)} aria-hidden={!open} />}

      {/* ══════ SIDEBAR ══════ */}
      <aside
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className={`sl-sidebar ${expanded ? 'sl-open' : 'sl-closed'} ${isMobile ? 'sl-mobile' : 'sl-desktop'}`}
      >

        {/* Header — mobile drawer only; desktop brand lives in sl-desk-bar */}
        <div className="sl-header">
          <div className="sl-brand">
            {schoolSettings.logo_url ? (
              <div className="sl-brand-logo" style={{ width: 34, height: 34, minWidth: 34, borderRadius: '50%', background: '#fff', border: '1.5px solid rgba(255,255,255,0.2)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <img src={schoolSettings.logo_url} alt="Logo" style={{ width: '100%', height: '100%', objectFit: 'contain', padding: 2 }} />
              </div>
            ) : (
              <div className="sl-brand-logo" style={{ width: 34, height: 34, minWidth: 34, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: '1.4rem' }}>
                🏫
              </div>
            )}
            <div className="sl-brand-text">
              <span className="sl-brand-name">{schoolSettings.school_name}</span>
              <span className="sl-brand-sub">{schoolSettings.tagline || 'School Management'}</span>
            </div>
          </div>
          {isMobile && (
            <button type="button" onClick={() => setOpen(false)} className="sl-toggle" title="Close Menu">
              <i className="bi bi-x-lg" />
            </button>
          )}
        </div>

        <div className="sl-sep sl-sep-header" />

        {/* Nav */}
        <nav className="sl-nav">
          {visibleGroups.map(g => {
            const active = isActive(g);
            const isOpen = openMenu === g.key;
            const hasSubs = !!g.subs;
            return (
              <div key={g.key} className="sl-group">
                {hasSubs ? (
                  <button
                    className={`sl-item${active ? ' sl-active' : ''}`}
                    onClick={() => handleGroup(g)}
                    title={!expanded ? g.label : undefined}
                  >
                    <i className={`bi ${g.icon} sl-icon`} />
                    {showSidebarContent && <span className="sl-label">{g.label}</span>}
                    {showSidebarContent && <i className={`bi bi-chevron-down sl-chevron${isOpen ? ' sl-chevron-open' : ''}`} />}
                  </button>
                ) : (
                  <Link href={g.href} onClick={() => handleLinkClick(g)} style={{ textDecoration: 'none', display: 'block' }}>
                    <div className={`sl-item${active ? ' sl-active' : ''}`} title={!expanded ? g.label : undefined}>
                      <i className={`bi ${g.icon} sl-icon`} />
                      {showSidebarContent && <span className="sl-label">{g.label}</span>}
                    </div>
                  </Link>
                )}
                {hasSubs && showSidebarContent && isOpen && (
                  <ul className="sl-sub">
                    {g.subs!.map(s => (
                      <li key={s.href}>
                        <Link href={s.href} onClick={() => handleSubClick(s.href)} style={{ textDecoration: 'none', display: 'block' }}>
                          <div className={`sl-sub-item${activePath === s.href ? ' sl-sub-active' : ''}`}>
                            <span className="sl-dot" />
                            {s.label}
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>

        <div className="sl-sep sl-sep-user" />

        {!isMobile && (
          <div className="sl-dock">
            <button
              type="button"
              onClick={togglePin}
              className={`sl-dock-btn${isPinned ? ' is-pinned' : ''}`}
              title={isPinned ? 'Collapse sidebar' : 'Keep sidebar open'}
              aria-label={isPinned ? 'Collapse sidebar' : 'Keep sidebar open'}
              aria-pressed={isPinned}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3.4" y="4.4" width="17.2" height="15.2" rx="4.2" />
                <rect x="3.4" y="4.4" width="5.4" height="15.2" rx="0" className="sl-dock-rail" />
              </svg>
            </button>
          </div>
        )}

        {/* User zone — mobile drawer only; desktop profile lives in sl-desk-bar */}
        {user && (
          <div className="sl-user">
            <div className="sl-avatar">{getInitials(user.full_name || 'U')}</div>
            <div className="sl-user-info">
              <span className="sl-user-name">{user.full_name}</span>
              <span className="sl-user-role">{user.role_name}</span>
            </div>
            <button onClick={() => logoutRef.current()} className="sl-logout" title="Sign Out">
              <i className="bi bi-box-arrow-right" />
            </button>
          </div>
        )}
      </aside>
      {/* ══════ END SIDEBAR ══════ */}

      {/* Mobile iPhone-style floating bottom dock */}
      <nav className="sl-bottom-nav" aria-label="Mobile Quick Navigation">
        {dockQuickItems.map(item => {
          const active = item.href === '/'
            ? activePath === '/'
            : (activePath === item.href || activePath.startsWith(item.href + '/'));
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => { setActivePath(item.href); setSheetOpen(false); startNav(); }}
              className={`sl-bottom-item${active && !sheetOpen ? ' is-active' : ''}`}
            >
              <span className="sl-bottom-icon-wrap">
                <i className={`bi ${item.icon}`} />
              </span>
              <span className="sl-bottom-label">{item.label}</span>
            </Link>
          );
        })}

        {/* Right-most Modules / All Pages Bottom Sheet trigger */}
        <button
          type="button"
          onClick={() => { setOpen(false); setSheetOpen(prev => !prev); }}
          className={`sl-bottom-item sl-bottom-more${sheetOpen ? ' is-active' : ''}`}
          aria-expanded={sheetOpen}
          aria-label="All Modules"
        >
          <span className="sl-bottom-icon-wrap">
            <i className={`bi ${sheetOpen ? 'bi-x-lg' : 'bi-grid-fill'}`} />
          </span>
          <span className="sl-bottom-label">Modules</span>
        </button>
      </nav>

      {/* Animated Modules Bottom Sheet (section / module wise, icon top + compact label below) */}
      <div
        className={`sl-sheet-backdrop${sheetOpen ? ' is-open' : ''}`}
        onClick={() => setSheetOpen(false)}
        aria-hidden={!sheetOpen}
      />
      <section
        className={`sl-bottom-sheet${sheetOpen ? ' is-open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="All Software Modules"
        aria-hidden={!sheetOpen}
      >
        <div className="sl-sheet-handle-wrap" onClick={() => setSheetOpen(false)}>
          <div className="sl-sheet-handle" />
        </div>

        <div className="sl-sheet-header">
          <div className="sl-sheet-user">
            <div className="sl-sheet-avatar">{getInitials(user?.full_name || 'U')}</div>
            <div style={{ minWidth: 0 }}>
              <div className="sl-sheet-title">Modules &amp; Shortcuts</div>
              <div className="sl-sheet-subtitle">
                {user?.full_name || 'User'} • {user?.role_name || 'Portal'}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {user && (
              <button
                type="button"
                onClick={() => { setSheetOpen(false); logoutRef.current(); }}
                className="sl-sheet-logout-btn"
                title="Sign Out"
              >
                <i className="bi bi-box-arrow-right" />
                <span>Sign Out</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSheetOpen(false)}
              className="sl-sheet-close-btn"
              aria-label="Close Modules Sheet"
            >
              <i className="bi bi-x-lg" />
            </button>
          </div>
        </div>

        <div className="sl-sheet-body">
          {visibleGroups.map(g => {
            const pages = g.subs ? g.subs : [{ label: g.label, href: g.href }];
            const groupActive = isActive(g);
            const accent = MODULE_ACCENT_MAP[g.key] || { bg: 'rgba(33, 94, 97, 0.11)', color: '#215E61' };
            return (
              <div key={g.key} className={`sl-sheet-module${groupActive ? ' is-module-active' : ''}`}>
                <div className="sl-sheet-module-head">
                  <span className="sl-sheet-module-dot" style={{ background: accent.color }} />
                  <span className="sl-sheet-module-title">{g.label}</span>
                  <span className="sl-sheet-module-count">{pages.length}</span>
                </div>
                <div className="sl-sheet-tile-grid">
                  {pages.map(p => {
                    const isCurrent = p.href === '/'
                      ? activePath === '/'
                      : (activePath === p.href || activePath.startsWith(p.href + '/'));
                    const tileIcon = SUB_ICON_MAP[p.href] || g.icon;
                    return (
                      <Link
                        key={p.href}
                        href={p.href}
                        onClick={() => {
                          setActivePath(p.href);
                          setOpenMenu(g.key);
                          setSheetOpen(false);
                          startNav();
                        }}
                        className={`sl-sheet-tile${isCurrent ? ' is-current' : ''}`}
                      >
                        <span
                          className="sl-sheet-tile-icon"
                          style={!isCurrent ? { background: accent.bg, color: accent.color } : undefined}
                        >
                          <i className={`bi ${tileIcon}`} />
                        </span>
                        <span className="sl-sheet-tile-label">{p.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// AuthRedirect the ONLY component allowed to call usePathname().
// Returns null so reconciliation cost is zero on every navigation.
// Isolates pathname subscription so ClientLayout never re-renders on navigation.
// ─────────────────────────────────────────────────────────────────────────────
function AuthRedirect() {
  const { isLoggedIn, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname() || '/';

  useEffect(() => {
    const publicPath = pathname === '/login' || pathname.startsWith('/id-cards/scan/');
    if (!isLoading && !isLoggedIn && !publicPath) {
      router.replace('/login');
    }
  }, [isLoading, isLoggedIn, pathname, router]);

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Layout never re-renders on navigation; only re-renders on login/logout
// ─────────────────────────────────────────────────────────────────────────────
export default function ClientLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoggedIn, isLoading, logout, hasPermission } = useAuth();

  const [schoolSettings, setSchoolSettings] = useState<{ school_name: string; logo_url: string; tagline: string }>({
    school_name: 'Smart School',
    logo_url: '',
    tagline: 'School Management System'
  });
  const [showSplash, setShowSplash] = useState(() => {
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/id-cards/scan/')) return false;
    return true;
  });
  const [splashFading, setSplashFading] = useState(false);

  // Splash screen timer (2.3 seconds)
  useEffect(() => {
    const timer1 = setTimeout(() => setSplashFading(true), 2100);
    const timer2 = setTimeout(() => setShowSplash(false), 2600);
    return () => { clearTimeout(timer1); clearTimeout(timer2); };
  }, []);

  // Fetch school settings unconditionally on mount (BEFORE login & AFTER login)
  useEffect(() => {
    fetch(`${API}/settings`)
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (d && typeof d === 'object') {
          const name = d.school_name || 'Smart School';
          const logo = d.logo_url ? (
            d.logo_url.startsWith('data:') || d.logo_url.startsWith('http')
              ? d.logo_url
              : `${API}${d.logo_url}`
          ) : '';
          const tag = d.tagline || 'School Management System';

          setSchoolSettings({
            school_name: name,
            logo_url: logo,
            tagline: tag
          });

          // Update Document Title
          document.title = `${name} | School Management`;

          // Dynamic Favicon link
          if (logo) {
            let link: HTMLLinkElement | null = document.querySelector("link[rel*='icon']");
            if (!link) {
              link = document.createElement('link');
              link.rel = 'shortcut icon';
              document.getElementsByTagName('head')[0].appendChild(link);
            }
            link.href = logo;

            let appleLink: HTMLLinkElement | null = document.querySelector("link[rel='apple-touch-icon']");
            if (!appleLink) {
              appleLink = document.createElement('link');
              appleLink.rel = 'apple-touch-icon';
              document.getElementsByTagName('head')[0].appendChild(appleLink);
            }
            appleLink.href = logo;
          }

          // Dynamic Meta Application Name
          let appMeta = document.querySelector("meta[name='application-name']");
          if (!appMeta) {
            appMeta = document.createElement('meta');
            appMeta.setAttribute('name', 'application-name');
            document.head.appendChild(appMeta);
          }
          appMeta.setAttribute('content', name);

          let appleMeta = document.querySelector("meta[name='apple-mobile-web-app-title']");
          if (!appleMeta) {
            appleMeta = document.createElement('meta');
            appleMeta.setAttribute('name', 'apple-mobile-web-app-title');
            document.head.appendChild(appleMeta);
          }
          appleMeta.setAttribute('content', name);
        }
      })
      .catch(() => { });
  }, []);

  // Initialize auto backup downloader
  useAutoBackup(isLoggedIn);

  useEffect(() => {
    // Load Bootstrap JS once on mount not on every navigation
    // @ts-ignore
    import('bootstrap/dist/js/bootstrap.bundle.min.js').catch(() => { });
  }, []);

  // Root Splash Screen Element (renders ON TOP OF EVERYTHING on initial load)
  const splashElement = showSplash ? (
    <div className={`app-splash-screen ${splashFading ? 'splash-fade-out' : ''}`}>
      <div className="splash-card">
        <div className="splash-logo-box">
          {schoolSettings.logo_url ? (
            <img src={schoolSettings.logo_url} alt={schoolSettings.school_name} className="splash-logo-img" />
          ) : (
            <span className="splash-logo-emoji">🏫</span>
          )}
        </div>
        <h1 className="splash-title">{schoolSettings.school_name}</h1>
        <p className="splash-subtitle">{schoolSettings.tagline || 'School Management System'}</p>

        <div className="splash-loading-bar">
          <div className="splash-loading-progress" />
        </div>
      </div>
    </div>
  ) : null;

  // Auth still resolving
  if (isLoading) return (
    <>
      {splashElement}
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#1e3545' }}>
        <div className="spinner-border text-light" role="status"><span className="visually-hidden">Loading…</span></div>
      </div>
    </>
  );

  // Not logged in: render children as-is (login page) + Splash Screen BEFORE login!
  if (!isLoggedIn) return (
    <>
      {splashElement}
      <AuthRedirect />
      {children}
      <ToastContainer position="top-right" autoClose={3000} theme="light" />
    </>
  );

  // Authenticated full layout
  return (
    <div className="sl-layout">
      {splashElement}
      <AuthRedirect />
      <GlobalNotificationRunner user={user} />
      <AnnouncementPopup />
      <header className="sl-desk-bar">
        <Link href="/" className="sl-desk-brand">
          {schoolSettings.logo_url ? (
            <span className="sl-desk-logo">
              <img src={schoolSettings.logo_url} alt="" />
            </span>
          ) : (
            <span className="sl-desk-logo sl-desk-logo-fallback">🏫</span>
          )}
          <span className="sl-desk-bar-title">
            <span className="sl-desk-bar-name">{schoolSettings.school_name}</span>
            {schoolSettings.tagline ? (
              <span className="sl-desk-bar-tag">{schoolSettings.tagline}</span>
            ) : null}
          </span>
        </Link>
        <GlobalSearch variant="desktop" />
        <div className="sl-desk-right">
          <div className="sl-desk-bar-actions">
            <NotificationBell />
          </div>
          {user && (
            <div className="sl-account">
              <button type="button" className="sl-account-btn" aria-haspopup="true" aria-label="Account menu">
                <span className="sl-avatar sl-desk-avatar">{getInitials(user.full_name || 'U')}</span>
              </button>
              <div className="sl-account-menu">
                <div className="sl-account-meta">
                  <span className="sl-account-name">{user.full_name}</span>
                  <span className="sl-account-role">{user.role_name}</span>
                </div>
                <button type="button" onClick={logout} className="sl-account-logout">
                  <i className="bi bi-box-arrow-right" />
                  Sign out
                </button>
              </div>
            </div>
          )}
        </div>
      </header>
      <div className="sl-body">
        <SidebarInner
          user={user}
          isLoggedIn={isLoggedIn}
          logout={logout}
          hasPermission={hasPermission}
          schoolSettings={schoolSettings}
        />
        <div className="sl-workspace">
          <main className="sl-main">{children}</main>
        </div>
      </div>
      <ToastContainer position="top-right" autoClose={3000} hideProgressBar={false} newestOnTop={false} closeOnClick pauseOnFocusLoss draggable pauseOnHover theme="light" />
    </div>
  );
}
