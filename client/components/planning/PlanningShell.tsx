'use client';

import './planning.css';

export function PlanningShell({
    search,
    onSearch,
    searchPlaceholder = 'Search...',
    filters,
    actions,
    children,
}: {
    search?: string;
    onSearch?: (value: string) => void;
    searchPlaceholder?: string;
    filters?: React.ReactNode;
    actions?: React.ReactNode;
    children: React.ReactNode;
}) {
    return (
        <div className="pln-page container-fluid py-3">
            {(onSearch || filters || actions) && (
            <div className="pln-toolbar pln-no-print">
                {onSearch && (
                <div className="pln-search">
                    <i className="bi bi-search" />
                    <input
                        value={search || ''}
                        onChange={e => onSearch(e.target.value)}
                        placeholder={searchPlaceholder}
                    />
                </div>
                )}
                {filters && <div className="pln-toolbar-filters">{filters}</div>}
                {actions && <div className="pln-toolbar-actions">{actions}</div>}
            </div>
            )}
            {children}
        </div>
    );
}

export function IconBtn({
    icon, title, onClick, tone = 'teal', disabled,
}: {
    icon: string;
    title: string;
    onClick?: () => void;
    tone?: 'teal' | 'orange' | 'ghost' | 'danger';
    disabled?: boolean;
}) {
    return (
        <button type="button" className={`pln-icon-btn ${tone}`} title={title} aria-label={title} onClick={onClick} disabled={disabled}>
            <i className={`bi ${icon}`} />
        </button>
    );
}
