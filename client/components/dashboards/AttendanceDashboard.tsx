'use client';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import {
  API, fmt, C,
  StatCard, Panel, DashShell, DashLoading, DashError,
} from './shared';

type ClassBreakdownRow = {
  class_id: number;
  class_name: string;
  section_id: number;
  section_name: string;
  total_students: number;
  present: number;
  absent: number;
  leave: number;
  late: number;
  marked: boolean;
  marked_count: number;
};

type StaffDeptRow = {
  department_name: string;
  total_staff: number;
  present: number;
  absent: number;
  leave: number;
  marked_count: number;
};

type TrendRow = {
  date: string;
  student_present: number;
  student_absent: number;
  student_leave: number;
  staff_present: number;
  staff_absent: number;
  staff_leave: number;
};

type AttendanceDashData = {
  date: string;
  holidays: { title: string; holiday_type: string }[];
  student_summary: {
    total_students: number;
    marked_students: number;
    present: number;
    absent: number;
    leave: number;
    late: number;
    attendance_rate: number;
    total_sections: number;
    marked_sections: number;
    pending_sections: number;
  };
  staff_summary: {
    total_staff: number;
    marked_staff: number;
    present: number;
    absent: number;
    leave: number;
    attendance_rate: number;
  };
  class_breakdown: ClassBreakdownRow[];
  staff_departments: StaffDeptRow[];
  recent_trend: TrendRow[];
};

export default function AttendanceDashboard({ userId, userName }: { userId: number; userName: string }) {
  const { hasPermission } = useAuth();
  const [data, setData] = useState<AttendanceDashData | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const loadDashboard = useCallback((isSilent = false) => {
    if (!isSilent) setLoading(true);
    fetch(`${API}/dashboard/attendance?user_id=${userId}`, { cache: 'no-store' })
      .then(async r => {
        if (r.ok) return r.json();
        const errJson = await r.json().catch(() => null);
        return Promise.reject(errJson?.error || r.statusText || `HTTP ${r.status}`);
      })
      .then(d => {
        setData(d);
        setErr('');
        setLoading(false);
      })
      .catch(e => {
        setErr(String(e));
        setLoading(false);
      });
  }, [userId]);

  useEffect(() => {
    loadDashboard();
    const handleSync = () => loadDashboard(true);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') loadDashboard(true);
    };
    window.addEventListener('focus', handleSync);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', handleSync);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [loadDashboard]);

  if (loading) return <DashLoading />;
  if (err || !data) return <DashError msg={err || 'Attendance dashboard data unavailable'} />;

  const stu = data.student_summary;
  const stf = data.staff_summary;
  const classes = data.class_breakdown || [];
  const depts = data.staff_departments || [];
  const trend = data.recent_trend || [];
  const todayFormatted = new Date((data.date || new Date().toISOString().slice(0, 10)) + 'T00:00:00')
    .toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  const canMarkStudents = hasPermission('attendance.students', 'read');
  const canMarkStaff = hasPermission('attendance.staff', 'read');

  return (
    <DashShell
      title={`Attendance Dashboard`}
      subtitle={`Welcome, ${userName} · ${todayFormatted}`}
      actions={
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {canMarkStudents && (
            <Link
              href="/attendance/students"
              style={{
                background: C.teal,
                color: '#fff',
                padding: '9px 16px',
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 700,
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                boxShadow: '0 3px 10px rgba(33,94,97,0.22)',
              }}
            >
              <i className="bi bi-person-check-fill" />
              <span>Mark Student Attendance</span>
            </Link>
          )}
          {canMarkStaff && (
            <Link
              href="/attendance/staff"
              style={{
                background: C.orange,
                color: '#fff',
                padding: '9px 16px',
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 700,
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                boxShadow: '0 3px 10px rgba(254,127,45,0.25)',
              }}
            >
              <i className="bi bi-person-badge-fill" />
              <span>Mark Staff Attendance</span>
            </Link>
          )}
        </div>
      }
    >
      {/* Holiday notice if any */}
      {data.holidays && data.holidays.length > 0 && (
        <div
          style={{
            background: '#f5f3ff',
            border: '1px solid #ddd6fe',
            borderLeft: '4px solid #7c3aed',
            borderRadius: 14,
            padding: '12px 18px',
            marginBottom: 18,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            color: '#4c1d95',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <i className="bi bi-sun-fill" style={{ color: '#f59e0b', fontSize: 18 }} />
          <span>
            Today is marked as a holiday: <strong>{data.holidays.map(h => h.title).join(', ')}</strong>
          </span>
        </div>
      )}

      {/* Top Attendance KPI Row */}
      <div
        className="dash-stat-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))',
          gap: 14,
          marginBottom: 20,
        }}
      >
        <StatCard
          icon="bi-people-fill"
          label="Students Present"
          value={`${fmt(stu.present)} / ${fmt(stu.total_students)}`}
          sub={`${stu.attendance_rate}% attendance today`}
          accent={C.green}
        />
        <StatCard
          icon="bi-person-x-fill"
          label="Students Absent / Leave"
          value={`${fmt(stu.absent)} / ${fmt(stu.leave)}`}
          sub={`${fmt(stu.marked_students)} marked so far`}
          accent={C.red}
        />
        <StatCard
          icon="bi-building-check"
          label="Classes Marked"
          value={`${fmt(stu.marked_sections)} / ${fmt(stu.total_sections)}`}
          sub={stu.pending_sections > 0 ? `${stu.pending_sections} section(s) pending` : 'All sections marked'}
          accent={stu.pending_sections > 0 ? C.orange : C.teal}
        />
        <StatCard
          icon="bi-person-badge-fill"
          label="Staff Present"
          value={`${fmt(stf.present)} / ${fmt(stf.total_staff)}`}
          sub={`${stf.attendance_rate}% · ${stf.absent} absent · ${stf.leave} leave`}
          accent={C.indigo}
        />
        <StatCard
          icon="bi-clipboard2-check-fill"
          label="Staff Marked"
          value={`${fmt(stf.marked_staff)} / ${fmt(stf.total_staff)}`}
          sub={stf.total_staff - stf.marked_staff > 0 ? `${stf.total_staff - stf.marked_staff} pending` : 'All staff marked'}
          accent={C.dark}
        />
      </div>

      {/* Main Grid: Class-wise Student Attendance + Staff Department Attendance */}
      <div
        className="dash-two-col"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.45fr) minmax(0, 1fr)',
          gap: 16,
          marginBottom: 20,
        }}
      >
        <Panel
          title="Today's Class & Section Attendance"
          icon="bi-mortarboard-fill"
          action={
            <span style={{ fontSize: 12, color: '#64748b', fontWeight: 700 }}>
              {stu.marked_sections}/{stu.total_sections} Done
            </span>
          }
          noPad
        >
          {classes.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '36px 16px', color: '#94a3b8', fontSize: 13 }}>
              No active classes found.
            </div>
          ) : (
            <div style={{ overflowX: 'auto', maxHeight: 380 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#f8fafc' }}>
                    {['Class (Sec)', 'Total', 'Present', 'Absent', 'Leave', 'Status'].map(h => (
                      <th
                        key={h}
                        style={{
                          padding: '10px 14px',
                          textAlign: h === 'Class (Sec)' ? 'left' : 'center',
                          color: '#64748b',
                          fontWeight: 700,
                          fontSize: 11,
                          textTransform: 'uppercase',
                          letterSpacing: '0.05em',
                          borderBottom: '2px solid #f1f5f9',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {classes.map(r => (
                    <tr key={`${r.class_id}-${r.section_id}`} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '10px 14px', fontWeight: 700, color: '#1a2e3b', whiteSpace: 'nowrap' }}>
                        {r.class_name} {r.section_name ? `(${r.section_name})` : ''}
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 600, color: '#475569' }}>
                        {r.total_students}
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                        <span style={{ fontWeight: 700, color: C.green }}>{r.present}</span>
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                        <span style={{ fontWeight: 700, color: C.red }}>{r.absent}</span>
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                        <span style={{ fontWeight: 700, color: C.indigo }}>{r.leave}</span>
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '3px 10px',
                            borderRadius: 999,
                            background: r.marked ? '#dcfce7' : '#fef3c7',
                            color: r.marked ? '#15803d' : '#b45309',
                          }}
                        >
                          {r.marked ? 'Marked' : 'Pending'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel
          title="Today's Staff Attendance by Department"
          icon="bi-diagram-3-fill"
          action={
            <span style={{ fontSize: 12, color: '#64748b', fontWeight: 700 }}>
              {stf.marked_staff}/{stf.total_staff} Marked
            </span>
          }
          noPad
        >
          {depts.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '36px 16px', color: '#94a3b8', fontSize: 13 }}>
              No active staff configured for attendance.
            </div>
          ) : (
            <div style={{ overflowX: 'auto', maxHeight: 380 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#f8fafc' }}>
                    {['Department', 'Staff', 'P', 'A', 'L', 'Status'].map(h => (
                      <th
                        key={h}
                        style={{
                          padding: '10px 12px',
                          textAlign: h === 'Department' ? 'left' : 'center',
                          color: '#64748b',
                          fontWeight: 700,
                          fontSize: 11,
                          textTransform: 'uppercase',
                          letterSpacing: '0.05em',
                          borderBottom: '2px solid #f1f5f9',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {depts.map(d => {
                    const done = d.total_staff > 0 && d.marked_count >= d.total_staff;
                    return (
                      <tr key={d.department_name} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '10px 12px', fontWeight: 700, color: '#1a2e3b' }}>
                          {d.department_name}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'center', fontWeight: 600, color: '#475569' }}>
                          {d.total_staff}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'center', fontWeight: 700, color: C.green }}>
                          {d.present}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'center', fontWeight: 700, color: C.red }}>
                          {d.absent}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'center', fontWeight: 700, color: C.indigo }}>
                          {d.leave}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: '3px 9px',
                              borderRadius: 999,
                              background: done ? '#dcfce7' : d.marked_count > 0 ? '#e0f2fe' : '#fef3c7',
                              color: done ? '#15803d' : d.marked_count > 0 ? '#0369a1' : '#b45309',
                            }}
                          >
                            {done ? 'Done' : d.marked_count > 0 ? `${d.marked_count}/${d.total_staff}` : 'Pending'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      {/* 7-Day Attendance Summary Table */}
      <Panel title="Last 7 Days Attendance Trend" icon="bi-calendar-week-fill" noPad>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f8fafc' }}>
                {['Date', 'Students Present', 'Students Absent', 'Students Leave', 'Staff Present', 'Staff Absent', 'Staff Leave'].map(h => (
                  <th
                    key={h}
                    style={{
                      padding: '10px 14px',
                      textAlign: h === 'Date' ? 'left' : 'center',
                      color: '#64748b',
                      fontWeight: 700,
                      fontSize: 11,
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                      borderBottom: '2px solid #f1f5f9',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {trend.map(row => (
                <tr key={row.date} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '10px 14px', fontWeight: 700, color: '#1a2e3b', whiteSpace: 'nowrap' }}>
                    {new Date(row.date + 'T00:00:00').toLocaleDateString('en-PK', {
                      weekday: 'short',
                      day: '2-digit',
                      month: 'short',
                    })}
                  </td>
                  <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: C.green }}>{row.student_present}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: C.red }}>{row.student_absent}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: C.indigo }}>{row.student_leave}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: C.teal }}>{row.staff_present}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: C.red }}>{row.staff_absent}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: C.indigo }}>{row.staff_leave}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </DashShell>
  );
}
