export type AnnouncementType = {
  value: string;
  label: string;
  icon: string;
  color: string;
  bg: string;
  priority: 'info' | 'normal' | 'important' | 'urgent';
};

export const ANNOUNCEMENT_TYPES: AnnouncementType[] = [
  { value: 'general', label: 'General', icon: 'bi-megaphone-fill', color: '#215E61', bg: '#ecfeff', priority: 'normal' },
  { value: 'notice', label: 'Notice', icon: 'bi-card-text', color: '#0f766e', bg: '#f0fdfa', priority: 'normal' },
  { value: 'info', label: 'Info', icon: 'bi-info-circle-fill', color: '#0284c7', bg: '#e0f2fe', priority: 'info' },
  { value: 'alert', label: 'Alert', icon: 'bi-exclamation-triangle-fill', color: '#c2410c', bg: '#fff7ed', priority: 'important' },
  { value: 'urgent', label: 'Urgent', icon: 'bi-exclamation-octagon-fill', color: '#dc2626', bg: '#fef2f2', priority: 'urgent' },
  { value: 'emergency', label: 'Emergency', icon: 'bi-exclamation-diamond-fill', color: '#991b1b', bg: '#fef2f2', priority: 'urgent' },
  { value: 'reminder', label: 'Reminder', icon: 'bi-alarm-fill', color: '#d97706', bg: '#fffbeb', priority: 'important' },
  { value: 'academic', label: 'Academic', icon: 'bi-book-fill', color: '#7c3aed', bg: '#f5f3ff', priority: 'normal' },
  { value: 'exam', label: 'Exam', icon: 'bi-clipboard-check-fill', color: '#6d28d9', bg: '#f5f3ff', priority: 'important' },
  { value: 'event', label: 'Event', icon: 'bi-calendar-event-fill', color: '#db2777', bg: '#fdf2f8', priority: 'normal' },
  { value: 'holiday', label: 'Holiday', icon: 'bi-sun-fill', color: '#ea580c', bg: '#fff7ed', priority: 'info' },
  { value: 'fee', label: 'Fee', icon: 'bi-cash-coin', color: '#16a34a', bg: '#f0fdf4', priority: 'important' },
  { value: 'circular', label: 'Circular', icon: 'bi-file-earmark-text-fill', color: '#475569', bg: '#f8fafc', priority: 'normal' },
];

export const ANNOUNCEMENT_TYPE_MAP = Object.fromEntries(
  ANNOUNCEMENT_TYPES.map((t) => [t.value, t])
) as Record<string, AnnouncementType>;

export function getAnnouncementType(value?: string | null): AnnouncementType {
  return ANNOUNCEMENT_TYPE_MAP[value || ''] || ANNOUNCEMENT_TYPES[0];
}

export function htmlToPlain(html: string): string {
  return String(html || '')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}
