import PermissionGuard from '@/components/PermissionGuard';
import './live.css';

export default function Layout({ children }: { children: React.ReactNode }) {
    return <PermissionGuard module="live">{children}</PermissionGuard>;
}
