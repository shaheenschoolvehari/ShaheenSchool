import PermissionGuard from '@/components/PermissionGuard';

export default function EditAnnouncementLayout({ children }: { children: React.ReactNode }) {
    return <PermissionGuard module="announcements.create" action="write">{children}</PermissionGuard>;
}
