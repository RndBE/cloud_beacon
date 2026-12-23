import { RefreshCw, Save, Send, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
    HTTP_PUSH_MAX,
    buildHttpPushSet,
    explainHttpPushError,
    formFromSaved,
    getFormPair,
    isDirty,
    oneLine,
    parseHttpPushGet,
    setFormPair,
} from '@/lib/http-push';
import type {
    HttpPushError,
    HttpPushForm,
    HttpPushSaved,
} from '@/lib/http-push';
import { pushToast } from '@/lib/logger-toast';

type Reply = { success: boolean; message?: string; data?: unknown };
type SensorName = { nama: string; nilai: number | null; satuan: string };

interface HttpPushCardProps {
    // The logger's own id, as {{id_logger}} will read on the device.
    deviceId: string;
    canSend: boolean;
    // Why canSend is false, shown next to the disabled button.
    unavailableReason?: string;
    readOnly: boolean;
    run: (module: string, payload: Record<string, unknown>) => Promise<Reply>;
    loadSensorNames: () => Promise<SensorName[] | null>;
    confirm: (message: string, onConfirm: () => void) => void;
}

const inputClass = 'h-8';
const selectClass =
    'h-8 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

function Field({
    label,
    error,
    children,
    hint,
}: {
    label: string;
    error?: string;
    children: ReactNode;
    hint?: string;
}) {
    return (
        <div className="space-y-1.5">
            <Label className="text-xs">{label}</Label>
            {children}
            {error ? (
                <p className="text-[11px] text-red-600 dark:text-red-400">
                    {error}
                </p>
            ) : (
                hint && (
                    <p className="text-[11px] text-muted-foreground">{hint}</p>
                )
            )}
        </div>
    );
}

// The logger's reply to a failed command: {"HTTP_PUSH":{"status":"ERR","msg":..,"field":..,"source":..}}
function describeFailure(reply: Reply): string {
    const inner = (reply.data as { HTTP_PUSH?: Record<string, unknown> })
        ?.HTTP_PUSH;
    const msg = String(inner?.msg ?? reply.message ?? 'Gagal.');
    const field = inner?.field ? String(inner.field) : '';
    const source = inner?.source ? String(inner.source) : '';
    const known: Record<string, string> = {
        'source not found': `Sensor ${source} tidak ditemukan di logger.`,
        'template error': 'Penulisan {{ }} di isi salah.',
        'url changed, send header too': 'Alamat berubah: isi ulang API key.',
        incomplete: `Isi ${field || 'url dan isi'} dulu sebelum diaktifkan.`,
        invalid: `Nilai ${field || 'salah satu isian'} tidak sah.`,
        busy: 'Logger sedang mengirim data. Coba lagi sebentar.',
        'decrypt failed':
            'Logger gagal membuka API key. Setelan lama tetap dipakai.',
        'not supported on this board': 'Papan ini tidak mendukung HTTP Push.',
    };
    return known[msg] ?? explainHttpPushError(msg) ?? msg;
}

// Sample value for the preview: what the logger would substitute, formatted like the real push.
function renderPreview(
    body: string,
    type: 'form' | 'json',
    names: SensorName[],
    loggerId: string,
): string {
    return oneLine(body).replace(/\{\{([^{}]*)\}\}/g, (_, raw: string) => {
        const [name, mul] = raw.split('*');
        let value: string;
        if (name === 'waktu') {
            // Browser clock as a stand-in: the logger fills in its own RTC time.
            const now = new Date();
            const pad = (n: number) => String(n).padStart(2, '0');
            value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
        } else if (name === 'id_logger') value = loggerId;
        else {
            const sensor = names.find((s) => s.nama === name);
            if (!sensor || sensor.nilai === null)
                return type === 'json' ? 'null' : '';
            const n = sensor.nilai * (mul ? Number(mul) || 1 : 1);
            value = String(Number(n.toFixed(6)));
        }
        return type === 'form' ? encodeURIComponent(value) : value;
    });
}

export function HttpPushCard({
    deviceId,
    canSend,
    unavailableReason,
    readOnly,
    run,
    loadSensorNames,
    confirm,
}: HttpPushCardProps) {
    const [status, setStatus] = useState<
        'unread' | 'loading' | 'ok' | 'unsupported' | 'error'
    >('unread');
    const [statusText, setStatusText] = useState('');
    const [saved, setSaved] = useState<HttpPushSaved | null>(null);
    const [form, setForm] = useState<HttpPushForm>(formFromSaved(null));
    const [errors, setErrors] = useState<HttpPushError[]>([]);
    const [busy, setBusy] = useState<'save' | 'test' | null>(null);
    const [names, setNames] = useState<SensorName[]>([]);
    const [pickSensor, setPickSensor] = useState('');
    const [pickMul, setPickMul] = useState('');
    // Fixed text field, e.g. the device id the platform knows this logger by.
    const [fixedName, setFixedName] = useState('device_id_unik');
    const [fixedValue, setFixedValue] = useState('');
    const [testResult, setTestResult] = useState<{
        ok: boolean;
        text: string;
        resp?: string;
    } | null>(null);
    const bodyRef = useRef<HTMLTextAreaElement>(null);
    const mounted = useRef(true);
    const namesRequested = useRef(false);

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    const err = (field: keyof HttpPushForm) =>
        errors.find((e) => e.field === field)?.text;
    const set = (patch: Partial<HttpPushForm>) => {
        setForm((prev) => ({ ...prev, ...patch }));
        setErrors([]);
    };
    const disabled = !canSend || readOnly || busy !== null;
    const dirty = status === 'ok' && isDirty(form, saved);

    async function read(): Promise<HttpPushSaved | null> {
        setStatus('loading');
        // One command at a time: the logger answers a single request before it takes the next, so
        // the sensor list is fetched only after this GET has come back, and never holds it up.
        const reply = await run('HTTP_PUSH', {
            HTTP_PUSH: { cmd: 'GET' },
        }).catch(
            (error: unknown): Reply => ({
                success: false,
                message:
                    error instanceof Error ? error.message : 'Request gagal.',
            }),
        );
        if (!mounted.current) return null;

        const parsed = reply.success ? parseHttpPushGet(reply.data) : null;
        if (!parsed) {
            const text = reply.message ?? '';
            // No answer, or "not supported": firmware older than HTTP_PUSH, or a non-F407 board.
            const old = /timeout|tidak merespons|not supported|unknown/i.test(
                text,
            );
            setStatus(old ? 'unsupported' : 'error');
            setStatusText(
                old
                    ? 'Logger tidak menjawab HTTP_PUSH. Perlu update firmware, atau papan ini bukan F407.'
                    : text || 'Gagal membaca setelan.',
            );
            return null;
        }
        setSaved(parsed);
        setForm(formFromSaved(parsed));
        setErrors([]);
        setStatus('ok');
        setStatusText('');
        // The form is already usable; the sensor dropdown and preview fill in when this lands.
        if (!namesRequested.current) {
            namesRequested.current = true;
            void loadSensorNames()
                .then((sensors) => {
                    if (sensors && mounted.current) setNames(sensors);
                    else namesRequested.current = false;
                })
                .catch(() => {
                    namesRequested.current = false;
                });
        }
        return parsed;
    }

    async function save() {
        const { errors: found, payload } = buildHttpPushSet(form, saved);
        setErrors(found);
        if (found.length > 0) return;

        setBusy('save');
        try {
            const reply = await run('HTTP_PUSH', { HTTP_PUSH: payload });
            if (!reply.success) {
                pushToast({
                    title: 'HTTP Push gagal disimpan',
                    description: describeFailure(reply),
                    variant: 'error',
                });
                return;
            }
            pushToast({
                title: 'Setelan HTTP Push tersimpan',
                variant: 'success',
            });
            // The key must not linger in the browser once the logger has it.
            setForm((prev) => ({
                ...prev,
                headerValue: '',
                clearHeader: false,
            }));
            await read();
        } finally {
            if (mounted.current) setBusy(null);
        }
    }

    // Serial returns the first frame ({"status":"SENDING"}) and the result later; over MQTT the
    // backend already waited for it. Either way, GET shows what actually happened.
    async function pollResult(before: string) {
        for (let i = 0; i < 20; i++) {
            await new Promise((resolve) => setTimeout(resolve, 3000));
            if (!mounted.current) return null;
            const reply = await run('HTTP_PUSH', {
                HTTP_PUSH: { cmd: 'GET' },
            }).catch(() => null);
            const parsed = reply?.success ? parseHttpPushGet(reply.data) : null;
            if (parsed && parsed.last !== before) return parsed;
        }
        return null;
    }

    function sendTest() {
        confirm(
            'TES mengirim data sungguhan ke server tujuan memakai setelan yang tersimpan di logger. Lanjutkan?',
            async () => {
                setBusy('test');
                setTestResult(null);
                try {
                    const reply = await run('HTTP_PUSH', {
                        HTTP_PUSH: { cmd: 'TES' },
                    });
                    const inner = (
                        reply.data as { HTTP_PUSH?: Record<string, unknown> }
                    )?.HTTP_PUSH;
                    let outcome: { ok: boolean; text: string; resp?: string };

                    if (
                        reply.success &&
                        String(inner?.status).toUpperCase() === 'OK'
                    ) {
                        outcome = {
                            ok: true,
                            text: `Berhasil, server menjawab ${String(inner?.code ?? '')}`.trim(),
                        };
                    } else if (
                        String(inner?.status).toUpperCase() === 'SENDING'
                    ) {
                        const after = await pollResult(saved?.last ?? '');
                        outcome = after
                            ? after.err
                                ? {
                                      ok: false,
                                      text:
                                          explainHttpPushError(after.err) ??
                                          after.err,
                                  }
                                : {
                                      ok: true,
                                      text: `Berhasil, server menjawab ${after.code}`,
                                  }
                            : {
                                  ok: false,
                                  text: 'Belum ada hasil. Tekan Baca lagi nanti dan lihat Status terakhir.',
                              };
                    } else {
                        const text = String(
                            inner?.msg ?? reply.message ?? 'Gagal.',
                        );
                        outcome = {
                            ok: false,
                            text:
                                explainHttpPushError(text) ??
                                describeFailure(reply),
                            resp: inner?.resp ? String(inner.resp) : undefined,
                        };
                    }
                    setTestResult(outcome);
                    pushToast({
                        title: outcome.ok
                            ? 'Tes kirim berhasil'
                            : 'Tes kirim gagal',
                        description: outcome.text,
                        variant: outcome.ok ? 'success' : 'error',
                    });
                    // last / code / err changed on the logger.
                    void read();
                } finally {
                    if (mounted.current) setBusy(null);
                }
            },
        );
    }

    function applyFixedText() {
        const name = fixedName.trim();
        if (!name || fixedValue === '') return;
        if (form.type === 'form') {
            set({ body: setFormPair(oneLine(form.body), name, fixedValue) });
            return;
        }
        // json: written at the cursor; commas and braces stay the operator's to place.
        const token = `${JSON.stringify(name)}:${JSON.stringify(fixedValue)}`;
        const el = bodyRef.current;
        const at = el?.selectionStart ?? form.body.length;
        const end = el?.selectionEnd ?? at;
        set({ body: form.body.slice(0, at) + token + form.body.slice(end) });
    }

    function insertPlaceholder() {
        if (!pickSensor) return;
        const mul =
            pickMul && Number(pickMul) !== 1 && Number.isFinite(Number(pickMul))
                ? `*${Number(pickMul)}`
                : '';
        const token = `{{${pickSensor}${mul}}}`;
        const el = bodyRef.current;
        const at = el?.selectionStart ?? form.body.length;
        const end = el?.selectionEnd ?? at;
        set({ body: form.body.slice(0, at) + token + form.body.slice(end) });
    }

    const bodyBytes = new TextEncoder().encode(oneLine(form.body)).length;
    const unknownSensors = useMemo(() => {
        if (names.length === 0) return [];
        const known = new Set([
            'waktu',
            'id_logger',
            ...names.map((n) => n.nama),
        ]);
        return [
            ...new Set(
                [...form.body.matchAll(/\{\{([^{}*]*)(?:\*[^{}]*)?\}\}/g)]
                    .map((m) => m[1])
                    .filter((name) => name && !known.has(name)),
            ),
        ];
    }, [form.body, names]);
    const preview = useMemo(
        () =>
            form.body
                ? renderPreview(form.body, form.type, names, deviceId)
                : '',
        [form.body, form.type, names, deviceId],
    );
    const headerHint = saved?.header
        ? `Tersimpan: ${saved.header}. Kosongkan nilai untuk tetap memakai key ini.`
        : 'Belum ada header tersimpan.';

    if (status !== 'ok') {
        return (
            <div className="flex flex-wrap items-center gap-3">
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    disabled={!canSend || status === 'loading'}
                    onClick={() => void read()}
                >
                    <RefreshCw
                        className={`size-3.5 ${status === 'loading' ? 'animate-spin' : ''}`}
                    />
                    {status === 'loading' ? 'Membaca…' : 'Baca setelan'}
                </Button>
                <p
                    className={`text-xs ${status === 'unread' ? 'text-muted-foreground' : 'text-amber-600 dark:text-amber-400'}`}
                >
                    {!canSend && unavailableReason
                        ? unavailableReason
                        : status === 'unread'
                          ? 'Setelan belum dibaca dari logger.'
                          : statusText}
                </p>
            </div>
        );
    }

    return (
        <div className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-4">
                <Field label="Aktif (kirim tiap jam)">
                    <select
                        className={selectClass}
                        value={form.enable ? '1' : '0'}
                        disabled={disabled}
                        onChange={(e) =>
                            set({ enable: e.target.value === '1' })
                        }
                    >
                        <option value="1">Enable</option>
                        <option value="0">Disable</option>
                    </select>
                </Field>
                <div className="sm:col-span-3">
                    <Field label="Alamat server" error={err('url')}>
                        <Input
                            className={inputClass}
                            value={form.url}
                            disabled={disabled}
                            onChange={(e) => set({ url: e.target.value })}
                            placeholder="https://server.contoh.id/api/data"
                        />
                    </Field>
                </div>
            </div>
            {form.url.startsWith('http://') && (
                <p className="flex items-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                    <TriangleAlert className="size-3.5" /> http:// mengirim data
                    dan API key tanpa enkripsi. Pakai https:// bila bisa.
                </p>
            )}

            <div className="grid gap-3 sm:grid-cols-4">
                <Field label="Metode">
                    <select
                        className={selectClass}
                        value={form.method}
                        disabled={disabled}
                        onChange={(e) => {
                            const method = e.target.value as 'POST' | 'GET';
                            set({
                                method,
                                ...(method === 'GET' ? { type: 'form' } : {}),
                            });
                        }}
                    >
                        <option value="POST">POST</option>
                        <option value="GET">GET</option>
                    </select>
                </Field>
                <Field label="Format isi" error={err('type')}>
                    <select
                        className={selectClass}
                        value={form.type}
                        disabled={disabled || form.method === 'GET'}
                        onChange={(e) =>
                            set({ type: e.target.value as 'form' | 'json' })
                        }
                    >
                        <option value="form">form</option>
                        <option value="json">json</option>
                    </select>
                </Field>
                <Field label="Kode berhasil" error={err('ok')}>
                    <Input
                        className={inputClass}
                        inputMode="numeric"
                        value={form.ok}
                        disabled={disabled}
                        onChange={(e) =>
                            set({
                                ok: e.target.value
                                    .replace(/\D/g, '')
                                    .slice(0, 3),
                            })
                        }
                    />
                </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
                <Field label="Nama header" error={err('headerName')}>
                    <Input
                        className={inputClass}
                        value={form.headerName}
                        disabled={disabled || form.clearHeader}
                        onChange={(e) => set({ headerName: e.target.value })}
                        placeholder="X-API-KEY"
                    />
                </Field>
                <div className="sm:col-span-2">
                    <Field
                        label="API key"
                        error={err('headerValue')}
                        hint={headerHint}
                    >
                        <Input
                            className={inputClass}
                            type="password"
                            autoComplete="new-password"
                            value={form.headerValue}
                            disabled={disabled || form.clearHeader}
                            onChange={(e) =>
                                set({ headerValue: e.target.value })
                            }
                            placeholder="Isi untuk mengganti"
                        />
                    </Field>
                </div>
                <label className="flex items-end gap-1.5 pb-1.5 text-xs">
                    <input
                        type="checkbox"
                        checked={form.clearHeader}
                        disabled={disabled || !saved?.header}
                        onChange={(e) =>
                            set({
                                clearHeader: e.target.checked,
                                headerValue: '',
                            })
                        }
                    />
                    Hapus header
                </label>
            </div>
            <Field
                label={`Isi data (${bodyBytes} / ${HTTP_PUSH_MAX.body} byte)`}
                error={err('body')}
            >
                <div className="grid gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            className={`${selectClass} max-w-64`}
                            value={pickSensor}
                            disabled={disabled}
                            onChange={(e) => setPickSensor(e.target.value)}
                        >
                            <option value="">Pilih sensor…</option>
                            <option value="waktu">waktu (waktu logger)</option>
                            <option value="id_logger">id_logger</option>
                            {names.map((sensor) => (
                                <option key={sensor.nama} value={sensor.nama}>
                                    {sensor.nama}
                                    {sensor.satuan && sensor.satuan !== '-'
                                        ? ` (${sensor.satuan})`
                                        : ''}
                                </option>
                            ))}
                        </select>
                        <Input
                            className={`${inputClass} w-24`}
                            inputMode="decimal"
                            placeholder="× pengali"
                            value={pickMul}
                            disabled={disabled}
                            onChange={(e) =>
                                setPickMul(
                                    e.target.value.replace(/[^\d.]/g, ''),
                                )
                            }
                        />
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={disabled || !pickSensor}
                            onClick={insertPlaceholder}
                        >
                            Sisipkan
                        </Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <Input
                            className={`${inputClass} w-44`}
                            value={fixedName}
                            disabled={disabled}
                            onChange={(e) => setFixedName(e.target.value)}
                            placeholder="nama field"
                            aria-label="Nama field teks tetap"
                        />
                        <Input
                            className={`${inputClass} w-64`}
                            value={fixedValue}
                            disabled={disabled}
                            onChange={(e) => setFixedValue(e.target.value)}
                            placeholder="isi teks, misalnya TMAT SMA_TP_15"
                            aria-label="Isi teks tetap"
                        />
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={
                                disabled ||
                                !fixedName.trim() ||
                                fixedValue === ''
                            }
                            onClick={applyFixedText}
                        >
                            Pakai teks
                        </Button>
                        {form.type === 'form' &&
                            getFormPair(form.body, fixedName) !== '' && (
                                <span className="text-[11px] text-muted-foreground">
                                    Sekarang:{' '}
                                    {getFormPair(form.body, fixedName)}
                                </span>
                            )}
                    </div>
                    <Textarea
                        ref={bodyRef}
                        className="min-h-24 font-mono text-xs"
                        value={form.body}
                        disabled={disabled}
                        onChange={(e) => set({ body: e.target.value })}
                        placeholder={
                            form.type === 'form'
                                ? 'tma={{APMS.TMA*100}}&hujan={{APMS.Rainfall_Hour}}&id_alat=ALAT-01'
                                : '{"id":"{{id_logger}}","tma":{{APMS.TMA}}}'
                        }
                    />
                </div>
            </Field>
            {unknownSensors.length > 0 && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    Sensor tidak ditemukan di logger:{' '}
                    {unknownSensors.join(', ')}
                </p>
            )}
            {preview && (
                <div>
                    <p className="mb-1 text-[11px] font-medium">
                        Pratinjau (nilai sensor saat ini)
                    </p>
                    <pre className="max-h-24 overflow-auto rounded-md border bg-muted/30 p-2 font-mono text-[11px] break-all whitespace-pre-wrap">
                        {preview}
                    </pre>
                </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
                <Button
                    type="button"
                    size="sm"
                    className="gap-1.5"
                    disabled={disabled || !dirty}
                    onClick={() => void save()}
                >
                    <Save className="size-3.5" />
                    {busy === 'save' ? 'Menyimpan…' : 'Simpan'}
                </Button>
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    disabled={disabled || dirty || !saved?.url || !saved?.body}
                    title={
                        dirty
                            ? 'Simpan perubahan dulu: TES memakai setelan yang tersimpan di logger.'
                            : undefined
                    }
                    onClick={sendTest}
                >
                    <Send className="size-3.5" />
                    {busy === 'test' ? 'Mengirim…' : 'Tes kirim'}
                </Button>
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="gap-1.5"
                    disabled={disabled}
                    onClick={() => void read()}
                >
                    <RefreshCw className="size-3.5" /> Baca ulang
                </Button>
                {dirty && (
                    <span className="text-[11px] text-muted-foreground">
                        Ada perubahan yang belum disimpan.
                    </span>
                )}
            </div>

            {testResult && (
                <div
                    className={`rounded-md border p-2 text-xs ${testResult.ok ? 'border-emerald-500/30 text-emerald-700 dark:text-emerald-400' : 'border-red-500/30 text-red-600 dark:text-red-400'}`}
                >
                    {testResult.text}
                    {testResult.resp && (
                        // Server text from a third party: plain text only, never HTML.
                        <pre className="mt-1 font-mono text-[11px] break-all whitespace-pre-wrap">
                            {testResult.resp}
                        </pre>
                    )}
                </div>
            )}

            {saved && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border bg-muted/20 px-3 py-2 text-xs">
                    <span className="font-medium">Status terakhir</span>
                    <span>
                        Kirim: {saved.last || 'belum ada sejak logger menyala'}
                    </span>
                    {saved.last && <span>Kode: {saved.code || '—'}</span>}
                    <Badge variant="outline" className="text-emerald-600">
                        berhasil {saved.okToday}
                    </Badge>
                    <Badge variant="outline" className="text-red-600">
                        gagal {saved.failToday}
                    </Badge>
                    {saved.err && (
                        <span className="text-red-600 dark:text-red-400">
                            {saved.err}
                            {explainHttpPushError(saved.err) &&
                                ` — ${explainHttpPushError(saved.err)}`}
                        </span>
                    )}
                </div>
            )}
        </div>
    );
}
