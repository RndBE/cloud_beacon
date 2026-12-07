import { Head, router, useForm, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    CheckCircle2,
    Download,
    FlaskConical,
    Pin,
    Plus,
    Trash2,
    UploadCloud,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import AppLayout from '@/layouts/app-layout';
import type { BreadcrumbItem } from '@/types';

/**
 * Halaman Firmware Riset — superadmin-only (route dijaga
 * `permission:production.firmware-research`, yang tidak dimiliki role mana pun).
 *
 * Bedanya dengan halaman Models: di sana tiap model punya SATU slot firmware,
 * yaitu rilis production yang dipakai semua unit lapangan. Di sini tiap model
 * boleh punya banyak build riset sekaligus, satu ditandai aktif, dan tiap logger
 * dipindah ke kanal riset satu per satu.
 */

interface ResearchBuild {
    id: number;
    version: string;
    fileName: string;
    fileSize: number | null;
    fileUrl: string;
    notes: string | null;
    isActive: boolean;
    pinnedCount: number;
    uploaderName: string | null;
    createdAt: string | null;
}

interface ModelWithBuilds {
    id: number;
    name: string;
    productionVersion: string | null;
    /** Prefix yang device harapkan di `ver`, mis. "BL-1100-v". */
    versionPrefix: string;
    builds: ResearchBuild[];
}

interface LoggerRow {
    id: number;
    name: string;
    deviceIdentifier: string | null;
    model: string | null;
    status: string | null;
    firmwareVersion: string | null;
    channel: 'production' | 'research';
    pinnedBuildId: number | null;
    pinnedVersion: string | null;
}

interface PageProps {
    models: ModelWithBuilds[];
    loggers: LoggerRow[];
}

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Dashboard', href: '/dashboard' },
    { title: 'Production', href: '/production' },
    { title: 'Firmware Riset', href: '/production/research-firmware' },
];

function formatBytes(bytes: number | null) {
    if (!bytes) return '—';
    if (bytes < 1024) return `${bytes} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${kb.toFixed(1)} KB`;
    return `${(kb / 1024).toFixed(1)} MB`;
}

export default function ResearchFirmwareIndex({ models, loggers }: PageProps) {
    const { flash } = usePage<{
        flash: { success?: string; error?: string };
    }>().props;
    const [uploadTarget, setUploadTarget] = useState<ModelWithBuilds | null>(
        null,
    );
    const [deleteTarget, setDeleteTarget] = useState<ResearchBuild | null>(
        null,
    );
    const [channelTarget, setChannelTarget] = useState<LoggerRow | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);

    const flashMsg = flash?.success
        ? { type: 'success' as const, text: flash.success }
        : flash?.error
          ? { type: 'error' as const, text: flash.error }
          : null;

    const researchLoggers = useMemo(
        () => loggers.filter((l) => l.channel === 'research'),
        [loggers],
    );

    const uploadForm = useForm<{
        device_model_id: number | null;
        version: string;
        notes: string;
        firmware_file: File | null;
    }>({
        device_model_id: null,
        version: '',
        notes: '',
        firmware_file: null,
    });

    const channelForm = useForm<{
        channel: 'production' | 'research';
        research_firmware_id: number | null;
    }>({
        channel: 'production',
        research_firmware_id: null,
    });

    function openUpload(model: ModelWithBuilds) {
        uploadForm.clearErrors();
        uploadForm.setData({
            device_model_id: model.id,
            // Prefix diisi di depan supaya versi yang diketik pasti punya bentuk
            // yang diterima device (firmware memvalidasi prefix model di `ver`).
            version: model.versionPrefix,
            notes: '',
            firmware_file: null,
        });
        if (fileRef.current) fileRef.current.value = '';
        setUploadTarget(model);
    }

    function submitUpload(e: React.FormEvent) {
        e.preventDefault();
        if (!uploadTarget || !uploadForm.data.firmware_file) return;
        uploadForm.post('/production/research-firmware', {
            forceFormData: true,
            onSuccess: () => {
                setUploadTarget(null);
                uploadForm.reset();
                if (fileRef.current) fileRef.current.value = '';
            },
        });
    }

    function activate(build: ResearchBuild) {
        router.post(
            `/production/research-firmware/${build.id}/activate`,
            {},
            {
                preserveScroll: true,
            },
        );
    }

    function confirmDelete() {
        if (!deleteTarget) return;
        router.delete(`/production/research-firmware/${deleteTarget.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeleteTarget(null),
        });
    }

    function openChannel(logger: LoggerRow) {
        channelForm.clearErrors();
        channelForm.setData({
            channel: logger.channel,
            research_firmware_id: logger.pinnedBuildId,
        });
        setChannelTarget(logger);
    }

    function submitChannel(e: React.FormEvent) {
        e.preventDefault();
        if (!channelTarget) return;
        channelForm.post(
            `/production/research-firmware/loggers/${channelTarget.id}/channel`,
            {
                preserveScroll: true,
                onSuccess: () => setChannelTarget(null),
            },
        );
    }

    /** Build riset yang cocok untuk model logger yang sedang diatur. */
    const buildsForChannelTarget = useMemo(() => {
        if (!channelTarget) return [];
        return models.find((m) => m.name === channelTarget.model)?.builds ?? [];
    }, [channelTarget, models]);

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Firmware Riset" />
            <div className="flex flex-col gap-6 p-4 md:p-6">
                {flashMsg && (
                    <div
                        className={`rounded-lg border px-4 py-3 text-sm ${
                            flashMsg.type === 'success'
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700'
                                : 'border-red-500/30 bg-red-500/10 text-red-700'
                        }`}
                    >
                        <span>{flashMsg.text}</span>
                    </div>
                )}

                <div className="flex flex-col gap-1">
                    <h1 className="flex items-center gap-2 text-2xl font-semibold">
                        <FlaskConical className="size-6 text-amber-500" />
                        Firmware Riset
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Build percobaan R&amp;D, terpisah dari rilis production
                        di halaman Models. Hanya superadmin yang bisa membuka
                        halaman ini.
                    </p>
                </div>

                {/* Peringatan yang tidak boleh dilewatkan: file riset menumpang
                    di folder yang sama dengan production karena URL unduhan
                    di-hardcode di firmware device. */}
                <div className="flex gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <div className="space-y-1">
                        <p className="font-medium">
                            Nomor versi riset harus unik terhadap production.
                        </p>
                        <p>
                            Logger menyusun URL unduhannya sendiri ke{' '}
                            <code className="font-mono text-xs">
                                /firmware/models/&#123;file&#125;
                            </code>
                            , jadi file riset tersimpan di folder yang sama
                            dengan rilis production dan nama file wajib sama
                            dengan versi + <code>.bin</code>. Pakai jalur versi
                            yang dipesan untuk riset (mis.{' '}
                            <code className="font-mono text-xs">
                                BL-1100-v9.0.1
                            </code>
                            ) agar tidak menimpa rilis.
                        </p>
                    </div>
                </div>

                {/* ─── Build riset per model ─────────────────────────── */}
                <div className="flex flex-col gap-4">
                    {models.map((model) => (
                        <Card key={model.id}>
                            <CardContent className="flex flex-col gap-4 p-4 md:p-5">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <h2 className="text-lg font-semibold">
                                            {model.name}
                                        </h2>
                                        <p className="text-xs text-muted-foreground">
                                            Production:{' '}
                                            <span className="font-mono">
                                                {model.productionVersion || '—'}
                                            </span>
                                        </p>
                                    </div>
                                    <Button
                                        size="sm"
                                        onClick={() => openUpload(model)}
                                    >
                                        <Plus className="mr-1 size-3.5" />
                                        Build riset
                                    </Button>
                                </div>

                                {model.builds.length === 0 ? (
                                    <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                                        Belum ada build riset untuk model ini.
                                    </p>
                                ) : (
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Versi</TableHead>
                                                <TableHead>Catatan</TableHead>
                                                <TableHead>Ukuran</TableHead>
                                                <TableHead>Diunggah</TableHead>
                                                <TableHead>Dipin</TableHead>
                                                <TableHead className="text-right">
                                                    Aksi
                                                </TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {model.builds.map((build) => (
                                                <TableRow key={build.id}>
                                                    <TableCell>
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-mono text-sm">
                                                                {build.version}
                                                            </span>
                                                            {build.isActive && (
                                                                <Badge className="gap-1">
                                                                    <CheckCircle2 className="size-3" />
                                                                    Aktif
                                                                </Badge>
                                                            )}
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="max-w-xs text-xs text-muted-foreground">
                                                        {build.notes || '—'}
                                                    </TableCell>
                                                    <TableCell className="text-xs">
                                                        {formatBytes(
                                                            build.fileSize,
                                                        )}
                                                    </TableCell>
                                                    <TableCell className="text-xs text-muted-foreground">
                                                        {build.createdAt || '—'}
                                                        {build.uploaderName && (
                                                            <span className="block">
                                                                {
                                                                    build.uploaderName
                                                                }
                                                            </span>
                                                        )}
                                                    </TableCell>
                                                    <TableCell className="text-xs">
                                                        {build.pinnedCount >
                                                        0 ? (
                                                            <span className="inline-flex items-center gap-1">
                                                                <Pin className="size-3" />
                                                                {
                                                                    build.pinnedCount
                                                                }
                                                            </span>
                                                        ) : (
                                                            '—'
                                                        )}
                                                    </TableCell>
                                                    <TableCell>
                                                        <div className="flex items-center justify-end gap-1">
                                                            {!build.isActive && (
                                                                <Button
                                                                    size="sm"
                                                                    variant="outline"
                                                                    onClick={() =>
                                                                        activate(
                                                                            build,
                                                                        )
                                                                    }
                                                                >
                                                                    Jadikan
                                                                    aktif
                                                                </Button>
                                                            )}
                                                            <Button
                                                                size="icon"
                                                                variant="ghost"
                                                                asChild
                                                                aria-label={`Unduh ${build.version}`}
                                                            >
                                                                <a
                                                                    href={
                                                                        build.fileUrl
                                                                    }
                                                                    target="_blank"
                                                                    rel="noreferrer"
                                                                >
                                                                    <Download className="size-4" />
                                                                </a>
                                                            </Button>
                                                            <Button
                                                                size="icon"
                                                                variant="ghost"
                                                                aria-label={`Hapus ${build.version}`}
                                                                onClick={() =>
                                                                    setDeleteTarget(
                                                                        build,
                                                                    )
                                                                }
                                                            >
                                                                <Trash2 className="size-4 text-destructive" />
                                                            </Button>
                                                        </div>
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                )}
                            </CardContent>
                        </Card>
                    ))}
                </div>

                {/* ─── Logger di kanal riset ─────────────────────────── */}
                <Card>
                    <CardContent className="flex flex-col gap-4 p-4 md:p-5">
                        <div>
                            <h2 className="text-lg font-semibold">
                                Logger di kanal riset
                            </h2>
                            <p className="text-sm text-muted-foreground">
                                Unit yang mengambil OTA dari build riset, bukan
                                dari rilis production.
                            </p>
                        </div>

                        {researchLoggers.length === 0 ? (
                            <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                                Belum ada logger di kanal riset.
                            </p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Logger</TableHead>
                                        <TableHead>Model</TableHead>
                                        <TableHead>Firmware jalan</TableHead>
                                        <TableHead>Target riset</TableHead>
                                        <TableHead className="text-right">
                                            Aksi
                                        </TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {researchLoggers.map((logger) => (
                                        <TableRow key={logger.id}>
                                            <TableCell>
                                                <span className="text-sm font-medium">
                                                    {logger.name}
                                                </span>
                                                <span className="block font-mono text-xs text-muted-foreground">
                                                    {logger.deviceIdentifier ||
                                                        '—'}
                                                </span>
                                            </TableCell>
                                            <TableCell className="text-xs">
                                                {logger.model || '—'}
                                            </TableCell>
                                            <TableCell className="font-mono text-xs">
                                                {logger.firmwareVersion || '—'}
                                            </TableCell>
                                            <TableCell className="text-xs">
                                                {logger.pinnedVersion ? (
                                                    <span className="inline-flex items-center gap-1 font-mono">
                                                        <Pin className="size-3" />
                                                        {logger.pinnedVersion}
                                                    </span>
                                                ) : (
                                                    <span className="text-muted-foreground">
                                                        build aktif
                                                    </span>
                                                )}
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    onClick={() =>
                                                        openChannel(logger)
                                                    }
                                                >
                                                    Atur kanal
                                                </Button>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}

                        <div className="border-t pt-4">
                            <Label className="text-xs text-muted-foreground">
                                Pindahkan logger ke kanal riset
                            </Label>
                            <div className="mt-2 max-w-md">
                                <Select
                                    value=""
                                    onValueChange={(value) => {
                                        const logger = loggers.find(
                                            (l) => String(l.id) === value,
                                        );
                                        if (logger) openChannel(logger);
                                    }}
                                >
                                    <SelectTrigger>
                                        <SelectValue placeholder="Pilih logger…" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {loggers
                                            .filter(
                                                (l) => l.channel !== 'research',
                                            )
                                            .map((logger) => (
                                                <SelectItem
                                                    key={logger.id}
                                                    value={String(logger.id)}
                                                >
                                                    {logger.name} ·{' '}
                                                    {logger.model || '—'}
                                                </SelectItem>
                                            ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* ─── Dialog unggah build riset ─────────────────────────── */}
            <Dialog
                open={!!uploadTarget}
                onOpenChange={(open) => !open && setUploadTarget(null)}
            >
                <DialogContent>
                    <form onSubmit={submitUpload}>
                        <DialogHeader>
                            <DialogTitle>
                                Build riset {uploadTarget?.name}
                            </DialogTitle>
                            <DialogDescription>
                                File disimpan sebagai{' '}
                                <span className="font-mono">versi.bin</span> di
                                folder firmware yang sama dengan production.
                            </DialogDescription>
                        </DialogHeader>

                        <div className="flex flex-col gap-4 py-4">
                            <div className="grid gap-2">
                                <Label htmlFor="version">Versi OTA</Label>
                                <Input
                                    id="version"
                                    value={uploadForm.data.version}
                                    onChange={(e) =>
                                        uploadForm.setData(
                                            'version',
                                            e.target.value,
                                        )
                                    }
                                    placeholder={`${uploadTarget?.versionPrefix ?? ''}9.0.1`}
                                    className="font-mono"
                                />
                                <p className="text-xs text-muted-foreground">
                                    Harus diawali{' '}
                                    <span className="font-mono">
                                        {uploadTarget?.versionPrefix}
                                    </span>{' '}
                                    — device menolak versi yang prefix modelnya
                                    tidak cocok.
                                </p>
                                {uploadForm.errors.version && (
                                    <p className="text-xs text-destructive">
                                        {uploadForm.errors.version}
                                    </p>
                                )}
                            </div>

                            <div className="grid gap-2">
                                <Label htmlFor="firmware_file">File .bin</Label>
                                <Input
                                    id="firmware_file"
                                    type="file"
                                    accept=".bin"
                                    ref={fileRef}
                                    onChange={(e) =>
                                        uploadForm.setData(
                                            'firmware_file',
                                            e.target.files?.[0] ?? null,
                                        )
                                    }
                                />
                                {uploadForm.errors.firmware_file && (
                                    <p className="text-xs text-destructive">
                                        {uploadForm.errors.firmware_file}
                                    </p>
                                )}
                            </div>

                            <div className="grid gap-2">
                                <Label htmlFor="notes">Catatan</Label>
                                <Textarea
                                    id="notes"
                                    value={uploadForm.data.notes}
                                    onChange={(e) =>
                                        uploadForm.setData(
                                            'notes',
                                            e.target.value,
                                        )
                                    }
                                    placeholder="Apa yang diuji di build ini…"
                                    rows={3}
                                />
                            </div>
                        </div>

                        <DialogFooter>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setUploadTarget(null)}
                            >
                                Batal
                            </Button>
                            <Button
                                type="submit"
                                disabled={
                                    uploadForm.processing ||
                                    !uploadForm.data.firmware_file
                                }
                            >
                                <UploadCloud className="mr-1 size-3.5" />
                                Unggah
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* ─── Dialog atur kanal logger ──────────────────────────── */}
            <Dialog
                open={!!channelTarget}
                onOpenChange={(open) => !open && setChannelTarget(null)}
            >
                <DialogContent>
                    <form onSubmit={submitChannel}>
                        <DialogHeader>
                            <DialogTitle>
                                Kanal firmware {channelTarget?.name}
                            </DialogTitle>
                            <DialogDescription>
                                Menentukan firmware mana yang ditawarkan ke unit
                                ini saat update OTA.
                            </DialogDescription>
                        </DialogHeader>

                        <div className="flex flex-col gap-4 py-4">
                            <div className="grid gap-2">
                                <Label>Kanal</Label>
                                <Select
                                    value={channelForm.data.channel}
                                    onValueChange={(value) =>
                                        channelForm.setData({
                                            channel: value as
                                                | 'production'
                                                | 'research',
                                            research_firmware_id:
                                                value === 'research'
                                                    ? channelForm.data
                                                          .research_firmware_id
                                                    : null,
                                        })
                                    }
                                >
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="production">
                                            Production
                                        </SelectItem>
                                        <SelectItem value="research">
                                            Riset
                                        </SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>

                            {channelForm.data.channel === 'research' && (
                                <div className="grid gap-2">
                                    <Label>Build</Label>
                                    <Select
                                        value={
                                            channelForm.data
                                                .research_firmware_id
                                                ? String(
                                                      channelForm.data
                                                          .research_firmware_id,
                                                  )
                                                : 'active'
                                        }
                                        onValueChange={(value) =>
                                            channelForm.setData(
                                                'research_firmware_id',
                                                value === 'active'
                                                    ? null
                                                    : Number(value),
                                            )
                                        }
                                    >
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="active">
                                                Ikut build riset aktif
                                            </SelectItem>
                                            {buildsForChannelTarget.map(
                                                (build) => (
                                                    <SelectItem
                                                        key={build.id}
                                                        value={String(build.id)}
                                                    >
                                                        {build.version}
                                                        {build.isActive
                                                            ? ' (aktif)'
                                                            : ''}
                                                    </SelectItem>
                                                ),
                                            )}
                                        </SelectContent>
                                    </Select>
                                    {buildsForChannelTarget.length === 0 && (
                                        <p className="text-xs text-amber-600">
                                            Belum ada build riset untuk model{' '}
                                            {channelTarget?.model || '—'}. Unit
                                            ini tidak akan mendapat tawaran
                                            update sampai ada build.
                                        </p>
                                    )}
                                    {channelForm.errors
                                        .research_firmware_id && (
                                        <p className="text-xs text-destructive">
                                            {
                                                channelForm.errors
                                                    .research_firmware_id
                                            }
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>

                        <DialogFooter>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setChannelTarget(null)}
                            >
                                Batal
                            </Button>
                            <Button
                                type="submit"
                                disabled={channelForm.processing}
                            >
                                Simpan
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* ─── Konfirmasi hapus build ────────────────────────────── */}
            <AlertDialog
                open={!!deleteTarget}
                onOpenChange={(open) => !open && setDeleteTarget(null)}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            Hapus build {deleteTarget?.version}?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            File .bin ikut dihapus dari server. Logger yang
                            dipin ke build ini akan kembali mengikuti build
                            riset yang aktif.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Batal</AlertDialogCancel>
                        <AlertDialogAction onClick={confirmDelete}>
                            Hapus
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </AppLayout>
    );
}
