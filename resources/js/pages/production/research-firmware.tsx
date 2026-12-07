import { Head, router, useForm, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    Check,
    CheckCircle2,
    Copy,
    Download,
    FlaskConical,
    Plus,
    Trash2,
    UploadCloud,
} from 'lucide-react';
import { useRef, useState } from 'react';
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
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useClipboard } from '@/hooks/use-clipboard';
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

interface PageProps {
    models: ModelWithBuilds[];
}

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Dashboard', href: '/dashboard' },
    { title: 'Production', href: '/production' },
    { title: 'Firmware Riset', href: '/production/research-firmware' },
];

/**
 * Perintah OTA GET yang tim R&D publish ke unit uji — persis bentuk yang
 * diharapkan firmware (protokol §3.26): `file` wajib `ver + ".bin"`, dan device
 * menyusun sendiri URL-nya dari `/firmware/models/{file}`.
 */
function otaGetCommand(build: ResearchBuild) {
    return JSON.stringify({
        OTA: { cmd: 'GET', ver: build.version, file: build.fileName },
    });
}

function formatBytes(bytes: number | null) {
    if (!bytes) return '—';
    if (bytes < 1024) return `${bytes} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${kb.toFixed(1)} KB`;
    return `${(kb / 1024).toFixed(1)} MB`;
}

export default function ResearchFirmwareIndex({ models }: PageProps) {
    const { flash } = usePage<{
        flash: { success?: string; error?: string };
    }>().props;
    const [uploadTarget, setUploadTarget] = useState<ModelWithBuilds | null>(
        null,
    );
    const [deleteTarget, setDeleteTarget] = useState<ResearchBuild | null>(
        null,
    );
    const fileRef = useRef<HTMLInputElement>(null);
    const [copiedText, copy] = useClipboard();

    /** Build riset yang sedang aktif untuk model yang dialognya sedang dibuka. */
    const activeBuild = uploadTarget?.builds.find((b) => b.isActive) ?? null;

    const flashMsg = flash?.success
        ? { type: 'success' as const, text: flash.success }
        : flash?.error
          ? { type: 'error' as const, text: flash.error }
          : null;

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
                                                <TableHead>File</TableHead>
                                                <TableHead>Catatan</TableHead>
                                                <TableHead>Ukuran</TableHead>
                                                <TableHead>Diunggah</TableHead>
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
                                                    <TableCell>
                                                        <span className="font-mono text-xs select-all">
                                                            {build.fileName}
                                                        </span>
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
                                                                aria-label={`Salin perintah OTA ${build.version}`}
                                                                title={otaGetCommand(
                                                                    build,
                                                                )}
                                                                onClick={() =>
                                                                    copy(
                                                                        otaGetCommand(
                                                                            build,
                                                                        ),
                                                                    )
                                                                }
                                                            >
                                                                {copiedText ===
                                                                otaGetCommand(
                                                                    build,
                                                                ) ? (
                                                                    <Check className="size-4 text-emerald-600" />
                                                                ) : (
                                                                    <Copy className="size-4" />
                                                                )}
                                                            </Button>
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
            </div>

            {/* ─── Dialog unggah build riset ─────────────────────────── */}
            <Dialog
                open={!!uploadTarget}
                onOpenChange={(open) => !open && setUploadTarget(null)}
            >
                <DialogContent className="sm:max-w-md">
                    <form onSubmit={submitUpload} className="grid gap-4 py-2">
                        <DialogHeader>
                            <DialogTitle>Upload Firmware Riset</DialogTitle>
                            <DialogDescription>
                                {uploadTarget?.name} · aktif{' '}
                                {activeBuild?.version || '—'}
                            </DialogDescription>
                        </DialogHeader>

                        {/* Ringkasan build riset yang sedang aktif, sejajar
                            dengan kotak "Current file" di dialog Models. */}
                        <div className="rounded-lg border p-3 text-sm">
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-muted-foreground">
                                    File aktif
                                </span>
                                <span className="max-w-[220px] truncate font-mono text-xs">
                                    {activeBuild?.fileName || '—'}
                                </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-3">
                                <span className="text-muted-foreground">
                                    Ukuran
                                </span>
                                <span className="font-mono text-xs">
                                    {formatBytes(activeBuild?.fileSize ?? null)}
                                </span>
                            </div>
                        </div>

                        <div className="flex flex-col gap-4">
                            <div className="grid gap-2">
                                <Label htmlFor="version">Versi OTA *</Label>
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
                                <Label htmlFor="firmware_file">
                                    Firmware File (.bin) *
                                </Label>
                                <Input
                                    id="firmware_file"
                                    type="file"
                                    accept=".bin,application/octet-stream"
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
                                    !uploadForm.data.version ||
                                    !uploadForm.data.firmware_file
                                }
                            >
                                <UploadCloud className="mr-1 size-3.5" />
                                {uploadForm.processing
                                    ? 'Mengunggah…'
                                    : 'Upload Firmware'}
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
