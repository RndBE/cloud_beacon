import { Head, router, useForm, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    Check,
    CheckCircle2,
    Copy,
    Download,
    FlaskConical,
    LifeBuoy,
    ShieldCheck,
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
    kind: 'riset' | 'rescue';
    sha256: string | null;
    knownGood: boolean;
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
    /** Prefix versi riset, mis. "BL1100r-v". */
    versionPrefix: string;
    /** Nama build rescue, mis. "rescue_BL1100". */
    rescuePrefix: string;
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

interface BuildSectionProps {
    builds: ResearchBuild[];
    rescue: boolean;
    emptyText: string;
    onActivate: (b: ResearchBuild) => void;
    onDelete: (b: ResearchBuild) => void;
    onKnownGood: (b: ResearchBuild) => void;
    copy: (text: string) => void;
    copiedText: string | null;
}

/** Tabel build; dipakai dua kali: build riset dan ruang rescue. */
function BuildSection({
    builds,
    rescue,
    emptyText,
    onActivate,
    onDelete,
    onKnownGood,
    copy,
    copiedText,
}: BuildSectionProps) {
    if (builds.length === 0) {
        return (
            <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                {emptyText}
            </p>
        );
    }
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>Versi</TableHead>
                    <TableHead>File</TableHead>
                    <TableHead>SHA-256</TableHead>
                    <TableHead>Catatan</TableHead>
                    <TableHead>Ukuran</TableHead>
                    <TableHead>Diunggah</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {builds.map((build) => (
                    <TableRow key={build.id}>
                        <TableCell>
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-sm">
                                    {build.version}
                                </span>
                                {build.isActive && (
                                    <Badge className="gap-1">
                                        <CheckCircle2 className="size-3" />
                                        Aktif
                                    </Badge>
                                )}
                                {build.knownGood ? (
                                    <Badge
                                        variant="outline"
                                        className="gap-1 border-emerald-500/40 text-emerald-700"
                                    >
                                        <ShieldCheck className="size-3" />
                                        Known-good
                                    </Badge>
                                ) : (
                                    rescue && (
                                        <Badge
                                            variant="outline"
                                            className="gap-1 border-red-500/40 text-red-700"
                                        >
                                            <AlertTriangle className="size-3" />
                                            Belum diuji
                                        </Badge>
                                    )
                                )}
                            </div>
                        </TableCell>
                        <TableCell>
                            <span className="font-mono text-xs select-all">
                                {build.fileName}
                            </span>
                        </TableCell>
                        <TableCell>
                            {build.sha256 ? (
                                <button
                                    type="button"
                                    className="font-mono text-xs text-muted-foreground hover:text-foreground"
                                    title={`${build.sha256} (klik untuk salin)`}
                                    onClick={() => copy(build.sha256 as string)}
                                >
                                    {copiedText === build.sha256
                                        ? 'tersalin'
                                        : `${build.sha256.slice(0, 12)}…`}
                                </button>
                            ) : (
                                '—'
                            )}
                        </TableCell>
                        <TableCell className="max-w-xs text-xs text-muted-foreground">
                            {build.notes || '—'}
                        </TableCell>
                        <TableCell className="text-xs">
                            {formatBytes(build.fileSize)}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                            {build.createdAt || '—'}
                            {build.uploaderName && (
                                <span className="block">
                                    {build.uploaderName}
                                </span>
                            )}
                        </TableCell>
                        <TableCell>
                            <div className="flex items-center justify-end gap-1">
                                {!rescue && !build.isActive && (
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => onActivate(build)}
                                    >
                                        Jadikan aktif
                                    </Button>
                                )}
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => onKnownGood(build)}
                                >
                                    {build.knownGood
                                        ? 'Lepas known-good'
                                        : 'Tandai known-good'}
                                </Button>
                                <Button
                                    size="icon"
                                    variant="ghost"
                                    aria-label={`Salin perintah OTA ${build.version}`}
                                    title={otaGetCommand(build)}
                                    onClick={() => copy(otaGetCommand(build))}
                                >
                                    {copiedText === otaGetCommand(build) ? (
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
                                        href={build.fileUrl}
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
                                    onClick={() => onDelete(build)}
                                >
                                    <Trash2 className="size-4 text-destructive" />
                                </Button>
                            </div>
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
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
    const [uploadKind, setUploadKind] = useState<'riset' | 'rescue'>('riset');
    const [deleteConfirm, setDeleteConfirm] = useState('');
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
        kind: 'riset' | 'rescue';
        notes: string;
        firmware_file: File | null;
    }>({
        device_model_id: null,
        version: '',
        kind: 'riset',
        notes: '',
        firmware_file: null,
    });

    function openUpload(
        model: ModelWithBuilds,
        kind: 'riset' | 'rescue' = 'riset',
    ) {
        setUploadKind(kind);
        uploadForm.clearErrors();
        uploadForm.setData({
            device_model_id: model.id,
            // Prefix diisi di depan supaya versi yang diketik pasti punya bentuk
            // yang diterima device (firmware memvalidasi prefix model di `ver`).
            version:
                kind === 'rescue' ? model.rescuePrefix : model.versionPrefix,
            kind,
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

    function toggleKnownGood(build: ResearchBuild) {
        router.post(
            `/production/research-firmware/${build.id}/known-good`,
            {},
            { preserveScroll: true },
        );
    }

    function confirmDelete() {
        if (!deleteTarget) return;
        router.delete(`/production/research-firmware/${deleteTarget.id}`, {
            data: { confirm: deleteConfirm },
            preserveScroll: true,
            onSuccess: () => {
                setDeleteTarget(null);
                setDeleteConfirm('');
            },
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
                            Penamaan: riset memakai <code>BL1100r-v2.2.3</code>,
                            rescue memakai <code>rescue_BL1100</code>.
                        </p>
                        <p>
                            Logger menyusun URL unduhannya sendiri ke{' '}
                            <code className="font-mono text-xs">
                                /firmware/models/&#123;file&#125;
                            </code>
                            , jadi file riset tersimpan di folder yang sama
                            dengan rilis production dan nama file wajib sama
                            dengan versi + <code>.bin</code>. Awalan{' '}
                            <code>r-v</code> membedakan riset dari production (
                            <code>BL-1100-v</code>), jadi file riset tidak bisa
                            menimpa rilis.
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

                                <BuildSection
                                    builds={model.builds.filter(
                                        (b) => b.kind !== 'rescue',
                                    )}
                                    rescue={false}
                                    emptyText="Belum ada build riset untuk model ini."
                                    onActivate={activate}
                                    onDelete={setDeleteTarget}
                                    onKnownGood={toggleKnownGood}
                                    copy={copy}
                                    copiedText={copiedText}
                                />

                                {/* Ruang rescue: image jaring pengaman. Tidak
                                    pernah aktif, hanya dipasang sengaja. */}
                                <div className="flex flex-col gap-3 rounded-lg border border-red-500/30 bg-red-500/5 p-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            <LifeBuoy className="size-4 text-red-600" />
                                            <h3 className="text-sm font-semibold">
                                                Ruang rescue
                                            </h3>
                                        </div>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() =>
                                                openUpload(model, 'rescue')
                                            }
                                        >
                                            <Plus className="mr-1 size-3.5" />
                                            Build rescue
                                        </Button>
                                    </div>
                                    <BuildSection
                                        builds={model.builds.filter(
                                            (b) => b.kind === 'rescue',
                                        )}
                                        rescue
                                        emptyText="Belum ada build rescue untuk model ini."
                                        onActivate={activate}
                                        onDelete={setDeleteTarget}
                                        onKnownGood={toggleKnownGood}
                                        copy={copy}
                                        copiedText={copiedText}
                                    />
                                </div>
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
                            <DialogTitle>
                                {uploadKind === 'rescue'
                                    ? 'Upload Firmware Rescue'
                                    : 'Upload Firmware Riset'}
                            </DialogTitle>
                            <DialogDescription>
                                {uploadTarget?.name}
                                {uploadKind === 'riset' &&
                                    ` · aktif ${activeBuild?.version || '—'}`}
                            </DialogDescription>
                        </DialogHeader>

                        {/* Ringkasan build riset yang sedang aktif, sejajar
                            dengan kotak "Current file" di dialog Models. */}
                        {uploadKind === 'rescue' && (
                            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-800 dark:text-red-200">
                                Build rescue adalah jaring pengaman. Uji dulu di
                                unit meja, lalu tandai known-good. Versi yang
                                sudah ada tidak bisa ditimpa.
                            </div>
                        )}
                        <div
                            className={`rounded-lg border p-3 text-sm ${uploadKind === 'rescue' ? 'hidden' : ''}`}
                        >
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
                                    placeholder={
                                        uploadKind === 'rescue'
                                            ? (uploadTarget?.rescuePrefix ?? '')
                                            : `${uploadTarget?.versionPrefix ?? ''}2.2.3`
                                    }
                                    className="font-mono"
                                />
                                <p className="text-xs text-muted-foreground">
                                    Harus diawali{' '}
                                    <span className="font-mono">
                                        {uploadKind === 'rescue'
                                            ? uploadTarget?.rescuePrefix
                                            : uploadTarget?.versionPrefix}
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
                onOpenChange={(open) => {
                    if (!open) {
                        setDeleteTarget(null);
                        setDeleteConfirm('');
                    }
                }}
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
                        {deleteTarget?.kind === 'rescue' && (
                            <div className="grid gap-2 pt-2">
                                <Label htmlFor="delete-confirm">
                                    Ini build rescue. Ketik{' '}
                                    <span className="font-mono">
                                        {deleteTarget.version}
                                    </span>{' '}
                                    untuk menghapus.
                                </Label>
                                <Input
                                    id="delete-confirm"
                                    value={deleteConfirm}
                                    onChange={(e) =>
                                        setDeleteConfirm(e.target.value)
                                    }
                                    className="font-mono"
                                />
                            </div>
                        )}
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Batal</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={confirmDelete}
                            disabled={
                                deleteTarget?.kind === 'rescue' &&
                                deleteConfirm.trim() !== deleteTarget.version
                            }
                        >
                            Hapus
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </AppLayout>
    );
}
