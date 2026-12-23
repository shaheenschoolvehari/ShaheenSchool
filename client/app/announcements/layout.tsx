import PermissionGuard from '@/components/PermissionGuard';

export default function AnnouncementsLayout({ children }: { children: React.ReactNode }) {
    return <PermissionGuard module="announcements">{children}</PermissionGuard>;
}
