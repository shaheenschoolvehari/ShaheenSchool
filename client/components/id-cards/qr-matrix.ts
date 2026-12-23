/** Version 5, ECC-L QR encoder (37×37). Enough for school scan URLs. */

const SIZE = 37;
const DATA_CW = 108;
const ECC_CW = 26;
const ALIGN = 30;

const EXP: number[] = new Array(512);
const LOG: number[] = new Array(256);
(() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
        EXP[i] = x;
        LOG[x] = i;
        x <<= 1;
        if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

function gfMul(a: number, b: number) {
    if (!a || !b) return 0;
    return EXP[LOG[a] + LOG[b]];
}

function polyMul(p: number[], q: number[]) {
    const r = new Array(p.length + q.length - 1).fill(0);
    for (let i = 0; i < p.length; i++) {
        for (let j = 0; j < q.length; j++) r[i + j] ^= gfMul(p[i], q[j]);
    }
    return r;
}

function rsGenerator(nsym: number) {
    let g = [1];
    for (let i = 0; i < nsym; i++) g = polyMul(g, [1, EXP[i]]);
    return g;
}

function rsEncode(data: number[], nsym: number) {
    const gen = rsGenerator(nsym);
    const out = data.concat(new Array(nsym).fill(0));
    for (let i = 0; i < data.length; i++) {
        const coef = out[i];
        if (!coef) continue;
        for (let j = 0; j < gen.length; j++) out[i + j] ^= gfMul(gen[j], coef);
    }
    return out.slice(data.length);
}

function setMod(m: boolean[][], r: number, c: number, v: boolean, f: boolean[][]) {
    if (r < 0 || c < 0 || r >= SIZE || c >= SIZE) return;
    m[r][c] = v;
    f[r][c] = true;
}

function finder(m: boolean[][], f: boolean[][], r0: number, c0: number) {
    for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
            const rr = r0 + r, cc = c0 + c;
            if (rr < 0 || cc < 0 || rr >= SIZE || cc >= SIZE) continue;
            const on = r === -1 || r === 7 || c === -1 || c === 7
                ? false
                : r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
            setMod(m, rr, cc, on, f);
        }
    }
}

function alignment(m: boolean[][], f: boolean[][], r0: number, c0: number) {
    for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
            const on = Math.max(Math.abs(r), Math.abs(c)) !== 1;
            setMod(m, r0 + r, c0 + c, on, f);
        }
    }
}

function encodeBytes(text: string) {
    const bytes = Array.from(new TextEncoder().encode(text)).slice(0, 100);
    const bits: number[] = [];
    const push = (val: number, len: number) => {
        for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    push(0b0100, 4);
    push(bytes.length, 8);
    for (const b of bytes) push(b, 8);
    push(0, Math.min(4, DATA_CW * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const data: number[] = [];
    for (let i = 0; i < bits.length; i += 8) {
        let v = 0;
        for (let j = 0; j < 8; j++) v = (v << 1) | (bits[i + j] || 0);
        data.push(v);
    }
    const pads = [0xec, 0x11];
    let p = 0;
    while (data.length < DATA_CW) data.push(pads[p++ % 2]);
    return data.slice(0, DATA_CW);
}

function formatBits(mask: number) {
    const data = (0b01 << 3) | mask;
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) {
        if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
}

export function encodeQrMatrix(text: string): boolean[][] {
    const m = Array.from({ length: SIZE }, () => Array(SIZE).fill(false));
    const f = Array.from({ length: SIZE }, () => Array(SIZE).fill(false));

    finder(m, f, 0, 0);
    finder(m, f, 0, SIZE - 7);
    finder(m, f, SIZE - 7, 0);
    alignment(m, f, ALIGN, ALIGN);

    for (let i = 8; i < SIZE - 8; i++) {
        setMod(m, 6, i, i % 2 === 0, f);
        setMod(m, i, 6, i % 2 === 0, f);
    }
    setMod(m, SIZE - 8, 8, true, f);

    const data = encodeBytes(text || 'ID');
    const ecc = rsEncode(data, ECC_CW);
    const code = [...data, ...ecc];
    const bits: number[] = [];
    for (const b of code) {
        for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1);
    }
    for (let i = 0; i < 7; i++) bits.push(0);

    const MASK = 0;
    let bi = 0;
    for (let col = SIZE - 1; col > 0; col -= 2) {
        if (col === 6) col = 5;
        for (let i = 0; i < SIZE; i++) {
            const upward = ((SIZE - 1 - col) / 2) % 2 === 0;
            const row = upward ? SIZE - 1 - i : i;
            for (let dc = 0; dc < 2; dc++) {
                const c = col - dc;
                if (f[row][c]) continue;
                let bit = bits[bi++] || 0;
                if (((row + c) % 2) === 0) bit ^= 1;
                m[row][c] = bit === 1;
            }
        }
    }

    const fmt = formatBits(MASK);
    for (let i = 0; i < 15; i++) {
        const bit = ((fmt >> i) & 1) === 1;
        if (i < 6) m[i][8] = bit;
        else if (i === 6) m[7][8] = bit;
        else if (i === 7) m[8][8] = bit;
        else m[8][14 - i] = bit;

        if (i < 8) m[8][SIZE - 1 - i] = bit;
        else m[SIZE - 15 + i][8] = bit;
    }

    return m;
}
