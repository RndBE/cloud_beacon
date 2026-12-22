import { useForm } from '@inertiajs/react';
import { Boxes, Download, Edit2, ImagePlus, UploadCloud } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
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
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { ModuleFirmware } from './production-modules';

/** Name / description / photo saved for a module card; null fields use the defaults below. */
export interface ModuleProfile {
    name: string | null;
    description: string | null;
    image: string | null;
}

// The modules that take firmware from the website; EWS has none. One card per module; a module
// can be several boards, each with its own firmware row (ModuleFirmware::MODELS): the Security
// System is a main board and a camera.
const MODULES: {
    key: string;
    name: string;
    description: string;
    boards: { model: string; label: string }[];
}[] = [
    {
        key: 'security-system',
        name: 'Security System',
        description:
            'Modul keamanan: papan utama (ESP32-S3) dan kamera (ESP32-CAM).',
        boards: [
            { model: 'Security System', label: 'Utama' },
            { model: 'Security System Kamera', label: 'Kamera' },
        ],
    },
    {
        key: 'gcm',
        name: 'Gate Control Motor',
        description: 'Pengendali motor pintu air (GCM).',
        boards: [{ model: 'GCM', label: 'GCM' }],
    },
];

const BOARD_LABEL: Record<string, string> = Object.fromEntries(
    MODULES.flatMap((m) =>
        m.boards.map((b) => [
            b.model,
            m.boards.length > 1 ? `${m.name} · ${b.label}` : m.name,
        ]),
    ),
);

interface DownloadFile {
    label: string;
    url: string;
}

/**
 * Download button next to "Firmware Rilis". Always shown, so it is clear where the file will
 * appear: disabled until a firmware is uploaded, a direct link for one file, and a menu when
 * the module has several (OTA and USB per board).
 */
function ModuleDownload({
    name,
    files,
}: {
    name: string;
    files: DownloadFile[];
}) {
    const label = `Download firmware ${name}`;

    if (files.length === 0) {
        return (
            <Button
                variant="outline"
                size="icon-sm"
                disabled
                aria-label={label}
                title="Belum ada firmware"
            >
                <Download className="size-3.5" />
            </Button>
        );
    }
    if (files.length === 1) {
        return (
            <Button variant="outline" size="icon-sm" asChild>
                <a
                    href={files[0].url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={label}
                    title={label}
                >
                    <Download className="size-3.5" />
                </a>
            </Button>
        );
    }
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label={label}
                    title={label}
                >
                    <Download className="size-3.5" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                {files.map((file) => (
                    <DropdownMenuItem key={file.url} asChild>
                        <a href={file.url} target="_blank" rel="noreferrer">
                            {file.label}
                        </a>
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function formatBytes(bytes: number | null): string {
    if (!bytes) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Module models on the Models page, with the same OTA box and "Upload OTA" as a
 * logger model card. The module rows on the Production page download from here.
 */
export function ModuleModelsSection({
    firmwares,
    profiles = {},
}: {
    firmwares: Record<string, ModuleFirmware>;
    profiles?: Record<string, ModuleProfile>;
}) {
    // Card being edited (name / description / photo) and its form.
    const [editKey, setEditKey] = useState<string | null>(null);
    const [preview, setPreview] = useState<string | null>(null);
    const imageInput = useRef<HTMLInputElement>(null);
    const profileForm = useForm<{
        key: string;
        name: string;
        description: string;
        image: File | null;
    }>({ key: '', name: '', description: '', image: null });

    function openEdit(key: string, name: string, description: string) {
        const profile = profiles[key];
        profileForm.clearErrors();
        profileForm.setData({
            key,
            name,
            description,
            image: null,
        });
        setPreview(profile?.image ?? null);
        if (imageInput.current) imageInput.current.value = '';
        setEditKey(key);
    }

    function pickImage(file: File | null) {
        profileForm.setData('image', file);
        if (file) setPreview(URL.createObjectURL(file));
    }

    function submitProfile(e: FormEvent) {
        e.preventDefault();
        profileForm.post('/production/module-profile', {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => setEditKey(null),
        });
    }

    const [target, setTarget] = useState<string | null>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const form = useForm<{
        model: string;
        firmware_version: string;
        firmware_file: File | null;
        factory_file: File | null;
    }>({
        model: '',
        firmware_version: '',
        firmware_file: null,
        factory_file: null,
    });
    const factoryInput = useRef<HTMLInputElement>(null);

    function open(model: string) {
        form.clearErrors();
        // Same as the logger dialog: the version starts at the current one, ready to edit.
        form.setData({
            model,
            firmware_version: firmwares[model]?.version || '',
            firmware_file: null,
            factory_file: null,
        });
        if (fileInput.current) fileInput.current.value = '';
        if (factoryInput.current) factoryInput.current.value = '';
        setTarget(model);
    }

    function submit(e: FormEvent) {
        e.preventDefault();
        form.post('/production/module-firmware', {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => {
                if (fileInput.current) fileInput.current.value = '';
                if (factoryInput.current) factoryInput.current.value = '';
                setTarget(null);
            },
        });
    }

    const current = target ? firmwares[target] : undefined;
    // Boards of the module being edited, so the dialog can switch between them.
    const siblingBoards =
        MODULES.find((m) => m.boards.some((b) => b.model === target))?.boards ??
        [];

    return (
        <div className="flex flex-col gap-4">
            <div>
                <h2 className="text-lg font-semibold tracking-tight">
                    Model Modul
                </h2>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {MODULES.map(({ key, boards, ...defaults }) => {
                    const profile = profiles[key];
                    const name = profile?.name || defaults.name;
                    const description =
                        profile?.description || defaults.description;
                    return (
                        <Card
                            key={key}
                            className="group overflow-hidden transition-shadow hover:shadow-lg"
                        >
                            {/* Same image area and edit overlay as a logger model card. */}
                            <div className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-muted">
                                {profile?.image ? (
                                    <img
                                        src={profile.image}
                                        alt={name}
                                        className="h-full w-full object-contain p-4 transition-transform duration-300 group-hover:scale-105"
                                    />
                                ) : (
                                    <Boxes className="size-12 text-muted-foreground/30" />
                                )}
                                <div className="absolute inset-0 flex items-start justify-end gap-1 bg-gradient-to-b from-black/40 to-transparent p-2 opacity-0 transition-opacity group-hover:opacity-100">
                                    <Button
                                        size="icon"
                                        variant="secondary"
                                        className="size-8 rounded-full shadow-md"
                                        onClick={() =>
                                            openEdit(key, name, description)
                                        }
                                        aria-label={`Edit ${name}`}
                                    >
                                        <Edit2 className="size-3.5" />
                                    </Button>
                                </div>
                            </div>
                            <CardContent className="p-4">
                                <h3 className="font-semibold">{name}</h3>
                                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                                    {description}
                                </p>
                                <div className="mt-3 space-y-2 rounded-lg border p-3 text-xs">
                                    {boards.map(({ model, label }) => {
                                        const fw = firmwares[model];
                                        return (
                                            <div key={model}>
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-muted-foreground">
                                                        {boards.length > 1
                                                            ? label
                                                            : 'Versi'}
                                                    </span>
                                                    <span className="font-mono font-medium">
                                                        {fw?.version || '—'}
                                                    </span>
                                                </div>
                                                <div className="mt-1 truncate font-mono text-muted-foreground">
                                                    {fw?.fileName ||
                                                        'No firmware file'}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                                <div className="mt-3 flex gap-2">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="flex-1 gap-1.5"
                                        onClick={() => open(boards[0].model)}
                                    >
                                        <UploadCloud className="size-3.5" />
                                        Firmware Rilis
                                    </Button>
                                    <ModuleDownload
                                        name={name}
                                        files={boards.flatMap(
                                            ({ model, label }) => {
                                                const fw = firmwares[model];
                                                const prefix =
                                                    boards.length > 1
                                                        ? `${label} · `
                                                        : '';
                                                return [
                                                    fw?.fileUrl && {
                                                        label: `${prefix}Firmware${fw.factoryUrl ? ' OTA' : ''}`,
                                                        url: fw.fileUrl,
                                                    },
                                                    fw?.factoryUrl && {
                                                        label: `${prefix}Firmware USB (factory)`,
                                                        url: fw.factoryUrl,
                                                    },
                                                ].filter(
                                                    (f): f is DownloadFile =>
                                                        Boolean(f),
                                                );
                                            },
                                        )}
                                    />
                                </div>
                            </CardContent>
                        </Card>
                    );
                })}
            </div>

            <Dialog
                open={editKey !== null}
                onOpenChange={(o) => {
                    if (!o) setEditKey(null);
                }}
            >
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Edit Modul</DialogTitle>
                    </DialogHeader>
                    <form onSubmit={submitProfile} className="grid gap-4 pt-2">
                        <div className="grid gap-2">
                            <Label>Foto</Label>
                            <div
                                className="relative flex aspect-[4/3] w-full cursor-pointer items-center justify-center overflow-hidden rounded-lg border-2 border-dashed border-muted-foreground/25 bg-muted/50 transition-colors hover:border-primary/50 hover:bg-muted"
                                onClick={() => imageInput.current?.click()}
                            >
                                {preview ? (
                                    <img
                                        src={preview}
                                        alt="Preview"
                                        className="h-full w-full object-cover"
                                    />
                                ) : (
                                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                                        <ImagePlus className="size-8" />
                                        <span className="text-xs">
                                            Klik untuk upload foto
                                        </span>
                                    </div>
                                )}
                            </div>
                            <input
                                ref={imageInput}
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="hidden"
                                onChange={(e) =>
                                    pickImage(e.target.files?.[0] ?? null)
                                }
                            />
                            {profileForm.errors.image && (
                                <p className="text-xs text-red-500">
                                    {profileForm.errors.image}
                                </p>
                            )}
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="module_profile_name">Nama *</Label>
                            <Input
                                id="module_profile_name"
                                value={profileForm.data.name}
                                onChange={(e) =>
                                    profileForm.setData('name', e.target.value)
                                }
                            />
                            {profileForm.errors.name && (
                                <p className="text-xs text-red-500">
                                    {profileForm.errors.name}
                                </p>
                            )}
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="module_profile_description">
                                Deskripsi
                            </Label>
                            <Textarea
                                id="module_profile_description"
                                rows={3}
                                value={profileForm.data.description}
                                onChange={(e) =>
                                    profileForm.setData(
                                        'description',
                                        e.target.value,
                                    )
                                }
                            />
                        </div>
                        <DialogFooter>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setEditKey(null)}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                disabled={
                                    profileForm.processing ||
                                    !profileForm.data.name.trim()
                                }
                            >
                                {profileForm.processing
                                    ? 'Saving…'
                                    : 'Save Changes'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <Dialog
                open={target !== null}
                onOpenChange={(o) => {
                    if (!o) setTarget(null);
                }}
            >
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Upload Firmware Rilis</DialogTitle>
                        <DialogDescription>
                            {target ? (BOARD_LABEL[target] ?? target) : ''} ·
                            current {current?.version || '—'}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submit} className="grid gap-4 pt-2">
                        {siblingBoards.length > 1 && (
                            <div className="grid gap-2">
                                <Label>Papan</Label>
                                <Select
                                    value={target ?? ''}
                                    onValueChange={(model) => open(model)}
                                >
                                    <SelectTrigger className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {siblingBoards.map((board) => (
                                            <SelectItem
                                                key={board.model}
                                                value={board.model}
                                            >
                                                {board.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        )}
                        <div className="rounded-lg border p-3 text-sm">
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-muted-foreground">
                                    Current file
                                </span>
                                <span className="max-w-[220px] truncate font-mono text-xs">
                                    {current?.fileName || '—'}
                                </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-3">
                                <span className="text-muted-foreground">
                                    Size
                                </span>
                                <span className="font-mono text-xs">
                                    {formatBytes(current?.fileSize ?? null)}
                                </span>
                            </div>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="module_ota_version">
                                Firmware Version *
                            </Label>
                            <Input
                                id="module_ota_version"
                                value={form.data.firmware_version}
                                onChange={(e) =>
                                    form.setData(
                                        'firmware_version',
                                        e.target.value,
                                    )
                                }
                                placeholder="e.g. v2.0"
                            />
                            {form.errors.firmware_version && (
                                <p className="text-xs text-red-500">
                                    {form.errors.firmware_version}
                                </p>
                            )}
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="module_ota_file">
                                Firmware File (.bin) *
                            </Label>
                            <Input
                                id="module_ota_file"
                                type="file"
                                accept=".bin,application/octet-stream"
                                ref={fileInput}
                                onChange={(e) =>
                                    form.setData(
                                        'firmware_file',
                                        e.target.files?.[0] ?? null,
                                    )
                                }
                            />
                            {form.errors.firmware_file && (
                                <p className="text-xs text-red-500">
                                    {form.errors.firmware_file}
                                </p>
                            )}
                        </div>
                        {target?.startsWith('Security System') && (
                            <div className="grid gap-2">
                                <Label htmlFor="module_factory_file">
                                    File USB / factory (.bin), opsional
                                </Label>
                                <Input
                                    id="module_factory_file"
                                    type="file"
                                    accept=".bin,application/octet-stream"
                                    ref={factoryInput}
                                    onChange={(e) =>
                                        form.setData(
                                            'factory_file',
                                            e.target.files?.[0] ?? null,
                                        )
                                    }
                                />
                                <p className="text-xs text-muted-foreground">
                                    Gabungan bootloader, partisi dan aplikasi
                                    dari alamat 0, untuk memasang ke papan
                                    kosong lewat USB.
                                </p>
                                {form.errors.factory_file && (
                                    <p className="text-xs text-red-500">
                                        {form.errors.factory_file}
                                    </p>
                                )}
                            </div>
                        )}
                        <DialogFooter>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setTarget(null)}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                disabled={
                                    form.processing ||
                                    !form.data.firmware_version ||
                                    !form.data.firmware_file
                                }
                            >
                                {form.processing
                                    ? 'Uploading…'
                                    : 'Upload Firmware'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    );
}
