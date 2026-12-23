import PermissionGuard from '@/components/PermissionGuard';

export default function CreateAnnouncementLayout({ children }: { children: React.ReactNode }) {
    return <PermissionGuard module="announcements.create" action="write">{children}</PermissionGuard>;
}
