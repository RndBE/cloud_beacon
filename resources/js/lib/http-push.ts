// HTTP_PUSH — hourly push of sensor values from an F407 BL11/BL110/BL1100 to one third-party
// HTTP(S) server. Pure helpers (parse the GET reply, validate and build the SET command) so the
// rules live in one place and the card stays presentational.
//
// The API key is entered in plain text here and sent to the backend over HTTPS; the backend seals
// it (AES-128-GCM) before it is published on MQTT. Nothing in this file touches a key.

export const HTTP_PUSH_MAX = { url: 191, host: 63, header: 255, body: 1023 };

export type HttpPushMethod = 'POST' | 'GET';
export type HttpPushType = 'form' | 'json';

export interface HttpPushSaved {
    enable: boolean;
    url: string;
    method: HttpPushMethod;
    type: HttpPushType;
    // Masked by the logger: "X-API-KEY: ****4F2A". Never send this back in a SET.
    header: string;
    ok: number;
    body: string;
    last: string;
    code: number;
    okToday: number;
    failToday: number;
    err: string;
}

export interface HttpPushForm {
    enable: boolean;
    url: string;
    method: HttpPushMethod;
    type: HttpPushType;
    headerName: string;
    // Empty = leave the stored key alone (unless clearHeader).
    headerValue: string;
    clearHeader: boolean;
    ok: string;
    body: string;
}

export interface HttpPushError {
    field: keyof HttpPushForm;
    text: string;
}

const byteLen = (text: string) => new TextEncoder().encode(text).length;
const PLACEHOLDER = /\{\{[^{}]*\}\}/g;

// The firmware rejects \n, \t and \u escapes inside the command, so a pasted multi-line JSON is
// collapsed to one line first.
export const oneLine = (text: string) =>
    text.replace(/\s*[\r\n]+\s*/g, '').replace(/\t/g, ' ');

export function parseHttpPushGet(data: unknown): HttpPushSaved | null {
    const inner = (data as { HTTP_PUSH?: Record<string, unknown> } | undefined)
        ?.HTTP_PUSH;
    if (!inner || inner.enable === undefined) return null;

    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    const num = (value: unknown) => {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : 0;
    };

    return {
        enable: Number(inner.enable) === 1,
        url: text(inner.url),
        method: inner.method === 'GET' ? 'GET' : 'POST',
        type: inner.type === 'json' ? 'json' : 'form',
        header: text(inner.header),
        ok: num(inner.ok) || 200,
        body: text(inner.body),
        last: text(inner.last),
        code: num(inner.code),
        okToday: num(inner.ok_today),
        failToday: num(inner.fail_today),
        err: text(inner.err),
    };
}

export function formFromSaved(saved: HttpPushSaved | null): HttpPushForm {
    const colon = saved?.header.indexOf(':') ?? -1;
    return {
        enable: saved?.enable ?? false,
        url: saved?.url ?? '',
        method: saved?.method ?? 'POST',
        type: saved?.type ?? 'form',
        headerName:
            saved && colon > 0 ? saved.header.slice(0, colon).trim() : '',
        headerValue: '',
        clearHeader: false,
        ok: String(saved?.ok ?? 200),
        body: saved?.body ?? '',
    };
}

// What the form would send, for the unsaved-changes check and for SET.
export function isDirty(form: HttpPushForm, saved: HttpPushSaved | null) {
    const base = formFromSaved(saved);
    return (
        form.headerValue !== '' ||
        form.clearHeader ||
        (Object.keys(base) as (keyof HttpPushForm)[]).some(
            (key) => key !== 'headerValue' && form[key] !== base[key],
        )
    );
}

export function buildHttpPushSet(
    form: HttpPushForm,
    saved: HttpPushSaved | null,
): { errors: HttpPushError[]; payload: Record<string, unknown> } {
    const errors: HttpPushError[] = [];
    const bad = (field: keyof HttpPushForm, text: string) =>
        errors.push({ field, text });
    const body = oneLine(form.body);
    const url = form.url.trim();
    const ok = Number(form.ok);
    const hadHeader = (saved?.header ?? '') !== '';
    const nameChanged =
        form.headerName.trim() !== formFromSaved(saved).headerName;
    const headerChanged =
        form.headerValue !== '' || form.clearHeader || nameChanged;
    const urlChanged = url !== (saved?.url ?? '');

    if (url) {
        const host = /^https?:\/\/([^:/?#]+)/.exec(url)?.[1];
        if (
            !host ||
            host.length > HTTP_PUSH_MAX.host ||
            url.length > HTTP_PUSH_MAX.url ||
            !/^[\x21-\x7E]+$/.test(url) ||
            /["#]/.test(url)
        ) {
            bad(
                'url',
                'Alamat tidak sah (harus http:// atau https://, tanpa spasi, " dan #).',
            );
        }
    }

    if (!form.clearHeader && (form.headerValue !== '' || nameChanged)) {
        if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(form.headerName.trim())) {
            bad('headerName', 'Nama header tidak sah.');
        } else if (
            /^(content-type|content-length|host)$/i.test(form.headerName.trim())
        ) {
            bad(
                'headerName',
                'Content-Type, Content-Length, dan Host diisi logger sendiri.',
            );
        }
        if (form.headerValue === '') {
            bad('headerValue', 'Isi API key untuk header ini.');
        } else if (
            !/^[\x20-\x7E]+$/.test(form.headerValue) ||
            form.headerValue.includes('"')
        ) {
            bad(
                'headerValue',
                'API key tidak boleh berisi " atau huruf non-ASCII.',
            );
        } else if (form.headerValue.includes('****')) {
            bad('headerValue', 'Isi API key yang asli, bukan samaran.');
        } else if (form.headerValue.startsWith('enc:')) {
            bad(
                'headerValue',
                'Tulis API key apa adanya; enkripsi dilakukan server.',
            );
        }
    }
    // Moving the push to another address must not carry the old key along silently.
    if (urlChanged && hadHeader && !headerChanged) {
        bad(
            'headerValue',
            'Alamat berubah: isi ulang API key, atau centang hapus header.',
        );
    }

    if (form.method === 'GET' && form.type === 'json') {
        bad('type', 'Metode GET hanya untuk format form.');
    }
    if (!Number.isInteger(ok) || ok < 200 || ok > 299) {
        bad('ok', 'Kode berhasil harus 200 sampai 299.');
    }
    if (form.enable && !url) bad('url', 'Isi alamat dulu sebelum diaktifkan.');
    if (form.enable && !body) bad('body', 'Isi dulu sebelum diaktifkan.');
    if (byteLen(body) > HTTP_PUSH_MAX.body) {
        bad('body', `Isi lebih dari ${HTTP_PUSH_MAX.body} byte.`);
    }

    const fixed = body.replace(PLACEHOLDER, '0');
    if (fixed.includes('{{') || fixed.includes('}}')) {
        bad('body', 'Penulisan {{ }} salah.');
    } else if (body && form.type === 'json') {
        try {
            JSON.parse(fixed);
        } catch {
            bad('body', 'Bukan JSON yang sah.');
        }
    }
    if (form.type === 'form' && !/^[A-Za-z0-9\-._~!'()*%=&+]*$/.test(fixed)) {
        bad('body', 'Teks tetap harus di-encode (spasi, &, / dan sebagainya).');
    }
    for (const match of body.matchAll(PLACEHOLDER)) {
        if (match[0].length - 4 > 47) {
            bad('body', 'Isi {{ }} lebih dari 47 karakter.');
            break;
        }
    }

    const payload: Record<string, unknown> = {
        cmd: 'SET',
        enable: form.enable ? 1 : 0,
        url,
        method: form.method,
        type: form.type,
        ok,
        body,
    };
    // The key is sealed against the url it is sent with, so the url always travels with a header.
    if (form.clearHeader) {
        payload.header = '';
    } else if (headerChanged) {
        payload.header = `${form.headerName.trim()}: ${form.headerValue}`;
    }

    return { errors, payload };
}

// err/msg from the logger → what the operator should do. Unknown text is shown as it is.
export function explainHttpPushError(text: string): string | null {
    const known: [RegExp, string][] = [
        [/^http (401|403)/, 'API key salah. Isi ulang header.'],
        [/^http 404/, 'Alamat tidak ditemukan. Periksa URL.'],
        [
            /^http (400|422)/,
            'Isi ditolak server. Periksa nama field dan format.',
        ],
        [/^http 30[12]/, 'Alamat dialihkan. Pakai alamat tujuan akhirnya.'],
        [/^http 5\d\d/, 'Server bermasalah. Logger mencoba lagi.'],
        [
            /^http 200/,
            'Server menjawab 200 tetapi kode berhasil disetel angka lain.',
        ],
        [/^DNS/, 'Nama server tidak ditemukan. Periksa URL dan internet.'],
        [
            /^connect/,
            'Server tidak bisa dihubungi. Periksa URL, port, dan internet.',
        ],
        [/^timeout/, 'Server terlalu lama menjawab. Coba lagi.'],
        [/^koneksi diputus/, 'Server menutup sambungan. Coba lagi.'],
        [/^TLS/, 'HTTPS gagal. Server mungkin hanya mendukung TLS 1.3.'],
        [/^jaringan/, 'Sinyal atau data seluler bermasalah.'],
        [/no valid sensor data/, 'Semua sensor di isi gagal dibaca.'],
        [
            /body too long/,
            'Isi terlalu panjang setelah nilai sensor dimasukkan.',
        ],
        [
            /decrypt failed/,
            'Logger gagal membuka API key. Setelan lama tetap dipakai.',
        ],
    ];
    return known.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

// A fixed text value (e.g. a device id the operator chose) written into the body. Form values must
// be percent-encoded and the firmware does not do it for text outside {{ }}, so it is done here.
// A pair with the same name is replaced instead of adding a second one.
export function setFormPair(body: string, name: string, value: string): string {
    const key = encodeURIComponent(name.trim());
    const pair = `${key}=${encodeURIComponent(value)}`;
    const pairs = body === '' ? [] : body.split('&');
    const at = pairs.findIndex((entry) => entry.split('=')[0] === key);
    if (at >= 0) pairs[at] = pair;
    else pairs.push(pair);
    return pairs.join('&');
}

// The value of a pair as the operator typed it (decoded), or '' when absent or a {{ }} placeholder.
export function getFormPair(body: string, name: string): string {
    const key = encodeURIComponent(name.trim());
    const entry = body.split('&').find((item) => item.split('=')[0] === key);
    const raw = entry?.slice(key.length + 1) ?? '';
    if (raw === '' || raw.includes('{{')) return '';
    try {
        return decodeURIComponent(raw);
    } catch {
        return raw;
    }
}
