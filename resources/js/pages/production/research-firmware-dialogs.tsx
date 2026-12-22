import { router, useForm } from '@inertiajs/react';
import {
    AlertTriangle,
    Check,
    CheckCircle2,
    Copy,
    Download,
    ShieldCheck,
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

/**
 * Firmware Riset dan Firmware Rescue — dikelola dari kartu tiap model di
 * halaman Models, dan hanya tampil untuk superadmin (data `research` dikirim
 * server hanya kepada pengguna dengan permission `production.firmware-research`,
 * yang tidak dimiliki role mana pun).
 *
 * Bedanya dengan "Firmware Rilis": rilis adalah SATU slot per model yang dipakai
 * semua unit lapangan. Riset boleh banyak build sekaligus (satu ditandai aktif);
 * rescue adalah image jaring pengaman yang tidak pernah aktif dan hanya dipasang
 * dengan sengaja lewat perintah OTA.
 */

export type ResearchKind = 'riset' | 'rescue';

export interface ResearchBuild {
    id: number;
    version: string;
    kind: ResearchKind;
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

export interface ModelResearch {
    /** Prefix versi riset, mis. "BL1100r-v". */
    /** False for a model with no Firmware Rescue (e.g. BL-1). */
    supportsRescue: boolean;
    versionPrefix: string;
    /** Nama build rescue, mis. "rescue_BL1100". */
    rescuePrefix: string;
    builds: ResearchBuild[];
}

/** Model yang sudah pasti membawa data riset (pengguna berhak). */
export interface ResearchModel {
    id: number;
    name: string;
    research: ModelResearch;
}

export interface ResearchTarget {
    modelId: number;
    kind: ResearchKind;
}

export const KIND_LABEL: Record<ResearchKind, string> = {
    riset: 'Firmware Riset',
    rescue: 'Firmware Rescue',
};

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

interface BuildTableProps {
    builds: ResearchBuild[];
    rescue: boolean;
    emptyText: string;
    onActivate: (b: ResearchBuild) => void;
    onDelete: (b: ResearchBuild) => void;
    onKnownGood: (b: ResearchBuild) => void;
    copy: (text: string) => void;
    copiedText: string | null;
}

function BuildTable({
    builds,
    rescue,
    emptyText,
    onActivate,
    onDelete,
    onKnownGood,
    copy,
    copiedText,
}: BuildTableProps) {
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
                        <TableCell className="max-w-xs text-xs whitespace-normal text-muted-foreground">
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

// ─── Dialog unggah ────────────────────────────────────────

function ResearchUploadDialog({
    model,
    kind,
    onClose,
}: {
    model: ResearchModel;
    kind: ResearchKind;
    onClose: () => void;
}) {
    const fileRef = useRef<HTMLInputElement>(null);
    const prefix =
        kind === 'rescue'
            ? model.research.rescuePrefix
            : model.research.versionPrefix;
    const activeBuild =
        model.research.builds.find((b) => b.kind === 'riset' && b.isActive) ??
        null;

    // Prefix diisi di depan supaya versi yang diketik pasti punya bentuk yang
    // diterima device (firmware memvalidasi prefix model di `ver`).
    const form = useForm<{
        device_model_id: number;
        version: string;
        kind: ResearchKind;
        notes: string;
        firmware_file: File | null;
    }>({
        device_model_id: model.id,
        version: prefix,
        kind,
        notes: '',
        firmware_file: null,
    });

    function submit(e: React.FormEvent) {
        e.preventDefault();
        if (!form.data.firmware_file) return;
        form.post('/production/research-firmware', {
            forceFormData: true,
            onSuccess: onClose,
        });
    }

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-md">
                <form onSubmit={submit} className="grid gap-4 pt-2">
                    <DialogHeader>
                        <DialogTitle>Upload {KIND_LABEL[kind]}</DialogTitle>
                        <DialogDescription>
                            {model.name}
                            {kind === 'riset' &&
                                ` · aktif ${activeBuild?.version || '—'}`}
                        </DialogDescription>
                    </DialogHeader>

                    {kind === 'rescue' ? (
                        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-800 dark:text-red-200">
                            Firmware rescue adalah jaring pengaman. Uji dulu di
                            unit meja, lalu tandai known-good. Versi yang sudah
                            ada tidak bisa ditimpa.
                        </div>
                    ) : (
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
                    )}

                    <div className="flex flex-col gap-4">
                        <div className="grid gap-2">
                            <Label htmlFor="research_version">
                                Versi OTA *
                            </Label>
                            <Input
                                id="research_version"
                                value={form.data.version}
                                onChange={(e) =>
                                    form.setData('version', e.target.value)
                                }
                                placeholder={
                                    kind === 'rescue'
                                        ? prefix
                                        : `${prefix}2.2.3`
                                }
                                className="font-mono"
                            />
                            <p className="text-xs text-muted-foreground">
                                Harus diawali{' '}
                                <span className="font-mono">{prefix}</span> —
                                device menolak versi yang prefix modelnya tidak
                                cocok. File tersimpan di folder yang sama dengan
                                rilis, tapi awalannya berbeda sehingga tidak
                                bisa menimpa rilis.
                            </p>
                            {form.errors.version && (
                                <p className="text-xs text-destructive">
                                    {form.errors.version}
                                </p>
                            )}
                        </div>

                        <div className="grid gap-2">
                            <Label htmlFor="research_file">
                                Firmware File (.bin) *
                            </Label>
                            <Input
                                id="research_file"
                                type="file"
                                accept=".bin,application/octet-stream"
                                ref={fileRef}
                                onChange={(e) =>
                                    form.setData(
                                        'firmware_file',
                                        e.target.files?.[0] ?? null,
                                    )
                                }
                            />
                            {form.errors.firmware_file && (
                                <p className="text-xs text-destructive">
                                    {form.errors.firmware_file}
                                </p>
                            )}
                        </div>

                        <div className="grid gap-2">
                            <Label htmlFor="research_notes">Catatan</Label>
                            <Textarea
                                id="research_notes"
                                value={form.data.notes}
                                onChange={(e) =>
                                    form.setData('notes', e.target.value)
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
                            onClick={onClose}
                        >
                            Batal
                        </Button>
                        <Button
                            type="submit"
                            disabled={
                                form.processing ||
                                !form.data.version ||
                                !form.data.firmware_file
                            }
                        >
                            <UploadCloud className="mr-1 size-3.5" />
                            {form.processing
                                ? 'Mengunggah…'
                                : 'Upload Firmware'}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

// ─── Dialog daftar build ──────────────────────────────────

function ResearchListDialog({
    model,
    kind,
    onClose,
    onUpload,
}: {
    model: ResearchModel;
    kind: ResearchKind;
    onClose: () => void;
    onUpload: () => void;
}) {
    const [copiedText, copy] = useClipboard();
    const [deleteTarget, setDeleteTarget] = useState<ResearchBuild | null>(
        null,
    );
    const [deleteConfirm, setDeleteConfirm] = useState('');

    const rescue = kind === 'rescue';
    const builds = model.research.builds.filter((b) => b.kind === kind);
    const activeBuild = builds.find((b) => b.isActive) ?? null;

    function activate(build: ResearchBuild) {
        router.post(
            `/production/research-firmware/${build.id}/activate`,
            {},
            { preserveScroll: true },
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
        <>
            <Dialog open onOpenChange={(open) => !open && onClose()}>
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
                    <DialogHeader>
                        <DialogTitle>{KIND_LABEL[kind]}</DialogTitle>
                        <DialogDescription>
                            {model.name}
                            {!rescue &&
                                ` · aktif ${activeBuild?.version || '—'}`}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="flex justify-end">
                        <Button size="sm" onClick={onUpload}>
                            <UploadCloud className="mr-1 size-3.5" />
                            Upload {KIND_LABEL[kind]}
                        </Button>
                    </div>

                    <BuildTable
                        builds={builds}
                        rescue={rescue}
                        emptyText={`Belum ada ${KIND_LABEL[kind].toLowerCase()} untuk model ini.`}
                        onActivate={activate}
                        onDelete={setDeleteTarget}
                        onKnownGood={toggleKnownGood}
                        copy={copy}
                        copiedText={copiedText}
                    />
                </DialogContent>
            </Dialog>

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
                            Hapus {deleteTarget?.version}?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            File .bin ikut dihapus dari server. Logger yang
                            dipin ke build ini akan kembali mengikuti build
                            riset yang aktif.
                        </AlertDialogDescription>
                        {deleteTarget?.kind === 'rescue' && (
                            <div className="grid gap-2 pt-2">
                                <Label htmlFor="research-delete-confirm">
                                    Ini firmware rescue. Ketik{' '}
                                    <span className="font-mono">
                                        {deleteTarget.version}
                                    </span>{' '}
                                    untuk menghapus.
                                </Label>
                                <Input
                                    id="research-delete-confirm"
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
        </>
    );
}

// ─── Titik masuk untuk halaman Models ─────────────────────

interface ResearchFirmwareDialogsProps {
    models: ResearchModel[];
    uploadTarget: ResearchTarget | null;
    listTarget: ResearchTarget | null;
    onUploadTargetChange: (target: ResearchTarget | null) => void;
    onListTargetChange: (target: ResearchTarget | null) => void;
}

export function ResearchFirmwareDialogs({
    models,
    uploadTarget,
    listTarget,
    onUploadTargetChange,
    onListTargetChange,
}: ResearchFirmwareDialogsProps) {
    // Model dicari ulang dari props di tiap render supaya daftar build ikut
    // segar setelah unggah/hapus (Inertia mengirim ulang halaman Models).
    const uploadModel = uploadTarget
        ? models.find((m) => m.id === uploadTarget.modelId)
        : undefined;
    const listModel = listTarget
        ? models.find((m) => m.id === listTarget.modelId)
        : undefined;

    return (
        <>
            {listTarget && listModel && (
                <ResearchListDialog
                    model={listModel}
                    kind={listTarget.kind}
                    onClose={() => onListTargetChange(null)}
                    onUpload={() => onUploadTargetChange(listTarget)}
                />
            )}
            {uploadTarget && uploadModel && (
                <ResearchUploadDialog
                    key={`${uploadTarget.modelId}-${uploadTarget.kind}`}
                    model={uploadModel}
                    kind={uploadTarget.kind}
                    onClose={() => onUploadTargetChange(null)}
                />
            )}
        </>
    );
}
