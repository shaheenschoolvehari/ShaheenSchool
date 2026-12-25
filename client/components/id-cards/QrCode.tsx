'use client';

import { useMemo } from 'react';
import { encodeQrMatrix } from './qr-matrix';

export function QrCode({ value, sizeMm }: { value: string; sizeMm: number }) {
    const matrix = useMemo(() => encodeQrMatrix(value || 'ID'), [value]);
    const n = matrix.length;
    const dim = Math.max(8, sizeMm);
    const path = useMemo(() => {
        const parts: string[] = [];
        for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++) {
                if (matrix[y][x]) parts.push(`M${x} ${y}h1v1h-1z`);
            }
        }
        return parts.join('');
    }, [matrix, n]);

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
            <path d={path} fill="#111" />
        </svg>
    );
}

export function scanUrl(kind: 'student' | 'employee', id: string | number) {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/id-cards/scan/${kind}/${id}`;
}
