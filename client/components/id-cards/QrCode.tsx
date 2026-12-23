'use client';

import { useMemo } from 'react';
import { encodeQrMatrix } from './qr-matrix';

export function QrCode({ value, sizeMm }: { value: string; sizeMm: number }) {
    const matrix = useMemo(() => encodeQrMatrix(value || 'ID'), [value]);
    const n = matrix.length;
    const dim = Math.max(8, sizeMm);
    return (
        <svg
            className="idc-qr"
            width={`${dim}mm`}
            height={`${dim}mm`}
            viewBox={`0 0 ${n} ${n}`}
            shapeRendering="crispEdges"
            aria-label="QR code"
        >
            <rect width={n} height={n} fill="#fff" />
            {matrix.map((row, y) =>
                row.map((on, x) => (on ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#111" /> : null))
            )}
        </svg>
    );
}

export function scanUrl(kind: 'student' | 'employee', id: string | number) {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/id-cards/scan/${kind}/${id}`;
}
