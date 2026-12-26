import PermissionGuard from '@/components/PermissionGuard';

export default function IncomeLayout({ children }: { children: React.ReactNode }) {
    return <PermissionGuard module="income">{children}</PermissionGuard>;
}
