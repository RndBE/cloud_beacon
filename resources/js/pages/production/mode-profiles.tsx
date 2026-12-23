import { Head, router, usePage } from '@inertiajs/react';
import {
    ChevronDown,
    ChevronRight,
    Layers,
    Pencil,
    Plus,
    Save,
    Trash2,
    TriangleAlert,
    X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { DtypeSelect, dtypeLabel } from '@/components/loggers/dtype-select';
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
import AppLayout from '@/layouts/app-layout';
import type { BreadcrumbItem } from '@/types';

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Shape mirrors ModeProfileCatalog: mode → roles → sensors (library keys) → parameters.
// Sensor templates live in one shared library; a role only lists which of them it offers.
// Field names stay snake_case end to end because the wizard reads exactly this.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
type ConnectionType = 'rs485' | 'rs232' | 'analog' | 'digital';

interface UserInput {
    key: string;
    label: string;
    type: 'number' | 'text';
    min: number | null;
    max: number | null;
    default: string | number | null;
    required: boolean;
}

interface DeviceConfig {
    device_name: string | null;
    function_code: number | null;
    register_address: number | null;
    baudrate: number | null;
    serial_format: string | null;
}

interface Parameter {
    name: string;
    unit: string | null;
    scale_factor: number;
    register_address: number;
    reg_count: number;
    data_type_label: string | null;
    fast_poll: boolean;
}

interface Template {
    id: string;
    name: string;
    description: string | null;
    enabled: boolean;
    disabled_reason: string | null;
    connection_type: ConnectionType;
    user_inputs: UserInput[];
    device: DeviceConfig;
    parameters: Parameter[];
}

interface Role {
    role: string;
    label: string;
    required: boolean;
    // MAP_DATA slots this sensor feeds; the wizard only sends them when the role is kept.
    mapping?: string[];
    // Keys into the shared sensor library; the sensors themselves are defined once, in the library.
    sensors: string[];
}

// A sensor in the shared library, with the modes whose roles pick it.
interface LibrarySensor {
    key: string;
    name: string;
    template: Template;
    usedBy: string[];
}

interface ProfileItem {
    id: number;
    mode: string;
    label: string;
    enabled: boolean;
    description: string | null;
    disabledReason: string | null;
    roleCount: number;
    templateCount: number;
    defaultMapping: string[];
    roles: Role[];
    updatedAt: string | null;
}

interface PageProps {
    profiles: ProfileItem[];
    sensors: LibrarySensor[];
    [key: string]: unknown;
}

const BAUDRATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Production', href: '/production' },
    { title: 'Mode Profiles', href: '/production/mode-profiles' },
];

function emptyParameter(): Parameter {
    return {
        name: '',
        unit: '',
        scale_factor: 1,
        register_address: 0,
        // dtype code 1 = Unsigned 16-bit. Label derived so it always reads the same as the picker.
        reg_count: 1,
        data_type_label: dtypeLabel(1),
        fast_poll: false,
    };
}

// Every RS485 template needs the operator to supply a slave ID when the profile is applied, so a new
// template starts with that input already present rather than making it a thing you must remember.
function slaveInput(): UserInput {
    return {
        key: 'slave_id',
        label: 'Slave ID',
        type: 'number',
        min: 1,
        max: 10,
        default: 1,
        required: true,
    };
}

function emptyTemplate(): Template {
    return {
        id: '',
        name: '',
        description: '',
        enabled: true,
        disabled_reason: '',
        connection_type: 'rs485',
        user_inputs: [slaveInput()],
        device: {
            device_name: '',
            function_code: 3,
            register_address: 0,
            baudrate: 9600,
            serial_format: '8N1',
        },
        parameters: [emptyParameter()],
    };
}

function emptyRole(): Role {
    return { role: '', label: '', required: true, mapping: [], sensors: [] };
}

function blankProfile(): ProfileItem {
    return {
        id: 0,
        mode: '',
        label: '',
        enabled: false,
        description: '',
        disabledReason: '',
        roleCount: 0,
        templateCount: 0,
        defaultMapping: [],
        roles: [],
        updatedAt: null,
    };
}

const inputClass = 'h-8';
const fieldLabel = 'text-[11px] text-muted-foreground';

// The backend validates these as slugs. Sanitising on the way in beats bouncing the whole form back
// with "roles.0.templates.0.id field format is invalid" — the natural thing to type is the sensor's
// display name ("TB-400-04"), which the rule rejects for its capitals.
//
// Template ids allow hyphens (tb-400-04); role keys allow underscores (water_level) and must start
// with a letter. Kept in step with ModeProfileAdminController::validateProfile().
function toTemplateId(value: string): string {
    return value
        .toLowerCase()
        .replace(/[\s_]+/g, '-')
        .replace(/[^a-z0-9-]/g, '')
        .replace(/^-+/, '');
}

function toRoleKey(value: string): string {
    return value
        .toLowerCase()
        .replace(/[\s-]+/g, '_')
        .replace(/[^a-z0-9_]/g, '')
        .replace(/^[^a-z]+/, '');
}

// Laravel reports these by path ("roles.0.templates.0.id"), which reads like nothing at all in a
// form this deep. Turn the path into the place the operator is actually looking at.
function describeErrorField(path: string): string {
    const match =
        /^roles\.(\d+)(?:\.(?:templates|sensors)\.(\d+))?(?:\.(parameters|user_inputs)\.(\d+))?/.exec(
            path,
        );

    if (!match) return path;

    const parts = [`Role ${Number(match[1]) + 1}`];
    if (match[2] !== undefined) parts.push(`Sensor ${Number(match[2]) + 1}`);
    if (match[3] === 'parameters')
        parts.push(`Parameter ${Number(match[4]) + 1}`);
    if (match[3] === 'user_inputs') parts.push(`Input ${Number(match[4]) + 1}`);

    return parts.join(' › ');
}

function Field({
    label,
    children,
}: {
    label: string;
    children: React.ReactNode;
}) {
    return (
        <div className="grid gap-1">
            <Label className={fieldLabel}>{label}</Label>
            {children}
        </div>
    );
}

// One MAP_DATA slot per line. The raw text is kept locally so Enter can start a new (still empty)
// line; only the parsed, non-empty slots go back up.
function MappingTextarea({
    value,
    onChange,
    placeholder,
}: {
    value: string[];
    onChange: (slots: string[]) => void;
    placeholder: string;
}) {
    const [text, setText] = useState(value.join('\n'));

    return (
        <textarea
            className="min-h-20 rounded-md border border-input bg-background p-2 font-mono text-xs"
            value={text}
            onChange={(e) => {
                setText(e.target.value);
                onChange(
                    e.target.value
                        .split('\n')
                        .map((line) => line.trim())
                        .filter(Boolean),
                );
            }}
            placeholder={placeholder}
        />
    );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Parameter grid — the Modbus registers a template reads.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function ParameterRows({
    parameters,
    onChange,
}: {
    parameters: Parameter[];
    onChange: (next: Parameter[]) => void;
}) {
    const patch = (index: number, changes: Partial<Parameter>) =>
        onChange(
            parameters.map((parameter, i) =>
                i === index ? { ...parameter, ...changes } : parameter,
            ),
        );

    return (
        <div className="grid gap-2">
            {parameters.map((parameter, index) => (
                <div
                    key={`parameter-${index}`}
                    className="grid gap-2 rounded-md border bg-muted/30 p-2 sm:grid-cols-12"
                >
                    <div className="sm:col-span-4">
                        <Field label="Nama">
                            <Input
                                className={inputClass}
                                value={parameter.name}
                                onChange={(e) =>
                                    patch(index, { name: e.target.value })
                                }
                                placeholder="Rain_Day"
                            />
                        </Field>
                    </div>
                    <div className="sm:col-span-2">
                        <Field label="Satuan">
                            <Input
                                className={inputClass}
                                value={parameter.unit ?? ''}
                                onChange={(e) =>
                                    patch(index, { unit: e.target.value })
                                }
                                placeholder="mm"
                            />
                        </Field>
                    </div>
                    <div className="sm:col-span-2">
                        <Field label="Scale">
                            <Input
                                className={inputClass}
                                type="number"
                                step="any"
                                value={parameter.scale_factor}
                                onChange={(e) =>
                                    patch(index, {
                                        scale_factor: Number(e.target.value),
                                    })
                                }
                            />
                        </Field>
                    </div>
                    <div className="sm:col-span-2">
                        <Field label="Register">
                            <Input
                                className={inputClass}
                                type="number"
                                value={parameter.register_address}
                                onChange={(e) =>
                                    patch(index, {
                                        register_address: Number(
                                            e.target.value,
                                        ),
                                    })
                                }
                            />
                        </Field>
                    </div>
                    {/* Full width on its own row: the label runs to "32 Bit unsigned · Big-endian
                    byte swap", which truncates to noise in a narrow column. */}
                    <div className="sm:col-span-12">
                        {/* `reg_count` carries the Modbus data TYPE code (1..27), not a register
                        count — the firmware derives the span from the code (docs/modbus_data_type_codes.md).
                        Same picker the Add Sensor form uses, so a code can only come from the table. */}
                        <Field label="Tipe Data (dtype)">
                            <DtypeSelect
                                value={parameter.reg_count}
                                onChange={(code) =>
                                    patch(index, {
                                        reg_count: code,
                                        // Keep the human label in step — the wizard shows it to the
                                        // operator when they pick this template.
                                        data_type_label: dtypeLabel(code),
                                    })
                                }
                            />
                        </Field>
                    </div>
                    <div className="flex items-end justify-between gap-2 sm:col-span-2">
                        <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                            <input
                                type="checkbox"
                                checked={parameter.fast_poll}
                                onChange={(e) =>
                                    patch(index, {
                                        fast_poll: e.target.checked,
                                    })
                                }
                            />
                            Fast
                        </label>
                        <button
                            type="button"
                            aria-label={`Hapus parameter ${index + 1}`}
                            className="text-muted-foreground hover:text-red-500"
                            onClick={() =>
                                onChange(
                                    parameters.filter((_, i) => i !== index),
                                )
                            }
                        >
                            <X className="size-3.5" />
                        </button>
                    </div>
                </div>
            ))}
            <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 w-fit gap-1 text-xs"
                onClick={() => onChange([...parameters, emptyParameter()])}
            >
                <Plus className="size-3" /> Tambah parameter
            </Button>
        </div>
    );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Template editor — one sensor: its slave inputs, device config and registers.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function TemplateEditor({
    template,
    onChange,
    onRemove,
    defaultOpen = false,
    idLocked = false,
}: {
    template: Template;
    onChange: (next: Template) => void;
    onRemove?: () => void;
    defaultOpen?: boolean;
    // A saved library sensor keeps its id: its key in the library is that id.
    idLocked?: boolean;
}) {
    const [open, setOpen] = useState(defaultOpen);
    // An id that already exists came from the catalogue, so never overwrite it from the name.
    const [idTouched, setIdTouched] = useState(template.id !== '');
    const isRs485 = template.connection_type === 'rs485';

    return (
        <div className="rounded-lg border">
            <div className="flex items-center gap-2 p-2">
                <button
                    type="button"
                    className="text-muted-foreground hover:text-foreground"
                    onClick={() => setOpen(!open)}
                    aria-label={open ? 'Tutup template' : 'Buka template'}
                >
                    {open ? (
                        <ChevronDown className="size-4" />
                    ) : (
                        <ChevronRight className="size-4" />
                    )}
                </button>
                <span className="text-sm font-medium">
                    {template.name || '(template baru)'}
                </span>
                <Badge variant="outline" className="text-[10px] uppercase">
                    {template.connection_type}
                </Badge>
                {!template.enabled && (
                    <Badge
                        variant="outline"
                        className="border-amber-500/30 text-[10px] text-amber-600 dark:text-amber-400"
                    >
                        nonaktif
                    </Badge>
                )}
                <span className="ml-auto text-[11px] text-muted-foreground">
                    {template.parameters.length} parameter
                </span>
                {onRemove && (
                    <button
                        type="button"
                        aria-label={`Hapus template ${template.name || 'baru'}`}
                        className="text-muted-foreground hover:text-red-500"
                        onClick={onRemove}
                    >
                        <Trash2 className="size-3.5" />
                    </button>
                )}
            </div>

            {open && (
                <div className="grid gap-3 border-t p-3">
                    <div className="grid gap-3 sm:grid-cols-3">
                        <Field label="ID template">
                            <Input
                                className={inputClass}
                                value={template.id}
                                disabled={idLocked}
                                onChange={(e) => {
                                    setIdTouched(true);
                                    onChange({
                                        ...template,
                                        id: toTemplateId(e.target.value),
                                    });
                                }}
                                placeholder="tb-400-04"
                            />
                            <p className="text-[10px] text-muted-foreground">
                                huruf kecil, angka, tanda hubung
                            </p>
                        </Field>
                        <Field label="Nama">
                            <Input
                                className={inputClass}
                                value={template.name}
                                onChange={(e) => {
                                    const name = e.target.value;
                                    onChange({
                                        ...template,
                                        name,
                                        // Fill the id from the name until the operator edits it
                                        // themselves, so the common case needs no thought.
                                        ...(idTouched
                                            ? {}
                                            : { id: toTemplateId(name) }),
                                    });
                                }}
                                placeholder="TB-400-04"
                            />
                        </Field>
                        {/* Not a choice yet: the wizard refuses anything but RS485 at apply time
                        (ModeProfilePreviewService), and only syncRs485Slave() exists. Showing a
                        dropdown here would let someone build a template that can never be applied. */}
                        <Field label="Koneksi">
                            <div className="flex h-8 items-center rounded-md border border-input bg-muted/40 px-2 text-sm text-muted-foreground">
                                RS485 (Modbus RTU)
                            </div>
                            <p className="text-[10px] text-muted-foreground">
                                mode profile baru mendukung RS485
                            </p>
                        </Field>
                    </div>

                    <Field label="Deskripsi">
                        <Input
                            className={inputClass}
                            value={template.description ?? ''}
                            onChange={(e) =>
                                onChange({
                                    ...template,
                                    description: e.target.value,
                                })
                            }
                        />
                    </Field>

                    <div className="flex flex-wrap items-center gap-4">
                        <label className="flex items-center gap-1.5 text-xs">
                            <input
                                type="checkbox"
                                checked={template.enabled}
                                onChange={(e) =>
                                    onChange({
                                        ...template,
                                        enabled: e.target.checked,
                                    })
                                }
                            />
                            Aktif
                        </label>
                        {!template.enabled && (
                            <div className="min-w-56 flex-1">
                                <Field label="Alasan dinonaktifkan">
                                    <Input
                                        className={inputClass}
                                        value={template.disabled_reason ?? ''}
                                        onChange={(e) =>
                                            onChange({
                                                ...template,
                                                disabled_reason: e.target.value,
                                            })
                                        }
                                        placeholder="Register map belum dikonfirmasi"
                                    />
                                </Field>
                            </div>
                        )}
                    </div>

                    {/* Device config only means something on RS485 — the others have no slave. */}
                    {isRs485 && (
                        <div className="grid gap-3 rounded-md border bg-muted/30 p-2 sm:grid-cols-5">
                            <Field label="Nama device">
                                <Input
                                    className={inputClass}
                                    value={template.device.device_name ?? ''}
                                    onChange={(e) =>
                                        onChange({
                                            ...template,
                                            device: {
                                                ...template.device,
                                                device_name: e.target.value,
                                            },
                                        })
                                    }
                                />
                            </Field>
                            <Field label="Function code">
                                <Input
                                    className={inputClass}
                                    type="number"
                                    min={1}
                                    max={4}
                                    value={template.device.function_code ?? 3}
                                    onChange={(e) =>
                                        onChange({
                                            ...template,
                                            device: {
                                                ...template.device,
                                                function_code: Number(
                                                    e.target.value,
                                                ),
                                            },
                                        })
                                    }
                                />
                            </Field>
                            <Field label="Register awal">
                                <Input
                                    className={inputClass}
                                    type="number"
                                    value={
                                        template.device.register_address ?? 0
                                    }
                                    onChange={(e) =>
                                        onChange({
                                            ...template,
                                            device: {
                                                ...template.device,
                                                register_address: Number(
                                                    e.target.value,
                                                ),
                                            },
                                        })
                                    }
                                />
                            </Field>
                            <Field label="Baudrate">
                                <select
                                    className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                                    value={template.device.baudrate ?? 9600}
                                    onChange={(e) =>
                                        onChange({
                                            ...template,
                                            device: {
                                                ...template.device,
                                                baudrate: Number(
                                                    e.target.value,
                                                ),
                                            },
                                        })
                                    }
                                >
                                    {BAUDRATES.map((rate) => (
                                        <option key={rate} value={rate}>
                                            {rate}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                            <Field label="Format">
                                <Input
                                    className={inputClass}
                                    value={template.device.serial_format ?? ''}
                                    onChange={(e) =>
                                        onChange({
                                            ...template,
                                            device: {
                                                ...template.device,
                                                serial_format: e.target.value,
                                            },
                                        })
                                    }
                                    placeholder="8N1"
                                />
                            </Field>
                        </div>
                    )}

                    <div>
                        <p className="mb-1.5 text-xs font-medium">
                            Parameter / register
                        </p>
                        <ParameterRows
                            parameters={template.parameters}
                            onChange={(parameters) =>
                                onChange({ ...template, parameters })
                            }
                        />
                    </div>
                </div>
            )}
        </div>
    );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Mode editor
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function ModeEditor({
    profile,
    library,
    onCancel,
}: {
    profile: ProfileItem;
    library: LibrarySensor[];
    onCancel: () => void;
}) {
    const isNew = profile.id === 0;
    const [draft, setDraft] = useState<ProfileItem>(profile);
    const [saving, setSaving] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});

    const patchRole = (index: number, changes: Partial<Role>) =>
        setDraft({
            ...draft,
            roles: draft.roles.map((role, i) =>
                i === index ? { ...role, ...changes } : role,
            ),
        });

    function save() {
        setSaving(true);
        setErrors({});

        // Inertia's RequestPayload wants an index signature on every nested object. The profile tree
        // is deliberately typed instead, so cast once here rather than loosening Role/Template.
        const payload = {
            mode: draft.mode.toUpperCase(),
            label: draft.label,
            description: draft.description ?? '',
            enabled: draft.enabled,
            disabled_reason: draft.disabledReason ?? '',
            default_mapping: draft.defaultMapping,
            roles: draft.roles,
        } as any;

        const options = {
            preserveScroll: true,
            onError: (formErrors: Record<string, string>) => {
                setErrors(formErrors);
                setSaving(false);
            },
            onSuccess: () => {
                setSaving(false);
                onCancel();
            },
            onFinish: () => setSaving(false),
        };

        if (isNew) {
            router.post('/production/mode-profiles', payload, options);
        } else {
            router.put(
                `/production/mode-profiles/${profile.id}`,
                payload,
                options,
            );
        }
    }

    const errorList = Object.entries(errors);

    return (
        <div className="grid gap-4 rounded-lg border p-4">
            <div className="flex flex-wrap items-center gap-2">
                <Layers className="size-4 text-muted-foreground" />
                <h2 className="text-sm font-semibold">
                    {isNew ? 'Mode baru' : `Edit ${profile.mode}`}
                </h2>
                <div className="ml-auto flex gap-2">
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={onCancel}
                    >
                        Batal
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        className="gap-1.5"
                        disabled={saving}
                        onClick={save}
                    >
                        <Save className="size-3.5" />
                        {saving ? 'Menyimpan…' : 'Simpan'}
                    </Button>
                </div>
            </div>

            {errorList.length > 0 && (
                <div className="rounded-md border border-red-500/20 bg-red-500/5 p-3">
                    <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                        <TriangleAlert className="size-3.5" /> Periksa isian
                        berikut
                    </p>
                    <ul className="ml-5 list-disc text-[11px] text-red-600 dark:text-red-400">
                        {errorList.map(([key, message]) => {
                            const where = describeErrorField(key);
                            return (
                                <li key={key}>
                                    {where !== key && (
                                        <span className="font-medium">
                                            {where}:{' '}
                                        </span>
                                    )}
                                    {message}
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}

            <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Mode (huruf besar)">
                    <Input
                        className={inputClass}
                        value={draft.mode}
                        onChange={(e) =>
                            setDraft({
                                ...draft,
                                mode: e.target.value.toUpperCase(),
                            })
                        }
                        placeholder="ARR"
                        disabled={!isNew}
                    />
                </Field>
                <Field label="Label">
                    <Input
                        className={inputClass}
                        value={draft.label}
                        onChange={(e) =>
                            setDraft({ ...draft, label: e.target.value })
                        }
                        placeholder="ARR (Rainfall Recorder)"
                    />
                </Field>
                <div className="flex items-end gap-4">
                    <label className="flex items-center gap-1.5 text-xs">
                        <input
                            type="checkbox"
                            checked={draft.enabled}
                            onChange={(e) =>
                                setDraft({
                                    ...draft,
                                    enabled: e.target.checked,
                                })
                            }
                        />
                        Aktif di wizard
                    </label>
                </div>
            </div>

            <Field label="Deskripsi">
                <Input
                    className={inputClass}
                    value={draft.description ?? ''}
                    onChange={(e) =>
                        setDraft({ ...draft, description: e.target.value })
                    }
                />
            </Field>

            {!draft.enabled && (
                <Field label="Alasan dinonaktifkan (tampil ke operator)">
                    <Input
                        className={inputClass}
                        value={draft.disabledReason ?? ''}
                        onChange={(e) =>
                            setDraft({
                                ...draft,
                                disabledReason: e.target.value,
                            })
                        }
                        placeholder="Template sensor belum lengkap"
                    />
                </Field>
            )}

            <Field label="Mapping umum (selalu dikirim, setelah mapping sensor — satu slot per baris)">
                <MappingTextarea
                    value={draft.defaultMapping}
                    onChange={(defaultMapping) =>
                        setDraft({ ...draft, defaultMapping })
                    }
                    placeholder="ARR.Status_Modbus"
                />
                <p className="text-[10px] text-muted-foreground">
                    Slot yang bukan milik satu sensor. Slot milik sensor diisi
                    di role masing-masing, supaya sensor yang dihapus di wizard
                    tidak ikut dikirim. Urutan MAP_DATA: mapping role (urut role
                    yang dipakai), lalu mapping umum.
                </p>
            </Field>

            {/* Roles → templates. A role is a slot the operator fills at apply time. */}
            <div className="grid gap-3">
                <div className="flex items-center justify-between">
                    <p className="text-xs font-medium">
                        Role sensor ({draft.roles.length})
                    </p>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 text-xs"
                        onClick={() =>
                            setDraft({
                                ...draft,
                                roles: [...draft.roles, emptyRole()],
                            })
                        }
                    >
                        <Plus className="size-3" /> Tambah role
                    </Button>
                </div>

                {draft.roles.length === 0 && (
                    <p className="text-[11px] text-muted-foreground">
                        Belum ada role. Mode tanpa role akan ditolak wizard saat
                        dipilih operator.
                    </p>
                )}

                {draft.roles.map((role, roleIndex) => (
                    <div
                        key={`role-${roleIndex}`}
                        className="grid gap-3 rounded-lg border bg-muted/20 p-3"
                    >
                        <div className="grid gap-3 sm:grid-cols-4">
                            <Field label="Key role">
                                <Input
                                    className={inputClass}
                                    value={role.role}
                                    onChange={(e) =>
                                        patchRole(roleIndex, {
                                            role: toRoleKey(e.target.value),
                                        })
                                    }
                                    placeholder="rainfall"
                                />
                                <p className="text-[10px] text-muted-foreground">
                                    huruf kecil, angka, garis bawah
                                </p>
                            </Field>
                            <Field label="Label">
                                <Input
                                    className={inputClass}
                                    value={role.label}
                                    onChange={(e) =>
                                        patchRole(roleIndex, {
                                            label: e.target.value,
                                        })
                                    }
                                    placeholder="Sensor Curah Hujan"
                                />
                            </Field>
                            <div className="flex items-end">
                                <label className="flex items-center gap-1.5 text-xs">
                                    <input
                                        type="checkbox"
                                        checked={role.required}
                                        onChange={(e) =>
                                            patchRole(roleIndex, {
                                                required: e.target.checked,
                                            })
                                        }
                                    />
                                    Wajib dipilih
                                </label>
                            </div>
                            <div className="flex items-end justify-end">
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 gap-1 text-xs text-muted-foreground hover:text-red-500"
                                    onClick={() =>
                                        setDraft({
                                            ...draft,
                                            roles: draft.roles.filter(
                                                (_, i) => i !== roleIndex,
                                            ),
                                        })
                                    }
                                >
                                    <Trash2 className="size-3" /> Hapus role
                                </Button>
                            </div>
                        </div>

                        <Field label="Mapping sensor ini (satu slot per baris, dikirim hanya jika role dipakai)">
                            <MappingTextarea
                                // Remount when roles shift so the local text follows its role.
                                key={`mapping-${roleIndex}-${draft.roles.length}`}
                                value={role.mapping ?? []}
                                onChange={(mapping) =>
                                    patchRole(roleIndex, { mapping })
                                }
                                placeholder={
                                    'ARR.Rainfall_Minute\nARR.Rainfall_Hour'
                                }
                            />
                        </Field>

                        <div className="grid gap-1.5">
                            <p className="text-[11px] text-muted-foreground">
                                Sensor yang bisa dipilih operator di role ini (
                                {role.sensors.length} dipilih). Daftar diambil
                                dari Pustaka Sensor.
                            </p>
                            {library.length === 0 ? (
                                <p className="text-[11px] text-muted-foreground">
                                    Pustaka sensor masih kosong. Tambahkan
                                    sensor di bagian Pustaka Sensor di bawah.
                                </p>
                            ) : (
                                <div className="grid max-h-56 gap-1 overflow-y-auto rounded-md border bg-background p-1.5 sm:grid-cols-2">
                                    {library.map((sensor) => {
                                        const checked = role.sensors.includes(
                                            sensor.key,
                                        );
                                        const others = sensor.usedBy.filter(
                                            (mode) => mode !== draft.mode,
                                        );
                                        return (
                                            <label
                                                key={sensor.key}
                                                className={`flex cursor-pointer items-start gap-2 rounded-md border px-2 py-1.5 text-xs transition-colors hover:bg-accent ${
                                                    checked
                                                        ? 'border-primary/50 bg-primary/5'
                                                        : 'border-transparent'
                                                }`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    className="mt-0.5"
                                                    checked={checked}
                                                    onChange={(e) =>
                                                        patchRole(roleIndex, {
                                                            sensors: e.target
                                                                .checked
                                                                ? [
                                                                      ...role.sensors,
                                                                      sensor.key,
                                                                  ]
                                                                : role.sensors.filter(
                                                                      (key) =>
                                                                          key !==
                                                                          sensor.key,
                                                                  ),
                                                        })
                                                    }
                                                />
                                                <span className="min-w-0 flex-1">
                                                    <span className="block truncate font-medium">
                                                        {sensor.name}
                                                    </span>
                                                    <span className="block truncate font-mono text-[10px] text-muted-foreground">
                                                        {sensor.key}
                                                        {others.length > 0 &&
                                                            ` · dipakai ${others.join(', ')}`}
                                                    </span>
                                                </span>
                                            </label>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Sensor library — every sensor is defined once here; modes only pick from it.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function SensorLibrary({ sensors }: { sensors: LibrarySensor[] }) {
    // `existing` is the key of the sensor being edited; null = creating a new one.
    const [dialog, setDialog] = useState<{
        existing: string | null;
        template: Template;
    } | null>(null);
    const [saving, setSaving] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [pendingDelete, setPendingDelete] = useState<LibrarySensor | null>(
        null,
    );

    function save() {
        if (!dialog) return;
        setSaving(true);
        setErrors({});
        const options = {
            preserveScroll: true,
            onError: (formErrors: Record<string, string>) =>
                setErrors(formErrors),
            onSuccess: () => setDialog(null),
            onFinish: () => setSaving(false),
        };
        // Same cast as the mode editor: the typed template is not an Inertia RequestPayload.
        const payload = dialog.template as any;
        if (dialog.existing) {
            router.put(
                `/production/mode-sensors/${dialog.existing}`,
                payload,
                options,
            );
        } else {
            router.post('/production/mode-sensors', payload, options);
        }
    }

    return (
        <div className="grid gap-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className="text-base font-semibold">Pustaka Sensor</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        Semua sensor dibuat sekali di sini. Mode tinggal memilih
                        sensor dari daftar ini; mengubah sensor berlaku di semua
                        mode yang memakainya.
                    </p>
                </div>
                <Button
                    size="sm"
                    className="gap-1.5"
                    onClick={() => {
                        setErrors({});
                        setDialog({
                            existing: null,
                            template: emptyTemplate(),
                        });
                    }}
                >
                    <Plus className="size-3.5" /> Sensor baru
                </Button>
            </div>

            {sensors.length === 0 && (
                <p className="text-sm text-muted-foreground">
                    Belum ada sensor di pustaka.
                </p>
            )}

            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {sensors.map((sensor) => (
                    <div
                        key={sensor.key}
                        className="flex items-start gap-2 rounded-lg border p-3"
                    >
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">
                                {sensor.name}
                            </p>
                            <p className="truncate font-mono text-[10px] text-muted-foreground">
                                {sensor.key} ·{' '}
                                {sensor.template.parameters.length} parameter
                            </p>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                                {sensor.usedBy.length === 0 ? (
                                    <span className="text-[10px] text-muted-foreground">
                                        belum dipakai mode
                                    </span>
                                ) : (
                                    sensor.usedBy.map((mode) => (
                                        <Badge
                                            key={mode}
                                            variant="outline"
                                            className="font-mono text-[10px]"
                                        >
                                            {mode}
                                        </Badge>
                                    ))
                                )}
                            </div>
                        </div>
                        <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Edit ${sensor.name}`}
                            onClick={() => {
                                setErrors({});
                                setDialog({
                                    existing: sensor.key,
                                    template: sensor.template,
                                });
                            }}
                        >
                            <Pencil className="size-3.5" />
                        </Button>
                        <Button
                            size="icon-sm"
                            variant="ghost"
                            className="text-muted-foreground hover:text-red-500"
                            aria-label={`Hapus ${sensor.name}`}
                            disabled={sensor.usedBy.length > 0}
                            title={
                                sensor.usedBy.length > 0
                                    ? `Masih dipakai ${sensor.usedBy.join(', ')}`
                                    : 'Hapus dari pustaka'
                            }
                            onClick={() => setPendingDelete(sensor)}
                        >
                            <Trash2 className="size-3.5" />
                        </Button>
                    </div>
                ))}
            </div>

            <Dialog
                open={dialog !== null}
                onOpenChange={(open) => !open && setDialog(null)}
            >
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
                    <DialogHeader>
                        <DialogTitle>
                            {dialog?.existing ? 'Edit sensor' : 'Sensor baru'}
                        </DialogTitle>
                        <DialogDescription>
                            {dialog?.existing
                                ? 'Perubahan berlaku di semua mode yang memakai sensor ini.'
                                : 'Sensor ini bisa dipilih di mode mana pun setelah disimpan.'}
                        </DialogDescription>
                    </DialogHeader>
                    {Object.keys(errors).length > 0 && (
                        <ul className="rounded-md border border-red-500/20 bg-red-500/5 p-3 text-[11px] text-red-600 dark:text-red-400">
                            {Object.entries(errors).map(([key, message]) => (
                                <li key={key}>{message}</li>
                            ))}
                        </ul>
                    )}
                    {dialog && (
                        <TemplateEditor
                            // Remount per sensor so its open/id state starts fresh.
                            key={dialog.existing ?? 'new'}
                            template={dialog.template}
                            defaultOpen
                            idLocked={dialog.existing !== null}
                            onChange={(template) =>
                                setDialog({ ...dialog, template })
                            }
                        />
                    )}
                    <DialogFooter>
                        <Button
                            variant="outline"
                            onClick={() => setDialog(null)}
                        >
                            Batal
                        </Button>
                        <Button
                            className="gap-1.5"
                            disabled={
                                saving ||
                                !dialog?.template.id ||
                                !dialog?.template.name
                            }
                            onClick={save}
                        >
                            <Save className="size-3.5" />
                            {saving ? 'Menyimpan…' : 'Simpan'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <AlertDialog
                open={pendingDelete !== null}
                onOpenChange={(open) => !open && setPendingDelete(null)}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            Hapus sensor {pendingDelete?.name}?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Sensor ini dihapus dari pustaka. Tidak ada mode yang
                            memakainya.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Batal</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-red-600 hover:bg-red-700"
                            onClick={() => {
                                if (!pendingDelete) return;
                                router.delete(
                                    `/production/mode-sensors/${pendingDelete.key}`,
                                    { preserveScroll: true },
                                );
                                setPendingDelete(null);
                            }}
                        >
                            Hapus
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
export default function ModeProfilesPage() {
    const { profiles, sensors } = usePage<PageProps>().props;
    const [editing, setEditing] = useState<ProfileItem | null>(null);
    const [pendingDelete, setPendingDelete] = useState<ProfileItem | null>(
        null,
    );

    const totals = useMemo(
        () => ({
            enabled: profiles.filter((profile) => profile.enabled).length,
            placements: profiles.reduce(
                (sum, profile) => sum + profile.templateCount,
                0,
            ),
        }),
        [profiles],
    );

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Mode Profiles" />
            <div className="flex flex-col gap-6 p-4 md:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <h1 className="text-xl font-bold">Mode Profiles</h1>
                        <p className="mt-1 text-sm text-muted-foreground">
                            Mode memilih sensor dari Pustaka Sensor. Dipakai
                            Mode Profile Wizard di halaman logger untuk menulis{' '}
                            <code>SENSORS</code> dan <code>MAP_DATA</code> ke
                            perangkat.
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                            {profiles.length} mode · {totals.enabled} aktif ·{' '}
                            {sensors.length} sensor di pustaka
                        </p>
                    </div>
                    {!editing && (
                        <Button
                            className="gap-1.5"
                            onClick={() => setEditing(blankProfile())}
                        >
                            <Plus className="size-4" /> Mode baru
                        </Button>
                    )}
                </div>

                {editing ? (
                    <ModeEditor
                        key={editing.id}
                        profile={editing}
                        library={sensors}
                        onCancel={() => setEditing(null)}
                    />
                ) : (
                    <div className="grid gap-3">
                        {profiles.length === 0 && (
                            <p className="text-sm text-muted-foreground">
                                Belum ada mode profile.
                            </p>
                        )}
                        {profiles.map((profile) => (
                            <div
                                key={profile.id}
                                className="flex flex-wrap items-center gap-3 rounded-lg border p-3"
                            >
                                <div className="min-w-48 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-mono text-sm font-semibold">
                                            {profile.mode}
                                        </span>
                                        <span className="text-sm">
                                            {profile.label}
                                        </span>
                                        {profile.enabled ? (
                                            <Badge
                                                variant="outline"
                                                className="border-emerald-500/30 text-[10px] text-emerald-600 dark:text-emerald-400"
                                            >
                                                aktif
                                            </Badge>
                                        ) : (
                                            <Badge
                                                variant="outline"
                                                className="border-amber-500/30 text-[10px] text-amber-600 dark:text-amber-400"
                                            >
                                                nonaktif
                                            </Badge>
                                        )}
                                    </div>
                                    {profile.description && (
                                        <p className="mt-0.5 text-xs text-muted-foreground">
                                            {profile.description}
                                        </p>
                                    )}
                                    {!profile.enabled &&
                                        profile.disabledReason && (
                                            <p className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">
                                                {profile.disabledReason}
                                            </p>
                                        )}
                                </div>
                                <div className="text-xs text-muted-foreground">
                                    {profile.roleCount} role ·{' '}
                                    {profile.templateCount} sensor
                                </div>
                                <div className="flex gap-2">
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => setEditing(profile)}
                                    >
                                        Edit
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        className="text-muted-foreground hover:text-red-500"
                                        onClick={() =>
                                            setPendingDelete(profile)
                                        }
                                    >
                                        <Trash2 className="size-3.5" />
                                    </Button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {!editing && <SensorLibrary sensors={sensors} />}
            </div>

            <AlertDialog
                open={pendingDelete !== null}
                onOpenChange={(open) => !open && setPendingDelete(null)}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            Hapus mode {pendingDelete?.mode}?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Mode ini akan hilang dari Mode Profile Wizard.
                            Logger yang sudah terlanjur diset ke mode ini tidak
                            berubah — hanya template-nya yang tidak bisa dipakai
                            lagi.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Batal</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-red-600 hover:bg-red-700"
                            onClick={() => {
                                if (!pendingDelete) return;
                                router.delete(
                                    `/production/mode-profiles/${pendingDelete.id}`,
                                    { preserveScroll: true },
                                );
                                setPendingDelete(null);
                            }}
                        >
                            Hapus
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </AppLayout>
    );
}
