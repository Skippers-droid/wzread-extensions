// Anime helper module: AES-256-CBC / PBKDF2 / SHA-256 crypto primitives
// Extracted from Mangayomi anime extensions (ReAnime / 1Anime flixcloud player).

const _K256: number[] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function sha256(msg: Uint8Array): Uint8Array {
    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const l = msg.length, bitLen = l * 8;
    const total = (((l + 8) >> 6) + 1) << 6;
    const b = new Uint8Array(total);
    b.set(msg);
    b[l] = 0x80;
    for (let i = 0; i < 4; i++) b[total - 1 - i] = (bitLen >>> (8 * i)) & 0xff;
    const w = new Int32Array(64);
    for (let off = 0; off < total; off += 64) {
        for (let i = 0; i < 16; i++)
            w[i] = (b[off + 4 * i] << 24) | (b[off + 4 * i + 1] << 16) | (b[off + 4 * i + 2] << 8) | b[off + 4 * i + 3];
        for (let i = 16; i < 64; i++) {
            const x = w[i - 15], s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
            const y = w[i - 2], s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
        }
        let a = h0, bb = h1, c = h2, d = h3, e = h4, f = h5, g = h6, hh = h7;
        for (let i = 0; i < 64; i++) {
            const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
            const ch = (e & f) ^ (~e & g);
            const t1 = (hh + S1 + ch + _K256[i] + w[i]) | 0;
            const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
            const maj = (a & bb) ^ (a & c) ^ (bb & c);
            const t2 = (S0 + maj) | 0;
            hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
        }
        h0 = (h0 + a) | 0; h1 = (h1 + bb) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
        h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + hh) | 0;
    }
    const out = new Uint8Array(32), hs = [h0, h1, h2, h3, h4, h5, h6, h7];
    for (let i = 0; i < 8; i++) {
        out[4 * i] = (hs[i] >>> 24) & 0xff; out[4 * i + 1] = (hs[i] >>> 16) & 0xff;
        out[4 * i + 2] = (hs[i] >>> 8) & 0xff; out[4 * i + 3] = hs[i] & 0xff;
    }
    return out;
}

export function sha256Hex(str: string): string {
    const bytes = sha256(utf8(str));
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, "0");
    return s;
}

export function hmacSha256(key: Uint8Array, msg: Uint8Array): Uint8Array {
    const blockSize = 64;
    let k = key;
    if (k.length > blockSize) k = sha256(k);
    const ki = new Uint8Array(blockSize), ko = new Uint8Array(blockSize);
    ki.set(k); ko.set(k);
    for (let i = 0; i < blockSize; i++) { ki[i] ^= 0x36; ko[i] ^= 0x5c; }
    const inner = new Uint8Array(blockSize + msg.length);
    inner.set(ki); inner.set(msg, blockSize);
    const ih = sha256(inner);
    const outer = new Uint8Array(blockSize + 32);
    outer.set(ko); outer.set(ih, blockSize);
    return sha256(outer);
}

export function pbkdf2(password: Uint8Array, salt: Uint8Array, iterations: number, dkLen: number): Uint8Array {
    const block = new Uint8Array(salt.length + 4);
    block.set(salt);
    block[salt.length + 3] = 1;
    let u = hmacSha256(password, block);
    const t = u.slice();
    for (let i = 1; i < iterations; i++) {
        u = hmacSha256(password, u);
        for (let j = 0; j < 32; j++) t[j] ^= u[j];
    }
    return t.slice(0, dkLen);
}

const _AES_SBOX = new Uint8Array(256), _AES_INV = new Uint8Array(256);
(function () {
    let p = 1, q = 1;
    do {
        p = p ^ (p << 1) ^ ((p & 0x80) ? 0x11b : 0); p &= 0xff;
        q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff; if (q & 0x80) q ^= 0x09;
        const x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4));
        _AES_SBOX[p] = (x & 0xff) ^ 0x63;
    } while (p !== 1);
    _AES_SBOX[0] = 0x63;
    for (let i = 0; i < 256; i++) _AES_INV[_AES_SBOX[i]] = i;
})();

function _gmul(a: number, b: number): number {
    let r = 0;
    for (let i = 0; i < 8; i++) {
        if (b & 1) r ^= a;
        const hi = a & 0x80; a = (a << 1) & 0xff; if (hi) a ^= 0x1b; b >>= 1;
    }
    return r;
}

function _aesExpandKey(key: Uint8Array): number[][] {
    const Nk = key.length >> 2, Nr = Nk + 6, w = new Array(4 * (Nr + 1));
    for (let i = 0; i < Nk; i++) w[i] = [key[4 * i], key[4 * i + 1], key[4 * i + 2], key[4 * i + 3]];
    let rcon = 1;
    for (let i = Nk; i < 4 * (Nr + 1); i++) {
        let t = w[i - 1].slice();
        if (i % Nk === 0) {
            t = [t[1], t[2], t[3], t[0]].map((x: number) => _AES_SBOX[x]);
            t[0] ^= rcon;
            rcon = ((rcon << 1) ^ ((rcon & 0x80) ? 0x1b : 0)) & 0xff;
        } else if (Nk > 6 && i % Nk === 4) {
            t = t.map((x: number) => _AES_SBOX[x]);
        }
        w[i] = w[i - Nk].map((x: number, j: number) => x ^ t[j]);
    }
    return w;
}

function _aesInvCipher(blk: Uint8Array, w: number[][]): Uint8Array {
    const Nr = (w.length >> 2) - 1;
    const s: number[][] = [[], [], [], []];
    for (let i = 0; i < 16; i++) s[i % 4][(i / 4) | 0] = blk[i];
    const ark = (r: number) => { for (let c = 0; c < 4; c++) for (let row = 0; row < 4; row++) s[row][c] ^= w[r * 4 + c][row]; };
    const isr = () => {
        for (let row = 1; row < 4; row++) {
            const t = [s[row][0], s[row][1], s[row][2], s[row][3]];
            for (let c = 0; c < 4; c++) s[row][c] = t[(c - row + 4) % 4];
        }
    };
    const isb = () => { for (let i = 0; i < 4; i++) for (let c = 0; c < 4; c++) s[i][c] = _AES_INV[s[i][c]]; };
    const imc = () => {
        for (let c = 0; c < 4; c++) {
            const a0 = s[0][c], a1 = s[1][c], a2 = s[2][c], a3 = s[3][c];
            s[0][c] = _gmul(a0, 14) ^ _gmul(a1, 11) ^ _gmul(a2, 13) ^ _gmul(a3, 9);
            s[1][c] = _gmul(a0, 9) ^ _gmul(a1, 14) ^ _gmul(a2, 11) ^ _gmul(a3, 13);
            s[2][c] = _gmul(a0, 13) ^ _gmul(a1, 9) ^ _gmul(a2, 14) ^ _gmul(a3, 11);
            s[3][c] = _gmul(a0, 11) ^ _gmul(a1, 13) ^ _gmul(a2, 9) ^ _gmul(a3, 14);
        }
    };
    ark(Nr);
    for (let r = Nr - 1; r >= 1; r--) { isr(); isb(); ark(r); imc(); }
    isr(); isb(); ark(0);
    const out = new Uint8Array(16);
    for (let i = 0; i < 16; i++) out[i] = s[i % 4][(i / 4) | 0];
    return out;
}

export function aesCbcDecrypt(key: Uint8Array, iv: Uint8Array, ct: Uint8Array, keepPadding = false): Uint8Array {
    const w = _aesExpandKey(key);
    const out = new Uint8Array(ct.length);
    let prev = iv;
    for (let o = 0; o < ct.length; o += 16) {
        const blk = ct.slice(o, o + 16);
        const dec = _aesInvCipher(blk, w);
        for (let i = 0; i < 16; i++) out[o + i] = dec[i] ^ prev[i];
        prev = blk;
    }
    if (keepPadding) return out;
    const pad = out[out.length - 1];
    return out.slice(0, out.length - (pad > 0 && pad <= 16 ? pad : 0));
}

export function utf8(str: string): Uint8Array {
    const bytes: number[] = [];
    for (let i = 0; i < str.length; i++) {
        let c = str.charCodeAt(i);
        if (c < 0x80) bytes.push(c);
        else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
        else if (c >= 0xd800 && c <= 0xdbff) {
            const c2 = str.charCodeAt(++i);
            c = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff);
            bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
        } else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return new Uint8Array(bytes);
}

export function utf8Decode(bytes: Uint8Array): string {
    let s = "";
    for (let i = 0; i < bytes.length;) {
        const c = bytes[i++];
        if (c < 0x80) s += String.fromCharCode(c);
        else if (c < 0xe0) s += String.fromCharCode(((c & 0x1f) << 6) | (bytes[i++] & 0x3f));
        else if (c < 0xf0) s += String.fromCharCode(((c & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
        else {
            const cp = ((c & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
            const u = cp - 0x10000;
            s += String.fromCharCode(0xd800 + (u >> 10), 0xdc00 + (u & 0x3ff));
        }
    }
    return s;
}

const _B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function bytesToB64(bytes: Uint8Array): string {
    let s = "";
    for (let i = 0; i < bytes.length; i += 3) {
        const b0 = bytes[i], b1 = i + 1 < bytes.length ? bytes[i + 1] : 0, b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
        s += _B64[b0 >> 2];
        s += _B64[((b0 & 3) << 4) | (b1 >> 4)];
        s += i + 1 < bytes.length ? _B64[((b1 & 15) << 2) | (b2 >> 6)] : "=";
        s += i + 2 < bytes.length ? _B64[b2 & 63] : "=";
    }
    return s;
}

export function b64ToBytes(str: string): Uint8Array {
    str = str.replace(/[^A-Za-z0-9+\/=]/g, "");
    const out: number[] = [];
    let buf = 0, bits = 0;
    for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (ch === "=") break;
        const v = _B64.indexOf(ch);
        if (v < 0) continue;
        buf = (buf << 6) | v;
        bits += 6;
        if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 0xff); }
    }
    return new Uint8Array(out);
}

interface WasmModule {
    memory: Uint8Array;
    call: (name: string, args: number[]) => number;
}

export function wasmModule(bytes: Uint8Array): WasmModule {
    const u8 = bytes;
    let pos = 0;
    const leb = () => { let r = 0, s = 0, b; do { b = u8[pos++]; r |= (b & 0x7f) << s; s += 7; } while (b & 0x80); return r >>> 0; };
    const sleb = () => { let r = 0, s = 0, b; do { b = u8[pos++]; r |= (b & 0x7f) << s; s += 7; } while (b & 0x80); if (s < 32 && (b & 0x40)) r |= (-1 << s); return r | 0; };

    const types: any[] = [], funcs: number[] = [], exports: Record<string, { kind: number; idx: number }> = {}, code: any[] = [], data: any[] = [];
    let mem = { min: 1 };
    pos = 8; // skip magic + version
    while (pos < u8.length) {
        const id = u8[pos++], size = leb(), secEnd = pos + size;
        if (id === 1) {
            const n = leb();
            for (let i = 0; i < n; i++) {
                pos++; // 0x60
                const np = leb(); const params: number[] = [];
                for (let j = 0; j < np; j++) params.push(u8[pos++]);
                const nr = leb(); const res: number[] = [];
                for (let j = 0; j < nr; j++) res.push(u8[pos++]);
                types.push({ params, res });
            }
        } else if (id === 3) {
            const n = leb();
            for (let i = 0; i < n; i++) funcs.push(leb());
        } else if (id === 5) {
            const n = leb();
            for (let i = 0; i < n; i++) { const fl = u8[pos++]; const mn = leb(); mem = { min: mn }; }
        } else if (id === 6) {
            const n = leb();
            for (let i = 0; i < n; i++) { pos++; pos++; const op = u8[pos++]; if (op === 0x41) sleb(); pos++; }
        } else if (id === 7) {
            const n = leb();
            for (let i = 0; i < n; i++) {
                const nl = leb(); let nm = "";
                for (let j = 0; j < nl; j++) nm += String.fromCharCode(u8[pos++]);
                const kind = u8[pos++], idx = leb();
                exports[nm] = { kind, idx };
            }
        } else if (id === 10) {
            const n = leb();
            for (let i = 0; i < n; i++) {
                const cs = leb(), cend = pos + cs;
                const nl = leb(); let lc = 0;
                for (let j = 0; j < nl; j++) { const cnt = leb(); u8[pos++]; lc += cnt; }
                code.push({ localsCount: lc, bodyStart: pos, bodyEnd: cend });
                pos = cend;
            }
        } else if (id === 11) {
            const n = leb();
            for (let i = 0; i < n; i++) {
                leb(); // flag
                let off = 0; const op = u8[pos++]; if (op === 0x41) off = sleb(); pos++;
                const dl = leb(); const bb = u8.slice(pos, pos + dl); pos += dl;
                data.push({ off, bytes: bb });
            }
        }
        pos = secEnd;
    }

    const globals = [0];
    const M = new Uint8Array(Math.max(mem.min, 1) * 65536);
    data.forEach((d) => M.set(d.bytes, d.off));

    // advance past one instruction (immediates included)
    const skip = (p: number): number => {
        const op = u8[p++];
        if (op === 0x02 || op === 0x03 || op === 0x04) return p + 1; // blocktype byte
        if (op === 0x0c || op === 0x0d || op === 0x10 || (op >= 0x20 && op <= 0x24)) { const sv = pos; pos = p; leb(); const np = pos; pos = sv; return np; }
        if (op === 0x41) { const sv = pos; pos = p; sleb(); const np = pos; pos = sv; return np; }
        if (op >= 0x28 && op <= 0x3e) { const sv = pos; pos = p; leb(); leb(); const np = pos; pos = sv; return np; }
        return p;
    };
    const matchEnd = (p: number): number => {
        let depth = 0, q = p;
        while (q < u8.length) {
            const op = u8[q];
            if (op === 0x02 || op === 0x03 || op === 0x04) depth++;
            else if (op === 0x0b) { if (depth === 0) return q; depth--; }
            q = skip(q);
        }
        return u8.length;
    };

    function run(fidx: number, args: number[]): number {
        const fn = code[fidx], ty = types[funcs[fidx]];
        const np = ty.params.length;
        const loc = new Int32Array(np + fn.localsCount);
        for (let i = 0; i < np; i++) loc[i] = args[i] | 0;
        const st: number[] = [], ctrl: any[] = [];
        let ip = fn.bodyStart;
        const END = fn.bodyEnd;
        const rdLeb = () => { let r = 0, s = 0, b; do { b = u8[ip++]; r |= (b & 0x7f) << s; s += 7; } while (b & 0x80); return r >>> 0; };
        const rdSleb = () => { let r = 0, s = 0, b; do { b = u8[ip++]; r |= (b & 0x7f) << s; s += 7; } while (b & 0x80); if (s < 32 && (b & 0x40)) r |= (-1 << s); return r | 0; };
        const branch = (k: number) => {
            const idx = ctrl.length - 1 - k, f = ctrl[idx];
            if (f.kind === 3) { ctrl.length = idx + 1; ip = f.start; }  // loop → jump to start
            else { ctrl.length = idx; ip = f.end + 1; }                  // block → jump past end
        };
        while (ip < END) {
            const op = u8[ip++];
            if (op === 0x02) { ip++; ctrl.push({ kind: 2, end: matchEnd(ip) }); }
            else if (op === 0x03) { ip++; ctrl.push({ kind: 3, start: ip, end: matchEnd(ip) }); }
            else if (op === 0x0b) { if (ctrl.length === 0) break; ctrl.pop(); }
            else if (op === 0x0c) { branch(rdLeb()); }
            else if (op === 0x0d) { const k = rdLeb(); if (st.pop()) branch(k); }
            else if (op === 0x0f) { break; }
            else if (op === 0x20) { st.push(loc[rdLeb()]); }
            else if (op === 0x21) { loc[rdLeb()] = st.pop()!; }
            else if (op === 0x22) { loc[rdLeb()] = st[st.length - 1]; }
            else if (op === 0x23) { st.push(globals[rdLeb()]); }
            else if (op === 0x24) { globals[rdLeb()] = st.pop()!; }
            else if (op === 0x41) { st.push(rdSleb()); }
            else if (op === 0x2d) { rdLeb(); const off = rdLeb(); const a = st.pop()!; st.push(M[(a >>> 0) + off]); }
            else if (op === 0x3a) { rdLeb(); const off = rdLeb(); const v = st.pop()!; const a = st.pop()!; M[(a >>> 0) + off] = v & 0xff; }
            else if (op === 0x6a) { const b = st.pop()!, a = st.pop()!; st.push((a + b) | 0); }
            else if (op === 0x6b) { const b = st.pop()!, a = st.pop()!; st.push((a - b) | 0); }
            else if (op === 0x6c) { const b = st.pop()!, a = st.pop()!; st.push(Math.imul(a, b)); }
            else if (op === 0x71) { const b = st.pop()!, a = st.pop()!; st.push(a & b); }
            else if (op === 0x72) { const b = st.pop()!, a = st.pop()!; st.push(a | b); }
            else if (op === 0x73) { const b = st.pop()!, a = st.pop()!; st.push(a ^ b); }
            else if (op === 0x74) { const b = st.pop()!, a = st.pop()!; st.push((a << (b & 31)) | 0); }
            else if (op === 0x76) { const b = st.pop()!, a = st.pop()!; st.push((a >>> (b & 31)) | 0); }
            else if (op === 0x75) { const b = st.pop()!, a = st.pop()!; st.push((a >> (b & 31)) | 0); }
            else if (op === 0x4f) { const b = st.pop()!, a = st.pop()!; st.push((a >>> 0) >= (b >>> 0) ? 1 : 0); }
            else if (op === 0x49) { const b = st.pop()!, a = st.pop()!; st.push((a >>> 0) < (b >>> 0) ? 1 : 0); }
            else if (op === 0x48) { const b = st.pop()!, a = st.pop()!; st.push((a | 0) < (b | 0) ? 1 : 0); }
            else if (op === 0x46) { const b = st.pop()!, a = st.pop()!; st.push(a === b ? 1 : 0); }
            else if (op === 0x45) { const a = st.pop()!; st.push(a === 0 ? 1 : 0); }
            else throw new Error("unsupported wasm opcode 0x" + op.toString(16));
        }
        return st.pop()!;
    }

    return {
        memory: M,
        call: (name: string, args: number[]) => run(exports[name].idx, args),
    };
}