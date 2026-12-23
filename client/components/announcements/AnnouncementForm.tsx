'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { showToast } from '@/utils/toastHelper';
import { RichTextEditor } from '@/components/announcements/RichTextEditor';
import { ANNOUNCEMENT_TYPES, htmlToPlain } from '@/components/announcements/announcementMeta';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

type AudienceOptions = {
  scope: 'admin' | 'teacher' | 'staff';
  can_target_roles: boolean;
  can_target_departments: boolean;
  can_target_all_school: boolean;
  can_target_all_staff: boolean;
  can_target_all_students: boolean;
  can_target_classes: boolean;
  can_target_students: boolean;
  can_target_users: boolean;
  roles: { id: number; role_name: string; role_level: number }[];
  departments: { department_id: number; department_name: string }[];
  classes: { class_id: number; class_name: string; sections: { section_id: number; section_name: string }[] }[];
  assigned_class_count: number;
};

type PersonChip = { id: number; kind: 'student' | 'staff'; label: string; sub?: string };

export type AnnouncementInitial = {
  announcement_id?: number;
  title?: string;
  body?: string;
  priority?: string;
  category?: string;
  show_as_popup?: boolean;
  show_as_notification?: boolean;
  allow_dismiss?: boolean;
  is_pinned?: boolean;
  status?: string;
  scheduled_at?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  audience?: {
    presets?: string[];
    role_ids?: number[];
    department_ids?: number[];
    classes?: { class_id: number; section_id?: number | null }[];
    student_ids?: number[];
    user_ids?: number[];
  };
  targets?: any[];
};

function toLocalInput(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const PRIORITIES = [
  { value: 'info', label: 'Info', color: '#0284c7' },
  { value: 'normal', label: 'Normal', color: '#215E61' },
  { value: 'important', label: 'Important', color: '#FE7F2D' },
  { value: 'urgent', label: 'Urgent', color: '#dc2626' },
];

export function AnnouncementForm({ initial }: { initial?: AnnouncementInitial }) {
  const router = useRouter();
  const { user } = useAuth();
  const isEdit = !!initial?.announcement_id;

  const [options, setOptions] = useState<AudienceOptions | null>(null);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState(initial?.title || '');
  const [body, setBody] = useState(initial?.body || '');
  const [category, setCategory] = useState(initial?.category || 'general');
  const [priority, setPriority] = useState(initial?.priority || 'normal');
  const [showPopup, setShowPopup] = useState(initial?.show_as_popup !== false);
  const [showNotif, setShowNotif] = useState(initial?.show_as_notification !== false);
  const [allowDismiss, setAllowDismiss] = useState(initial?.allow_dismiss !== false);
  const [isPinned, setIsPinned] = useState(!!initial?.is_pinned);
  const [publishMode, setPublishMode] = useState<'now' | 'scheduled' | 'draft'>(
    initial?.status === 'draft' ? 'draft' : initial?.status === 'scheduled' ? 'scheduled' : 'now'
  );
  const [scheduledAt, setScheduledAt] = useState(toLocalInput(initial?.scheduled_at));
  const [startsAt, setStartsAt] = useState(toLocalInput(initial?.starts_at));
  const [endsAt, setEndsAt] = useState(toLocalInput(initial?.ends_at));

  const [presets, setPresets] = useState<string[]>(initial?.audience?.presets || []);
  const [roleIds, setRoleIds] = useState<number[]>(initial?.audience?.role_ids || []);
  const [deptIds, setDeptIds] = useState<number[]>(initial?.audience?.department_ids || []);
  const [classKeys, setClassKeys] = useState<string[]>(
    (initial?.audience?.classes || []).map((c) => `${c.class_id}:${c.section_id || 'all'}`)
  );
  const [people, setPeople] = useState<PersonChip[]>([]);
  const [peopleQ, setPeopleQ] = useState('');
  const [peopleResults, setPeopleResults] = useState<{ students: any[]; staff: any[] }>({ students: [], staff: [] });
  const [searching, setSearching] = useState(false);
  const [preview, setPreview] = useState<{ staff_count: number; student_count: number; total: number } | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    fetch(`${API}/announcements/audience-options?user_id=${user.id}`)
      .then((r) => r.json())
      .then(setOptions)
      .catch(() => showToast.error('Failed to load audience options'));
  }, [user?.id]);

  useEffect(() => {
    if (!initial?.targets) return;
    const chips: PersonChip[] = [];
    for (const t of initial.targets) {
      if (t.target_type === 'student' && t.student_id) {
        chips.push({ id: t.student_id, kind: 'student', label: t.student_name || `Student #${t.student_id}` });
      }
      if (t.target_type === 'user' && t.user_id) {
        chips.push({ id: t.user_id, kind: 'staff', label: t.user_name || `User #${t.user_id}` });
      }
    }
    if (chips.length) setPeople(chips);
  }, [initial?.targets]);

  const toggle = (list: number[], id: number, setter: (v: number[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };
  const togglePreset = (key: string) => {
    setPresets((prev) => (prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key]));
  };
  const toggleClassKey = (key: string) => {
    setClassKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const toggleWholeClass = (cls: AudienceOptions['classes'][0]) => {
    const allKey = `${cls.class_id}:all`;
    const sectionKeys = cls.sections.map((s) => `${cls.class_id}:${s.section_id}`);
    const allSelected = classKeys.includes(allKey) || (sectionKeys.length > 0 && sectionKeys.every((k) => classKeys.includes(k)));
    if (allSelected) {
      setClassKeys((prev) => prev.filter((k) => k !== allKey && !sectionKeys.includes(k)));
    } else if (cls.sections.length === 0 || options?.scope === 'admin') {
      setClassKeys((prev) => [...new Set([...prev.filter((k) => !k.startsWith(`${cls.class_id}:`)), allKey])]);
    } else {
      setClassKeys((prev) => [...new Set([...prev.filter((k) => k !== allKey), ...sectionKeys])]);
    }
  };

  useEffect(() => {
    if (!user?.id || peopleQ.trim().length < 2) {
      setPeopleResults({ students: [], staff: [] });
      return;
    }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`${API}/announcements/people-search?user_id=${user.id}&q=${encodeURIComponent(peopleQ.trim())}&kind=all`);
        const data = await res.json();
        setPeopleResults({ students: data.students || [], staff: data.staff || [] });
      } catch {
        setPeopleResults({ students: [], staff: [] });
      } finally {
        setSearching(false);
      }
    }, 280);
    return () => clearTimeout(t);
  }, [peopleQ, user?.id]);

  const audiencePayload = useMemo(() => {
    const classes = classKeys.map((key) => {
      const [class_id, section] = key.split(':');
      return { class_id: parseInt(class_id, 10), section_id: section === 'all' ? null : parseInt(section, 10) };
    });
    return {
      presets,
      role_ids: roleIds,
      department_ids: deptIds,
      classes,
      student_ids: people.filter((p) => p.kind === 'student').map((p) => p.id),
      user_ids: people.filter((p) => p.kind === 'staff').map((p) => p.id),
    };
  }, [presets, roleIds, deptIds, classKeys, people]);

  const audienceSelected =
    presets.length + roleIds.length + deptIds.length + classKeys.length + people.length > 0;

  useEffect(() => {
    if (!user?.id || !audienceSelected) {
      setPreview(null);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`${API}/announcements/preview-audience`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user_id: user.id, audience: audiencePayload }),
        });
        if (res.ok) setPreview(await res.json());
      } catch { /* ignore */ }
    }, 400);
    return () => clearTimeout(t);
  }, [audiencePayload, audienceSelected, user?.id]);

  const addPerson = (chip: PersonChip) => {
    setPeople((prev) => (prev.some((p) => p.kind === chip.kind && p.id === chip.id) ? prev : [...prev, chip]));
    setPeopleQ('');
    setPeopleResults({ students: [], staff: [] });
  };

  const submit = async (mode: 'now' | 'scheduled' | 'draft') => {
    if (!user?.id) return;
    if (!title.trim() || !htmlToPlain(body)) {
      showToast.error('Title and message are required');
      return;
    }
    if (!audienceSelected) {
      showToast.error('Select at least one audience');
      return;
    }
    if (mode === 'scheduled' && !scheduledAt) {
      showToast.error('Pick a schedule date and time');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        user_id: user.id,
        title: title.trim(),
        body: body.trim(),
        category,
        priority,
        show_as_popup: showPopup,
        show_as_notification: showNotif,
        allow_dismiss: allowDismiss,
        is_pinned: isPinned,
        publish_mode: mode,
        scheduled_at: scheduledAt || null,
        starts_at: startsAt || scheduledAt || null,
        ends_at: endsAt || null,
        audience: audiencePayload,
      };
      const url = isEdit ? `${API}/announcements/${initial!.announcement_id}` : `${API}/announcements`;
      const res = await fetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save announcement');
      showToast.success(mode === 'draft' ? 'Draft saved' : mode === 'scheduled' ? 'Announcement scheduled' : 'Announcement published');
      router.push('/announcements');
    } catch (err: any) {
      showToast.error(err.message || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const teacherLocked = options?.scope === 'teacher';
  const staffScope = options?.scope === 'staff';

  const pickType = (value: string) => {
    setCategory(value);
    const meta = ANNOUNCEMENT_TYPES.find((t) => t.value === value);
    if (meta) setPriority(meta.priority);
  };

  const audienceHint = teacherLocked
    ? 'You can send this to the classes and sections assigned to you, or to specific students in those classes.'
    : staffScope
      ? 'Send to all staff, your department, or specific people. Class targeting appears if classes are assigned to you.'
      : 'Choose who should see this notice — roles, departments, classes, or specific people. Recipients get a popup and a notification.';

  return (
    <div className="container-fluid p-2 p-sm-3 p-md-4 animate__animated animate__fadeIn">
      <div className="d-flex flex-column flex-md-row justify-content-between align-items-start align-items-md-center gap-3 mb-3 mb-md-4">
        <div>
          <h2 className="fw-bold mb-1" style={{ color: 'var(--primary-dark)', fontSize: 'clamp(1.3rem, 3vw, 1.75rem)' }}>
            <i className="bi bi-megaphone-fill me-2" style={{ color: 'var(--accent-orange)' }} />
            {isEdit ? 'Edit Announcement' : 'Create Announcement'}
          </h2>
          <div className="text-muted small">{audienceHint}</div>
        </div>
        <button className="btn btn-secondary-custom shadow-sm" onClick={() => router.push('/announcements')}>
          <i className="bi bi-arrow-left me-2" /> Back to Board
        </button>
      </div>

      <div className="card shadow-lg border-0" style={{ borderRadius: 16, overflow: 'hidden' }}>
        <div className="card-body p-3 p-sm-4 p-md-5" style={{ borderTop: '5px solid var(--primary-teal)' }}>
          <h5 className="text-muted border-bottom pb-2 mb-3">
            <i className="bi bi-pencil-square me-2" />Content
          </h5>
          <div className="row g-3 mb-4">
            <div className="col-12">
              <label className="form-label fw-bold small text-muted">Title <span className="text-danger">*</span></label>
              <input className="form-control" value={title} maxLength={255} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Parent-Teacher Meeting on Friday" />
            </div>
            <div className="col-12">
              <label className="form-label fw-bold small text-muted">Announcement type</label>
              <div className="d-flex flex-wrap gap-2">
                {ANNOUNCEMENT_TYPES.map((t) => {
                  const active = category === t.value;
                  return (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => pickType(t.value)}
                      className="btn btn-sm d-inline-flex align-items-center gap-1"
                      style={{
                        border: `1.5px solid ${t.color}`,
                        background: active ? t.color : t.bg,
                        color: active ? '#fff' : t.color,
                        fontWeight: 700,
                        borderRadius: 999,
                        padding: '5px 12px',
                      }}
                    >
                      <i className={`bi ${t.icon}`} /> {t.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="col-12">
              <label className="form-label fw-bold small text-muted">Priority</label>
              <div className="d-flex flex-wrap gap-2">
                {PRIORITIES.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setPriority(p.value)}
                    style={{
                      border: `1.5px solid ${p.color}`,
                      background: priority === p.value ? p.color : '#fff',
                      color: priority === p.value ? '#fff' : p.color,
                      fontWeight: 700,
                      borderRadius: 999,
                      padding: '4px 12px',
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="col-12">
              <label className="form-label fw-bold small text-muted">Message <span className="text-danger">*</span></label>
              <RichTextEditor value={body} onChange={setBody} placeholder="Write the announcement — use bold, lists, colors, emojis and icons…" />
            </div>
          </div>

          <h5 className="text-muted border-bottom pb-2 mb-3">
            <i className="bi bi-people-fill me-2" />Audience
          </h5>

          {!options && <div className="text-muted mb-3">Loading audience options…</div>}

          {options && (
            <>
              {(options.can_target_all_school || options.can_target_all_staff || options.can_target_all_students) && (
                <div className="d-flex flex-wrap gap-2 mb-3">
                  {options.can_target_all_school && (
                    <button type="button" className={`btn btn-sm ${presets.includes('all_school') ? 'btn-primary-custom' : 'btn-outline-secondary'}`} onClick={() => togglePreset('all_school')}>
                      Entire school
                    </button>
                  )}
                  {options.can_target_all_staff && (
                    <button type="button" className={`btn btn-sm ${presets.includes('all_staff') ? 'btn-primary-custom' : 'btn-outline-secondary'}`} onClick={() => togglePreset('all_staff')}>
                      All staff
                    </button>
                  )}
                  {options.can_target_all_students && (
                    <button type="button" className={`btn btn-sm ${presets.includes('all_students') ? 'btn-primary-custom' : 'btn-outline-secondary'}`} onClick={() => togglePreset('all_students')}>
                      All students
                    </button>
                  )}
                </div>
              )}

              {teacherLocked && options.assigned_class_count === 0 && !options.can_target_all_staff && (
                <div className="alert alert-warning">No classes or sections are assigned to you. Ask an administrator to assign your classes first.</div>
              )}

              <div className="row g-3 mb-3">
                {options.can_target_roles && (
                  <div className="col-md-6">
                    <div className="border rounded-3 p-3 h-100" style={{ background: '#f8fafc' }}>
                      <div className="fw-bold small mb-2" style={{ color: 'var(--primary-teal)' }}><i className="bi bi-shield-lock me-1" />Roles</div>
                      <div className="d-flex flex-column gap-1" style={{ maxHeight: 180, overflowY: 'auto' }}>
                        {options.roles.map((r) => (
                          <label key={r.id} className="d-flex align-items-center gap-2 small mb-0">
                            <input type="checkbox" checked={roleIds.includes(r.id)} onChange={() => toggle(roleIds, r.id, setRoleIds)} />
                            {r.role_name}
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                {options.can_target_departments && (
                  <div className="col-md-6">
                    <div className="border rounded-3 p-3 h-100" style={{ background: '#f8fafc' }}>
                      <div className="fw-bold small mb-2" style={{ color: 'var(--primary-teal)' }}><i className="bi bi-diagram-3 me-1" />Departments</div>
                      <div className="d-flex flex-column gap-1" style={{ maxHeight: 180, overflowY: 'auto' }}>
                        {options.departments.map((d) => (
                          <label key={d.department_id} className="d-flex align-items-center gap-2 small mb-0">
                            <input type="checkbox" checked={deptIds.includes(d.department_id)} onChange={() => toggle(deptIds, d.department_id, setDeptIds)} />
                            {d.department_name}
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                {options.can_target_classes && (
                  <div className="col-12">
                    <div className="border rounded-3 p-3" style={{ background: '#f8fafc' }}>
                      <div className="fw-bold small mb-2" style={{ color: 'var(--primary-teal)' }}>
                        <i className="bi bi-mortarboard me-1" />
                        {teacherLocked ? 'Your assigned classes & sections' : 'Classes & sections'}
                      </div>
                      {options.classes.length === 0 ? (
                        <div className="text-muted small">No classes available.</div>
                      ) : (
                        <div className="row g-2">
                          {options.classes.map((cls) => (
                            <div key={cls.class_id} className="col-md-4">
                              <div className="bg-white border rounded-3 p-2">
                                <label className="fw-bold small mb-1 d-flex align-items-center gap-2">
                                  <input type="checkbox" checked={classKeys.includes(`${cls.class_id}:all`) || (cls.sections.length > 0 && cls.sections.every((s) => classKeys.includes(`${cls.class_id}:${s.section_id}`)))} onChange={() => toggleWholeClass(cls)} />
                                  {cls.class_name}
                                </label>
                                <div className="ps-3 d-flex flex-column gap-1">
                                  {cls.sections.map((sec) => {
                                    const key = `${cls.class_id}:${sec.section_id}`;
                                    const allKey = `${cls.class_id}:all`;
                                    const checked = classKeys.includes(key) || classKeys.includes(allKey);
                                    return (
                                      <label key={sec.section_id} className="small mb-0 d-flex align-items-center gap-2">
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() => {
                                            if (classKeys.includes(allKey)) {
                                              const others = cls.sections
                                                .filter((s) => s.section_id !== sec.section_id)
                                                .map((s) => `${cls.class_id}:${s.section_id}`);
                                              setClassKeys((prev) => [
                                                ...prev.filter((k) => k !== allKey && !k.startsWith(`${cls.class_id}:`)),
                                                ...others,
                                              ]);
                                            } else {
                                              toggleClassKey(key);
                                            }
                                          }}
                                        />
                                        Section {sec.section_name}
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
                <div className="col-12">
                  <div className="border rounded-3 p-3" style={{ background: '#f8fafc' }}>
                    <div className="fw-bold small mb-2" style={{ color: 'var(--primary-teal)' }}>
                      <i className="bi bi-person-plus me-1" />Specific people
                    </div>
                    <input
                      className="form-control"
                      placeholder={teacherLocked ? 'Search students in your classes…' : staffScope ? 'Search staff by name…' : 'Search students or staff by name…'}
                      value={peopleQ}
                      onChange={(e) => setPeopleQ(e.target.value)}
                    />
                    {(searching || peopleResults.students.length > 0 || peopleResults.staff.length > 0) && (
                      <div className="bg-white border rounded-3 mt-2" style={{ maxHeight: 220, overflowY: 'auto' }}>
                        {searching && <div className="p-2 small text-muted">Searching…</div>}
                        {peopleResults.students.map((s) => (
                          <button key={`s-${s.student_id}`} type="button" className="dropdown-item py-2" onClick={() => addPerson({ id: s.student_id, kind: 'student', label: s.full_name, sub: `${s.class_name || ''} ${s.section_name || ''}`.trim() })}>
                            <i className="bi bi-mortarboard me-2 text-info" />{s.full_name}
                            <span className="text-muted small ms-2">{s.admission_no} · {s.class_name} {s.section_name}</span>
                          </button>
                        ))}
                        {peopleResults.staff.map((s) => (
                          <button key={`u-${s.user_id}`} type="button" className="dropdown-item py-2" onClick={() => addPerson({ id: s.user_id, kind: 'staff', label: s.full_name, sub: s.role_name })}>
                            <i className="bi bi-person-badge me-2 text-success" />{s.full_name}
                            <span className="text-muted small ms-2">{s.role_name}{s.department_name ? ` · ${s.department_name}` : ''}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {people.length > 0 && (
                      <div className="d-flex flex-wrap gap-2 mt-2">
                        {people.map((p) => (
                          <span key={`${p.kind}-${p.id}`} className="badge rounded-pill bg-white text-dark border d-inline-flex align-items-center gap-2 px-3 py-2">
                            {p.label}{p.sub ? ` · ${p.sub}` : ''}
                            <button type="button" className="btn-close" style={{ fontSize: 8 }} onClick={() => setPeople((prev) => prev.filter((x) => !(x.kind === p.kind && x.id === p.id)))} />
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="alert mb-4" style={{ background: 'rgba(33,94,97,0.08)', border: '1px solid rgba(33,94,97,0.18)', color: 'var(--primary-dark)' }}>
                <i className="bi bi-broadcast me-2" />
                {preview
                  ? <>This announcement will reach <strong>{preview.student_count}</strong> student{preview.student_count === 1 ? '' : 's'} and <strong>{preview.staff_count}</strong> staff member{preview.staff_count === 1 ? '' : 's'}.</>
                  : audienceSelected ? 'Calculating audience…' : 'Select an audience to see reach.'}
              </div>
            </>
          )}

          <h5 className="text-muted border-bottom pb-2 mb-3">
            <i className="bi bi-clock-history me-2" />Schedule & display
          </h5>
          <div className="row g-3 mb-3">
            <div className="col-12">
              <div className="d-flex flex-wrap gap-2">
                {(['now', 'scheduled', 'draft'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`btn btn-sm ${publishMode === m ? 'btn-primary-custom' : 'btn-outline-secondary'}`}
                    onClick={() => setPublishMode(m)}
                  >
                    {m === 'now' ? 'Publish now' : m === 'scheduled' ? 'Schedule for later' : 'Save as draft'}
                  </button>
                ))}
              </div>
            </div>
            {publishMode === 'scheduled' && (
              <div className="col-md-4">
                <label className="form-label fw-bold small text-muted">Publish at</label>
                <input type="datetime-local" className="form-control" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
              </div>
            )}
            <div className="col-md-4">
              <label className="form-label fw-bold small text-muted">Visible from</label>
              <input type="datetime-local" className="form-control" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
            </div>
            <div className="col-md-4">
              <label className="form-label fw-bold small text-muted">Visible until (optional)</label>
              <input type="datetime-local" className="form-control" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
            </div>
            <div className="col-12 d-flex flex-wrap gap-4">
              <label className="small mb-0 d-flex align-items-center gap-2"><input type="checkbox" checked={showPopup} onChange={(e) => setShowPopup(e.target.checked)} /> Show as popup</label>
              <label className="small mb-0 d-flex align-items-center gap-2"><input type="checkbox" checked={showNotif} onChange={(e) => setShowNotif(e.target.checked)} /> Send notification</label>
              <label className="small mb-0 d-flex align-items-center gap-2"><input type="checkbox" checked={allowDismiss} onChange={(e) => setAllowDismiss(e.target.checked)} /> Allow dismiss</label>
              <label className="small mb-0 d-flex align-items-center gap-2"><input type="checkbox" checked={isPinned} onChange={(e) => setIsPinned(e.target.checked)} /> Pin to top</label>
            </div>
          </div>

          <div className="d-flex flex-wrap justify-content-end gap-2 mt-4">
            <button type="button" className="btn btn-secondary-custom" disabled={saving} onClick={() => router.push('/announcements')}>Cancel</button>
            <button type="button" className="btn btn-outline-secondary" disabled={saving} onClick={() => submit('draft')}>Save draft</button>
            {publishMode === 'scheduled' ? (
              <button type="button" className="btn btn-primary-custom" disabled={saving} onClick={() => submit('scheduled')}>
                {saving ? 'Scheduling…' : 'Schedule announcement'}
              </button>
            ) : (
              <button type="button" className="btn btn-primary-custom" disabled={saving} onClick={() => submit('now')}>
                {saving ? 'Publishing…' : 'Publish announcement'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
