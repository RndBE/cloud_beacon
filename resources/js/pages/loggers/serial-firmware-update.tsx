import {
    AlertTriangle,
    Check,
    CheckCircle2,
    Cpu,
    Eraser,
    FileDown,
    Loader2,
    RotateCcw,
    Send,
    Usb,
    XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ComponentType } from 'react';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import type { JsonRecord, RawSerialLink } from '@/hooks/use-logger-serial';
import { checkAppImage, YmodemError, ymodemSend } from '@/lib/ymodem';
import type { YmodemProgress } from '@/lib/ymodem';

export interface SerialFirmware {
    version: string | null;
    fileName: string;
    url: string;
    size: number | null;
}

type Phase =
    | 'idle'
    | 'loading'
    | 'reboot'
    | 'waiting'
    | 'header'
    | 'data'
    | 'finishing'
    | 'done'
    | 'error';

const STEPS: {
    phase: Phase;
    label: string;
    description: string;
    icon: ComponentType<{ className?: string }>;
}[] = [
    {
        phase: 'loading',
        label: 'Siapkan file firmware',
        description: 'Membaca dan memeriksa file .bin…',
        icon: FileDown,
    },
    {
        phase: 'reboot',
        label: 'Masuk bootloader',
        description: 'Mengirim {"OTA":{"cmd":"UART"}}, logger restart…',
        icon: RotateCcw,
    },
    {
        phase: 'waiting',
        label: 'Menunggu bootloader',
        description: "Menunggu sinyal 'C' dari bootloader…",
        icon: Cpu,
    },
    {
        phase: 'header',
        label: 'Hapus flash aplikasi',
        description: 'Bootloader menghapus firmware lama…',
        icon: Eraser,
    },
    {
        phase: 'data',
        label: 'Kirim firmware',
        // The block counter above the progress bar says enough here.
        description: '',
        icon: Send,
    },
    {
        phase: 'finishing',
        label: 'Selesai dan restart',
        description: 'Menutup transfer, logger menjalankan firmware baru…',
        icon: CheckCircle2,
    },
];

function stepIndex(phase: Phase): number {
    if (phase === 'done') return STEPS.length;
    return STEPS.findIndex((s) => s.phase === phase);
}

function formatKb(bytes: number): string {
    return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
}

/**
 * Firmware update over the USB cable: the logger reboots into its bootloader
 * ({"OTA":{"cmd":"UART"}}) and receives the .bin by YMODEM on the same port. A logger
 * whose application is broken already sits in the bootloader (recovery), so a missing
 * reply to the OTA command is not an error; the bootloader's 'C' decides.
 */
export function SerialFirmwareUpdate({
    firmware,
    connected,
    sendCommand,
    rawSession,
    disabled,
}: {
    firmware: SerialFirmware | null;
    connected: boolean;
    sendCommand: (
        payload: JsonRecord,
        expectedKey: string,
        timeoutMs?: number,
    ) => Promise<JsonRecord>;
    rawSession: <T>(run: (link: RawSerialLink) => Promise<T>) => Promise<T>;
    disabled?: boolean;
}) {
    const [source, setSource] = useState<'model' | 'file'>(
        firmware ? 'model' : 'file',
    );
    const [file, setFile] = useState<File | null>(null);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [phase, setPhaseState] = useState<Phase>('idle');
    // The step that was running when the update failed, for the step list.
    const [failedStep, setFailedStep] = useState(-1);
    const phaseRef = useRef<Phase>('idle');
    const setPhase = (next: Phase) => {
        phaseRef.current = next;
        setPhaseState(next);
    };
    const [progress, setProgress] = useState<YmodemProgress | null>(null);
    const [imageSize, setImageSize] = useState(0);
    const [error, setError] = useState<{
        message: string;
        erased: boolean;
    } | null>(null);
    const [rate, setRate] = useState<number | null>(null);
    const dataStartRef = useRef<number | null>(null);
    const abortRef = useRef<AbortController | null>(null);

    const running = phase !== 'idle' && phase !== 'done' && phase !== 'error';
    const fileName = source === 'model' ? firmware?.fileName : file?.name;

    // Leaving mid-transfer leaves the logger without firmware: ask before unloading.
    useEffect(() => {
        if (!running) return;
        const guard = (e: BeforeUnloadEvent) => {
            e.preventDefault();
        };
        window.addEventListener('beforeunload', guard);
        return () => window.removeEventListener('beforeunload', guard);
    }, [running]);

    async function loadImage(): Promise<{ bytes: Uint8Array; name: string }> {
        if (source === 'model') {
            if (!firmware)
                throw new Error('Model ini belum punya file firmware.');
            const res = await fetch(firmware.url, { cache: 'no-store' });
            if (!res.ok)
                throw new Error(
                    `Gagal mengunduh ${firmware.fileName} (server ${res.status}).`,
                );
            return {
                bytes: new Uint8Array(await res.arrayBuffer()),
                name: firmware.fileName,
            };
        }
        if (!file) throw new Error('Pilih file .bin dulu.');
        return {
            bytes: new Uint8Array(await file.arrayBuffer()),
            name: file.name,
        };
    }

    async function run() {
        setConfirmOpen(false);
        setDialogOpen(true);
        setError(null);
        setProgress(null);
        setRate(null);
        dataStartRef.current = null;
        const abort = new AbortController();
        abortRef.current = abort;
        let erased = false;

        try {
            setPhase('loading');
            const { bytes, name } = await loadImage();
            const invalid = checkAppImage(bytes);
            if (invalid) throw new Error(invalid);
            setImageSize(bytes.length);

            setPhase('reboot');
            try {
                const reply = await sendCommand(
                    { OTA: { cmd: 'UART' } },
                    'OTA',
                    5000,
                );
                const body = reply.OTA;
                const status =
                    body && typeof body === 'object'
                        ? (body as JsonRecord).status
                        : body;
                if (status === 'ERR' || status === 'INVALID')
                    throw new Error(
                        'Logger menolak perintah OTA UART. Firmware-nya mungkin belum mendukung update lewat serial.',
                    );
            } catch (e) {
                // No reply: the logger may already be in the bootloader (recovery). The
                // bootloader's 'C' below decides.
                if (e instanceof Error && /menolak/.test(e.message)) throw e;
            }

            setPhase('waiting');
            await rawSession((link) =>
                ymodemSend(link, bytes, name, {
                    signal: abort.signal,
                    onProgress: (p) => {
                        setProgress(p);
                        if (p.stage === 'data' || p.stage === 'finishing')
                            erased = true;
                        if (p.stage === 'data' && p.block > 0) {
                            dataStartRef.current ??= performance.now();
                            const seconds =
                                (performance.now() - dataStartRef.current) /
                                1000;
                            if (seconds > 0.5)
                                setRate((p.block * 1024) / seconds);
                        }
                        if (p.stage !== 'done') setPhase(p.stage);
                    },
                }),
            );
            setPhase('done');
        } catch (e) {
            const aborted =
                e instanceof DOMException && e.name === 'AbortError';
            setError({
                message: aborted
                    ? 'Update dibatalkan sebelum flash dihapus. Firmware lama tetap utuh.'
                    : e instanceof Error
                      ? e.message
                      : 'Update firmware gagal.',
                erased: e instanceof YmodemError ? e.flashErased : erased,
            });
            setFailedStep(stepIndex(phaseRef.current));
            setPhase('error');
        } finally {
            abortRef.current = null;
        }
    }

    const current = stepIndex(phase);
    const totalBlocks = progress?.totalBlocks ?? 0;
    const percent =
        phase === 'done'
            ? 100
            : totalBlocks > 0
              ? Math.round(((progress?.block ?? 0) / totalBlocks) * 100)
              : 0;
    const etaSeconds =
        rate && totalBlocks > 0
            ? Math.max(
                  0,
                  Math.round(
                      ((totalBlocks - (progress?.block ?? 0)) * 1024) / rate,
                  ),
              )
            : null;

    return (
        <div className="mt-3 space-y-3 rounded-lg border p-3">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                        <Usb className="size-4" />
                        Update via Serial (USB)
                    </p>
                </div>
                <span
                    className={`flex shrink-0 items-center gap-1.5 text-xs ${
                        connected
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-muted-foreground'
                    }`}
                >
                    <span
                        className={`size-2 rounded-full ${
                            connected
                                ? 'bg-emerald-500'
                                : 'bg-muted-foreground/40'
                        }`}
                    />
                    {connected ? 'USB terhubung' : 'USB terputus'}
                </span>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
                <Select
                    value={source}
                    onValueChange={(v) => setSource(v as 'model' | 'file')}
                    disabled={disabled || running}
                >
                    <SelectTrigger className="w-full sm:w-64">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="model" disabled={!firmware}>
                            {firmware
                                ? `Firmware model · ${firmware.fileName}`
                                : 'Firmware model (belum ada)'}
                        </SelectItem>
                        <SelectItem value="file">
                            File .bin dari komputer
                        </SelectItem>
                    </SelectContent>
                </Select>
                {source === 'file' && (
                    <Input
                        type="file"
                        accept=".bin,application/octet-stream"
                        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                        disabled={disabled || running}
                        className="sm:flex-1"
                    />
                )}
                {connected && (
                    <Button
                        onClick={() => setConfirmOpen(true)}
                        disabled={disabled || running || !fileName}
                        className="gap-1.5"
                    >
                        <Send className="size-3.5" />
                        Update via Serial
                    </Button>
                )}
            </div>

            <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            Update firmware via serial?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Logger restart ke bootloader, firmware lama dihapus,
                            lalu {fileName} dikirim lewat kabel USB (± 1 menit
                            per 500 KB). Jangan cabut kabel atau tutup halaman
                            sampai selesai.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Batal</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void run()}>
                            Mulai update
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <Dialog
                open={dialogOpen}
                onOpenChange={(open) => {
                    if (!running) setDialogOpen(open);
                }}
            >
                <DialogContent
                    className="max-h-[85vh] overflow-y-auto sm:max-w-lg"
                    onInteractOutside={(e) => {
                        if (running) e.preventDefault();
                    }}
                >
                    <DialogHeader>
                        <DialogTitle>Update firmware via serial</DialogTitle>
                        <DialogDescription>
                            {fileName}
                            {imageSize > 0 && ` · ${formatKb(imageSize)}`}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-2 py-2">
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                            <span>
                                {totalBlocks > 0
                                    ? `Blok ${progress?.block ?? 0}/${totalBlocks}`
                                    : 'Overall Progress'}
                                {progress && progress.retries > 0
                                    ? ` · ${progress.retries} kirim ulang`
                                    : ''}
                            </span>
                            <span className="font-mono">
                                {percent}%
                                {phase === 'data' && rate
                                    ? ` · ${(rate / 1024).toFixed(1)} KB/s`
                                    : ''}
                                {phase === 'data' && etaSeconds !== null
                                    ? ` · ${etaSeconds} dtk lagi`
                                    : ''}
                            </span>
                        </div>
                        <Progress
                            value={percent}
                            className={`h-2 [&>div]:transition-all ${
                                phase === 'error'
                                    ? '[&>div]:bg-red-500'
                                    : '[&>div]:bg-emerald-500'
                            }`}
                        />
                    </div>

                    <div className="space-y-1">
                        {STEPS.map((step, index) => {
                            const isDone =
                                phase === 'error'
                                    ? index < failedStep
                                    : index < current;
                            const isError =
                                phase === 'error' && index === failedStep;
                            const isActive = running && index === current;
                            const Icon = step.icon;
                            return (
                                <div
                                    key={step.phase}
                                    className={`flex items-center gap-3 rounded-lg border px-3 py-2 ${
                                        isError
                                            ? 'border-red-500/40 bg-red-500/5'
                                            : isActive
                                              ? 'border-emerald-500/40 bg-emerald-500/5'
                                              : isDone
                                                ? 'border-emerald-500/20 bg-emerald-500/5'
                                                : 'border-transparent'
                                    }`}
                                >
                                    <div
                                        className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${
                                            isError
                                                ? 'bg-red-500/10 text-red-500'
                                                : isDone || isActive
                                                  ? 'bg-emerald-500/10 text-emerald-500'
                                                  : 'bg-muted text-muted-foreground'
                                        }`}
                                    >
                                        {isError ? (
                                            <XCircle className="size-4" />
                                        ) : isDone ? (
                                            <Check className="size-4" />
                                        ) : isActive ? (
                                            <Loader2 className="size-4 animate-spin" />
                                        ) : (
                                            <Icon className="size-4" />
                                        )}
                                    </div>
                                    <div className="min-w-0">
                                        <p
                                            className={`text-sm font-medium ${
                                                isError
                                                    ? 'text-red-600 dark:text-red-400'
                                                    : isDone
                                                      ? 'text-emerald-600 dark:text-emerald-400'
                                                      : isActive
                                                        ? 'text-foreground'
                                                        : 'text-muted-foreground'
                                            }`}
                                        >
                                            {step.label}
                                        </p>
                                        {isActive && step.description && (
                                            <p className="text-xs text-muted-foreground">
                                                {step.description}
                                            </p>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {phase === 'done' && (
                        <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="size-4 shrink-0" />
                            Firmware terkirim. Logger menjalankan firmware baru;
                            sync ulang untuk membaca versinya.
                        </div>
                    )}
                    {error && (
                        <div className="space-y-1 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
                            <p className="flex items-start gap-2">
                                <XCircle className="mt-0.5 size-4 shrink-0" />
                                {error.message}
                            </p>
                            {error.erased && (
                                <p className="flex items-start gap-2 text-amber-700 dark:text-amber-300">
                                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                                    Firmware lama sudah terhapus. Logger tetap
                                    di bootloader dan menunggu kiriman ulang:
                                    klik Update via Serial lagi.
                                </p>
                            )}
                        </div>
                    )}

                    <DialogFooter>
                        {phase === 'waiting' && (
                            <Button
                                variant="outline"
                                onClick={() => abortRef.current?.abort()}
                            >
                                Batalkan
                            </Button>
                        )}
                        <Button
                            variant={phase === 'error' ? 'outline' : 'default'}
                            disabled={running}
                            onClick={() => setDialogOpen(false)}
                        >
                            {running ? (
                                <>
                                    <Loader2 className="mr-2 size-4 animate-spin" />
                                    Mengirim…
                                </>
                            ) : (
                                'Tutup'
                            )}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
