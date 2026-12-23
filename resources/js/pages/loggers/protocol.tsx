import { Head, Link } from '@inertiajs/react';
import {
    ArrowDown,
    ArrowLeft,
    ArrowUp,
    AudioLines,
    Bell,
    Check,
    CheckCircle2,
    Circle,
    CircleAlert,
    Clock,
    Cpu,
    DoorOpen,
    Layers,
    ListOrdered,
    Loader2,
    Network,
    Play,
    Plus,
    Power,
    RefreshCw,
    Router as RouterIcon,
    Satellite,
    Send,
    Server,
    Siren,
    Square,
    Table2,
    Terminal,
    Timer,
    Trash2,
    TriangleAlert,
    UploadCloud,
    Wand2,
    Wifi,
    X,
    Zap,
} from 'lucide-react';
import {
    forwardRef,
    useEffect,
    useCallback,
    useImperativeHandle,
    useMemo,
    useRef,
    useState,
} from 'react';
import type { ComponentType, ReactNode } from 'react';
import { LoggerToaster } from '@/components/logger-toaster';
import { DtypeSelect } from '@/components/loggers/dtype-select';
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
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from '@/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import AppLayout from '@/layouts/app-layout';
import { postJson, putJson } from '@/lib/csrf-fetch';
import {
    fetchMapSlots,
    fetchSensorNames as fetchSensorNamesViaMqtt,
    getCachedSensorNames,
    getCachedMapSlots,
    setCachedSensorNames,
    setCachedMapSlots,
    getCachedPanelState,
    setCachedPanelState,
    subscribeDeviceCache,
} from '@/lib/device-sync-cache';
import {
    GCM_AUTO_MAX_RULES,
    GCM_AUTO_STATE_LABELS,
    buildGcmAutoConfigSet,
    emptyGcmAutoRule,
    gcmAutoErrorMessage,
    gcmAutoLastErrorLabel,
    gcmAutoNeedsResume,
    gcmAutoStateTone,
    gcmAutoStatusSentence,
    gcmAutoTargetsOutside,
    gateOutputValue,
    mergeGcmAutoPages,
    parseGcmAuto,
    validateGcmAutoRules,
} from '@/lib/gcm-auto';
import type {
    GateLiveStatus,
    GcmAutoReading,
    GcmAutoRuleRow,
    GcmAutoSettings,
} from '@/lib/gcm-auto';
import {
    buildGcmSet,
    gcmAuthFailures,
    gcmBoundModules,
    gcmSnError,
    parseGcmBinding,
    withoutGcmSlots,
} from '@/lib/gcm-binding';
import type { GcmBinding, GcmBindingModule } from '@/lib/gcm-binding';
import { decodeGcmFault, gcmFaultValue } from '@/lib/gcm-fault';
import type { GcmFaultMode } from '@/lib/gcm-fault';
import {
    buildGateCalSet,
    checkGateTarget,
    gateCalErrorMessage,
    gateTargetRejectMessage,
    parseGateCal,
} from '@/lib/gcm-gate-cal';
import type { GateCalReading, GateCalSetPayload } from '@/lib/gcm-gate-cal';
import { inferBoardVariant } from '@/lib/logger-board';
import { notifyModuleResponse, pushToast } from '@/lib/logger-toast';
import {
    ROUTER_BAUDRATES,
    ROUTER_FORMATS,
    buildRouterSet,
    emptyRouterParam,
    parseRouterGet,
    routerDefaultConfig,
} from '@/lib/router-config';
import type {
    RouterConfig,
    RouterParam,
    RouterReading,
} from '@/lib/router-config';
export { inferBoardVariant } from '@/lib/logger-board';
import type { BreadcrumbItem } from '@/types';
import { SensorPicker } from './sensor-picker';

type JsonValue =
    | string
    | number
    | boolean
    | null
    | JsonValue[]
    | { [key: string]: JsonValue };
export type ProtocolCommandPayload = Record<string, JsonValue>;
type Payload = ProtocolCommandPayload;
export type ProtocolTransportMode = 'mqtt' | 'serial';
// Each GCM module binding: slave = Modbus RTU ID (0 = disabled), mode = 1 AWGC | 2 PUMP.
// sn = the module's serial number; the logger requires it on SET for every bound module.
type GcmModule = GcmBindingModule;
type EwsOutMode = 'MODULE' | 'ONLINE' | 'BOTH';

// Snapshots persisted to the device cache so the Mode tab's panels (which unmount on tab
// switch) restore their last-synced values on remount instead of forcing a re-sync.
type IoSnapshot = {
    out24: string;
    out12: string;
    doorClose: string;
    alert: string;
    modbusTcp: { enable: string; port: string };
    net: {
        dhcp: string;
        ip: string;
        subnet: string;
        gateway: string;
        dns: string;
    };
    sim: { apn: string; netmode: string };
    // BL11LEO only — Iridium send schedule. Takes the SIM card's place on that board.
    leoSend: {
        enabled: string;
        mode: string;
        pack: string;
        roll: string;
        dry: string;
    };
    leoTimes: string[];
    rtc: { date: string; time: string; timezone: string };
    // SENT_60S / SENT_1S enable flags ('1' | '0', '' = never read).
    telemetry: { s60: string; s1: string };
    // BL-1 only; absent in snapshots cached before Starlink existed.
    starlink?: StarlinkConfig;
    router: RouterConfig;
    // false = the panel has never pulled this device's config. The manual-sync Device
    // Configuration card stays locked (fields hidden) until a sync lands at least one reply,
    // so nobody edits — or SETs — a default that was never read from the logger.
    synced: boolean;
};
type ModuleSnapshot = {
    gcm: {
        enable: string;
        id1: GcmModule;
        id2: GcmModule;
        id3: GcmModule;
        id4: GcmModule;
        id5: GcmModule;
    };
    // The binding as last read from / confirmed by the logger (null = never read).
    gcmSaved?: ModuleSnapshot['gcm'] | null;
    gcmMapRows: { reg: string; name: string }[];
    gcmMapId: string;
    // null = never read back from the device (see the state declaration below).
    ewsEnable: boolean | null;
    ewsMode: 'MANUAL' | 'AUTO';
    ewsSourceName: string;
    ewsRules: { min: string; max: string; level: string }[];
    ewsCh: string;
    ewsOutMode: EwsOutMode;
    ewsOutSupported: boolean;
};

// The LEO_SEND schedule as the server last saw it. `pack`/`roll` are null when the firmware did not
// report them (v1), which is also how the card decides whether to offer those controls.
export interface LeoSendConfig {
    enabled: boolean;
    mode: string;
    pack: number | null;
    roll: number | null;
    dry: boolean | null;
    times: string[];
    read_at?: string | null;
}

export interface ProtocolLogger {
    id: string;
    name: string;
    serialNumber: string | null;
    status: 'online' | 'offline' | 'warning';
    deviceIdentifier: string | null;
    model: string | null;
    connectionType: string | null;
    loggerMode: string | null;
    channelCount: number | null;
    firmwareVersion: string | null;
    leoSendConfig?: LeoSendConfig | null;
    /** IANA zone the station runs on; drives the RTC card's defaults. */
    timezone?: string | null;
    timezoneOffset?: number | null;
    sensors: ProtocolSensor[];
}

// Sync steps a BL-1 does not have (see isBl1Board).
const BL1_UNSUPPORTED_STEPS = [
    'Power Output',
    'Sensor Pintu',
    'Buzzer Alert',
    'Modbus TCP',
];

type ProtocolTabKey =
    | 'system'
    | 'network'
    | 'io'
    | 'power'
    | 'logs'
    | 'ews'
    | 'gcm'
    | 'logicout'
    | 'map';
const ALL_PROTOCOL_TABS: ProtocolTabKey[] = [
    'system',
    'network',
    'io',
    'power',
    'logs',
    'ews',
    'gcm',
    'logicout',
    'map',
];
// EWS & GCM live in the logger's "Mode" tab (MODULE_PROTOCOL_TABS, the only tabbed usage left).
// Everything else is rendered standalone via dedicated flags on ProtocolPanel:
//   ioRow      → Power Output / SENS_DOOR / ALERT + NET·SIM / Modbus TCP / RTC (Mode → Device Configuration)
//   powerOnly  → POWER + POWER_CAL                                (System tab)
//   ftpOnly    → FTP System Logs                                  (Logs tab)
//   mapOnly    → Data Map (MAP_DATA)                              (Sensors tab)
// Starlink dish data a BL-1 can read (STARLINK command, firmware 2.2.6+). Each is switched on or off
// on its own; `key` is the field name both in SET and in the GET reply ("nama":[status,nilai]).
const STARLINK_ITEMS = [
    { key: 'latensi', label: 'Latensi', unit: 'ms' },
    { key: 'sinyal', label: 'Sinyal', unit: '%' },
    { key: 'uptime', label: 'Uptime', unit: 's' },
    { key: 'daya', label: 'Daya', unit: 'W' },
    { key: 'unggah', label: 'Unggah', unit: 'Mbps' },
    { key: 'unduh', label: 'Unduh', unit: 'Mbps' },
    { key: 'azimut', label: 'Azimut', unit: '°' },
    { key: 'azimut_saran', label: 'Azimut saran', unit: '°' },
    { key: 'elevasi', label: 'Elevasi', unit: '°' },
    { key: 'elevasi_saran', label: 'Elevasi saran', unit: '°' },
    { key: 'kemiringan', label: 'Kemiringan', unit: '°' },
    { key: 'akurasi_arah', label: 'Akurasi arah', unit: '°' },
    { key: 'gps_valid', label: 'GPS valid', unit: '' },
    { key: 'gps_satelit', label: 'Satelit GPS', unit: '' },
    { key: 'status_akun', label: 'Status akun', unit: '' },
] as const;

// status_akun codes (COMMAND_BL1.md §3); others are in SPESIFIKASI_BL1.md and shown as the number.
const STARLINK_ACCOUNT_STATUS: Record<number, string> = {
    1: 'Normal',
    2: 'Tidak ada akun aktif',
    7: 'Kuota habis',
    12: 'Akun dinonaktifkan',
};

type StarlinkConfig = {
    // '1' | '0', '' = never read from the device.
    enable: string;
    // key → '1' | '0' | ''
    items: Record<string, string>;
    // key → last value read (null: off, or the dish did not answer)
    values: Record<string, number | null>;
};

function starlinkConfig(flag: '' | '0'): StarlinkConfig {
    return {
        enable: flag,
        items: Object.fromEntries(STARLINK_ITEMS.map((i) => [i.key, flag])),
        values: {},
    };
}

// STARLINK GET → {"STARLINK":{"enable":1,"latensi":[1,29.5],"azimut":[0,null],...}}.
function parseStarlinkGet(data: unknown): StarlinkConfig | null {
    const inner = (data as { STARLINK?: Record<string, unknown> } | undefined)
        ?.STARLINK;
    if (!inner || inner.enable === undefined) return null;

    const next = starlinkConfig('0');
    next.enable = Number(inner.enable) === 1 ? '1' : '0';
    for (const { key } of STARLINK_ITEMS) {
        const entry = inner[key];
        if (Array.isArray(entry)) {
            next.items[key] = Number(entry[0]) === 1 ? '1' : '0';
            next.values[key] = typeof entry[1] === 'number' ? entry[1] : null;
        }
    }
    return next;
}

export const MODULE_PROTOCOL_TABS: ProtocolTabKey[] = [
    'ews',
    'gcm',
    'logicout',
];

interface ProtocolPageProps {
    logger: ProtocolLogger;
    tabs?: ProtocolTabKey[];
    extraTabs?: {
        value: string;
        label: ReactNode;
        content: ReactNode;
    }[];
    readOnly?: boolean;
    // When true, render ONLY the I/O controls (Power Output, SENS_DOOR, ALERT) as a
    // 3-across grid with no tab bar — used standalone in the logger's "Mode" tab.
    ioRow?: boolean;
    // When true, render ONLY the Data Map card (no tab bar) — used standalone in the
    // logger's "Sensors" tab, below the Sensor Channels list.
    mapOnly?: boolean;
    // When true, render ONLY the FTP System Logs card (no tab bar) — used in the "Logs" tab.
    ftpOnly?: boolean;
    // When true, render ONLY the POWER + POWER_CAL cards (no tab bar) — used in the "System" tab.
    powerOnly?: boolean;
    // When true, suppress every automatic GET (on mount / tab change). The parent triggers a
    // read explicitly through the imperative `sync()` handle (the card's Sync button).
    manualSync?: boolean;
    // Runtime command transport. mqtt = existing backend MQTT endpoint; serial = local dongle/Web Serial.
    transportMode?: ProtocolTransportMode;
    commandTransport?: ProtocolCommandTransport;
}

// Imperative handle exposed via ref so a parent (e.g. the card header's Sync button) can pull
// the current device state on demand: ioRow → I/O reads; tabs panel → EWS + GCM reads.
export interface ProtocolPanelHandle {
    sync: () => void;
}

export interface ProtocolSensor {
    id: number;
    name: string;
    type: string;
    value: number;
    connectionType: string | null;
    analogMode: number | null;
    // Digital output (mode 3) only.
    defaultState?: number | null;
    failsafe?: number | null;
    modbusSlaveId: number | null;
    port: number | null;
    channel: number | null;
}

interface CommandResult {
    success: boolean;
    message?: string;
    data?: JsonValue;
    raw?: string;
}
export type ProtocolCommandResult = CommandResult;
export type ProtocolCommandTransport = (
    module: string,
    payload: ProtocolCommandPayload,
) => Promise<ProtocolCommandResult>;

// MODBUSTCP GETMAP — the device's live register map so a SCADA configurator can see which
// Modbus register a value starts at and its data type.
//   n = name, t = data type, a = start address, r = register count. Next value starts at a + r.
//   `fixed` = built-in system registers (no slot); `slots` = configurable sensor slots (s = slot).
//   sbase = first slot register; dbase = data base / function area.
type ModbusMapEntry = { n: string; t: string; a: number; r: number };
type ModbusMapSlot = ModbusMapEntry & { s: number };
type ModbusMap = {
    status?: string;
    sbase?: number;
    dbase?: number;
    fixed?: ModbusMapEntry[];
    slots?: ModbusMapSlot[];
};

const inputClass = 'h-8';
const selectClass =
    'h-8 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';

// EWS manual CTRL levels (firmware EWS>n). 4/5 are intentionally omitted; 1–3 raise the alert
// with siren, 6–8 raise the same alert levels without the siren.
const EWS_CTRL_LEVELS: { value: number; label: string }[] = [
    { value: 0, label: 'NORMAL' },
    { value: 1, label: 'ALERT 1' },
    { value: 2, label: 'ALERT 2' },
    { value: 3, label: 'ALERT 3' },
    { value: 6, label: 'ALERT 1 WITHOUT SIRINE' },
    { value: 7, label: 'ALERT 2 WITHOUT SIRINE' },
    { value: 8, label: 'ALERT 3 WITHOUT SIRINE' },
];

function normalizeEwsOutMode(value: unknown): EwsOutMode {
    return value === 'ONLINE' || value === 'BOTH' ? value : 'MODULE';
}

// Output destination picker, rendered icon-only next to the enable toggle. AudioLines = sound
// leaving the sirine on RS232, Network = the alarm leaving over MQTT. Both are built from strokes
// of similar weight, so neither dominates when they sit side by side in the BOTH button — and both
// keep their silhouette at 14px, where denser icons turn to mush. Icon-only leaves no room for a
// label, so every button repeats its meaning in `title` + `aria-label`: that is the only place the
// picture is explained.
const EWS_OUT_OPTIONS: {
    value: EwsOutMode;
    icons: (typeof AudioLines)[];
    hint: string;
}[] = [
    {
        value: 'MODULE',
        icons: [AudioLines],
        hint: 'MODULE — level siaga hanya ke modul sirine RS232',
    },
    {
        value: 'ONLINE',
        icons: [Network],
        hint: 'ONLINE — level siaga hanya ke MQTT, tidak ada sirine di lapangan',
    },
    {
        value: 'BOTH',
        icons: [AudioLines, Network],
        hint: 'BOTH — level siaga ke modul sirine RS232 dan MQTT',
    },
];

// ONLINE / BOTH output is only offered from this firmware onwards. Below it the EWS panel behaves
// exactly as it did before the feature existed: the alert level goes to the physical RS232 module
// and nowhere else.
const EWS_OUT_MIN_FIRMWARE = [2, 1, 3];

// LEO_SEND v2 adds `pack` / `roll` (2 records per 50-byte Iridium credit) and lifts the schedule cap
// from 8 to 16. Firmware v1 rejects those fields, so the card only offers them once the device
// reports a version that has them.
//
// FALLBACK ONLY. The primary signal is feature detection: a device that returns `pack`/`roll` in its
// LEO_SEND GET demonstrably supports them, which is more reliable than a version table — real units
// were found reporting pack/roll while the plan document still listed v2 as unimplemented.
//
// This constant only matters before any GET has run on a device with no stored config. It is set
// unreachably high so that case falls back to v1, which is the safe default. Set it to the real
// version if one is ever published; nothing else needs editing.
const LEO_SEND_V2_MIN_FIRMWARE = [99, 0, 0];

// The editor always offers the v2 cap. v1 firmware stops at 8 and says so itself (TOO_MANY_TIMES
// carries its own max), so the limit is enforced by the device rather than guessed at here.
const LEO_SEND_MAX_TIMES_V2 = 16;

// The Iridium plan allows 8 transmissions per day. More than this is not an error — the device will
// still send — but it costs credits beyond the subscription, so the card warns instead of blocking.
const LEO_SEND_DAILY_CREDIT_BUDGET = 8;

// Firmware strings arrive in a few shapes ("BL110-v2.1.3", "BL110 v2.1.3", "v2.1.3"), so pull the
// first dotted number out rather than parsing the whole label. A missing patch part reads as 0.
function parseFirmwareVersion(value: string | null): number[] | null {
    const match = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(value ?? '');
    return match
        ? [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)]
        : null;
}

// Unknown or unparseable version → treated as unsupported, so an unidentified logger falls back to
// the old module-only behaviour instead of being offered an output mode it may not honour.
function firmwareSupportsEwsOut(value: string | null): boolean {
    const parsed = parseFirmwareVersion(value);
    if (!parsed) return false;
    for (let i = 0; i < EWS_OUT_MIN_FIRMWARE.length; i++) {
        if (parsed[i] !== EWS_OUT_MIN_FIRMWARE[i])
            return parsed[i] > EWS_OUT_MIN_FIRMWARE[i];
    }
    return true;
}

// Unknown or unparseable version → unsupported, same stance as firmwareSupportsEwsOut().
function firmwareAtLeast(value: string | null, min: number[]): boolean {
    const parsed = parseFirmwareVersion(value);
    if (!parsed) return false;
    for (let i = 0; i < min.length; i++) {
        if (parsed[i] !== min[i]) return parsed[i] > min[i];
    }
    return true;
}

// ROUTER and SENT_60S / SENT_1S only exist from this firmware onwards. Older firmware has no
// handler for them, so the cards are hidden and the Device Configuration sync skips their GETs
// instead of spending a timeout on each.
const ROUTER_TELEMETRY_MIN_FIRMWARE = [2, 2, 3];

function firmwareSupportsRouterTelemetry(value: string | null): boolean {
    return firmwareAtLeast(value, ROUTER_TELEMETRY_MIN_FIRMWARE);
}

// GCM_AUTO (logger-side automatic gate/pump control) ships in the same firmware. Below it the
// Auto control card is not rendered at all. The F407 builds of 2.2.3+ still answer
// "not supported", which the card shows in place of its form.
const GCM_AUTO_MIN_FIRMWARE = [2, 2, 3];

function firmwareSupportsGcmAuto(value: string | null): boolean {
    return firmwareAtLeast(value, GCM_AUTO_MIN_FIRMWARE);
}

// Unknown or unparseable version → v1, matching firmwareSupportsEwsOut()'s stance: never offer a
// field the device may reject.
function firmwareSupportsLeoSendV2(value: string | null): boolean {
    const parsed = parseFirmwareVersion(value);
    if (!parsed) return false;
    for (let i = 0; i < LEO_SEND_V2_MIN_FIRMWARE.length; i++) {
        if (parsed[i] !== LEO_SEND_V2_MIN_FIRMWARE[i])
            return parsed[i] > LEO_SEND_V2_MIN_FIRMWARE[i];
    }
    return true;
}

// Transmissions per day implied by a schedule. Only pack:2 + roll:0 pairs records, halving sends;
// pack:2 + roll:1 sends at every scheduled time (each record twice, for loss tolerance), and pack:1
// sends one record per time — both cost one credit per scheduled time.
export function leoSendsPerDay(
    timesCount: number,
    pack: number,
    roll: number,
): number {
    if (pack === 2 && roll === 0) return Math.ceil(timesCount / 2);
    return timesCount;
}

// Spec §3.17.1 SLOT_TOTAL: 50 telemetry slots on BL1100, 16 elsewhere; the top 7 are diagnostic, so
// MAP_DATA names s1..s43 / s1..s9. Null for an unidentified board (nothing to check against).
// Mirror of BoardModel::slotLimits() — the server re-checks on preview/apply.
export function boardSlotLimits(logger: {
    model: string | null;
    connectionType: string | null;
    channelCount: number | null;
}): { variant: string; sensor: number; mapping: number } | null {
    const variant = inferBoardVariant(logger);
    if (variant === 'BL1100') return { variant, sensor: 50, mapping: 43 };
    if (variant === null) return null;
    return { variant, sensor: 16, mapping: 9 };
}

// Spec §3.2.9: digital channels 1–2 (BL11/BL110), 1–4 (BL1100).
function maxDigitalChannel(logger: ProtocolLogger): number {
    return inferBoardVariant(logger) === 'BL1100' ? 4 : 2;
}

function numberValue(value: string, fallback = 0): number {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : fallback;
}

function resultText(result: CommandResult): string {
    const value =
        result.data !== undefined ? result.data : (result.raw ?? result);
    return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

function CommandCard({
    title,
    description,
    icon: Icon,
    children,
    result,
    className,
}: {
    title: string;
    description?: string;
    icon: ComponentType<{ className?: string }>;
    children: ReactNode;
    result?: CommandResult | null;
    className?: string;
}) {
    return (
        <Card className={className}>
            <CardHeader className="space-y-1">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Icon className="size-4" />
                            {title}
                        </CardTitle>
                        {description && (
                            <CardDescription>{description}</CardDescription>
                        )}
                    </div>
                    {result && (
                        <Badge
                            variant="outline"
                            className={
                                result.success
                                    ? 'text-emerald-600'
                                    : 'text-red-600'
                            }
                        >
                            {result.success ? 'OK' : 'ERR'}
                        </Badge>
                    )}
                </div>
            </CardHeader>
            <CardContent className="space-y-4">
                {children}
                {result && (
                    <Textarea
                        className="min-h-28 font-mono text-xs"
                        value={resultText(result)}
                        readOnly
                    />
                )}
            </CardContent>
        </Card>
    );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="space-y-1.5">
            <Label className="text-xs">{label}</Label>
            {children}
        </div>
    );
}

// Supply-phase lamps for the gate status: R red, S yellow, T green, the letter inside the lamp
// (full class names so Tailwind keeps them). Dark text on yellow for contrast. A phase that is
// off is drawn as a grey outline with a muted letter.
const PHASE_LAMPS = [
    { label: 'R', on: 'bg-red-500 text-white' },
    { label: 'S', on: 'bg-yellow-400 text-yellow-950' },
    { label: 'T', on: 'bg-green-600 text-white' },
] as const;
const PHASE_LAMP_OFF = 'border bg-muted text-muted-foreground';

// Fault status as badges in the status row: "Normal" when the value is 0, otherwise one red
// badge per cause in place of a bare "Fault" (e.g. 64 → "Loop 4–20 mA putus").
function GcmFaultBadges({
    value,
    mode,
}: {
    value: number;
    mode: GcmFaultMode;
}) {
    const causes = decodeGcmFault(value, mode);
    if (causes.length === 0)
        return (
            <Badge variant="outline" className="text-emerald-600">
                Normal
            </Badge>
        );
    return (
        <>
            {causes.map((cause) => (
                <Badge
                    key={cause.bit}
                    variant="outline"
                    className="gap-1 border-red-500/40 text-red-600"
                    title={`Kode fault ${cause.bit}`}
                >
                    <TriangleAlert className="size-3" />
                    {cause.label}
                </Badge>
            ))}
        </>
    );
}

// Latched faults (travel timeout, macet) only clear on STOP, so say so under the status row.
function GcmFaultLatchedHint({
    value,
    mode,
}: {
    value: number;
    mode: GcmFaultMode;
}) {
    if (!decodeGcmFault(value, mode).some((cause) => cause.latched))
        return null;
    return (
        <p className="text-xs text-red-600">
            Fault terkunci — tekan Stop untuk mereset.
        </p>
    );
}

// One function of the selected GCM module (gate control, travel limits, mapping, …): title on
// the left, its read/status button on the right, body below. Every GCM sub-card follows this.
function GcmSubCard({
    title,
    icon: Icon,
    action,
    className,
    children,
}: {
    title: ReactNode;
    icon: ComponentType<{ className?: string }>;
    action?: ReactNode;
    className?: string;
    children: ReactNode;
}) {
    return (
        <div
            className={`min-w-0 space-y-3 rounded-lg border bg-background/40 p-3 ${className ?? ''}`}
        >
            <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                    <Icon className="size-4 text-muted-foreground" />
                    {title}
                </p>
                {action && (
                    <div className="flex items-center gap-1.5">{action}</div>
                )}
            </div>
            {children}
        </div>
    );
}

// Logic Output (digital mode 3): per-channel relay config + live ON/OFF control + delete.
// Config  → {"SENSORS":{"cmd":"SET","type":"DIGITAL","ch":N,"mode":3,"s":[name,default,failsafe]}}
// Control → {"SENSORS":{"cmd":"CTRL","type":"DIGITAL","ch":N,"state":0|1}}
// Delete  → {"SENSORS":{"cmd":"DEL","type":"DIGITAL","ch":N}}
// Rows come from the logger's sensors in the DB, which this card keeps current: after a SET or
// DEL the logger acknowledged, and after the Module card's Sync read SENSORS GET, the full list is
// mirrored with PUT /loggers/{id}/digital-outputs. ON/OFF/Hapus only show for channels the device
// has configured (else CTRL → "ERR not output").
type LogicOutDevice = {
    ch: number;
    name: string;
    value: number;
    defaultState?: number | null;
    failsafe?: number | null;
};
type LogicOutConfig = {
    ch: number;
    name: string;
    defaultState: number;
    failsafe: number;
};

// The mode-3 entries of a SENSORS GET reply: {"SENSORS":{"digital":[{"ch":1,"mode":3,
// "s":["LED1",0,0]}, …]}} (s may also be a list of rows). Null when the reply is not a sensor
// list at all, so a failed read never clears the panel.
function parseDigitalOutputs(reply: unknown): LogicOutConfig[] | null {
    const root =
        reply && typeof reply === 'object'
            ? ((reply as Record<string, unknown>).SENSORS ?? reply)
            : null;
    if (!root || typeof root !== 'object' || Array.isArray(root)) return null;
    const groups =
        (root as Record<string, unknown>).digital ??
        (root as Record<string, unknown>).DIGITAL ??
        [];
    if (!Array.isArray(groups)) return null;
    const outputs: LogicOutConfig[] = [];
    for (const group of groups) {
        if (!group || typeof group !== 'object') continue;
        const g = group as { ch?: unknown; mode?: unknown; s?: unknown };
        if (Number(g.mode) !== 3 || !Array.isArray(g.s)) continue;
        const row = (Array.isArray(g.s[0]) ? g.s[0] : g.s) as unknown[];
        outputs.push({
            ch: Number(g.ch) || 1,
            name: String(row[0] ?? `Relay${Number(g.ch) || 1}`),
            defaultState: Number(row[1]) === 1 ? 1 : 0,
            failsafe: Number(row[2]) === 1 ? 1 : 0,
        });
    }
    return outputs;
}

async function saveDigitalOutputs(
    loggerId: string,
    outputs: LogicOutConfig[],
): Promise<void> {
    const res = await putJson(`/loggers/${loggerId}/digital-outputs`, {
        outputs: outputs.map((o) => ({
            ch: o.ch,
            name: o.name,
            default_state: o.defaultState,
            failsafe: o.failsafe,
        })),
    });
    if (!res.ok) throw new Error(`Server merespons ${res.status}.`);
}
type LogicOutRow = {
    name: string;
    defaultState: number;
    failsafe: number;
    configured: boolean;
    active: boolean;
};

function LogicOutCard({
    maxChannels,
    devices,
    canSend,
    command,
    persist,
}: {
    maxChannels: number;
    devices: LogicOutDevice[];
    canSend: boolean;
    command: (module: string, payload: Payload) => Promise<CommandResult>;
    // Mirrors the configured channels into the DB after the logger acknowledged a change.
    persist: (outputs: LogicOutConfig[]) => Promise<void>;
}) {
    const [rows, setRows] = useState<LogicOutRow[]>(() =>
        Array.from({ length: maxChannels }, (_, i) => ({
            name: `Relay${i + 1}`,
            defaultState: 0,
            failsafe: 0,
            configured: false,
            active: false,
        })),
    );
    // Only the channel+action currently in flight spins — the other channels stay idle.
    const [busy, setBusy] = useState<{
        ch: number;
        action: 'set' | 'on' | 'off' | 'del';
    } | null>(null);

    // Hydrate channel name + status from the synced DB sensors. Keyed on content (not array
    // identity) so the page's periodic reload doesn't wipe in-progress edits when nothing changed.
    const devicesSig = useMemo(() => JSON.stringify(devices), [devices]);
    useEffect(() => {
        const list: LogicOutDevice[] = JSON.parse(devicesSig);
        setRows((cur) =>
            cur.map((row, i) => {
                const dev = list.find((d) => d.ch === i + 1);
                if (!dev) return { ...row, configured: false, active: false };
                return {
                    ...row,
                    name: dev.name || row.name,
                    defaultState:
                        dev.defaultState != null
                            ? Number(dev.defaultState)
                            : row.defaultState,
                    failsafe:
                        dev.failsafe != null
                            ? Number(dev.failsafe)
                            : row.failsafe,
                    configured: true,
                    active: Number(dev.value) === 1,
                };
            }),
        );
    }, [devicesSig]);

    function update(idx: number, patch: Partial<LogicOutRow>) {
        setRows((cur) =>
            cur.map((r, i) => (i === idx ? { ...r, ...patch } : r)),
        );
    }

    async function runCmd(
        ch: number,
        action: 'set' | 'on' | 'off' | 'del',
        payload: Payload,
        okTitle: string,
    ): Promise<boolean> {
        setBusy({ ch, action });
        try {
            const r = await command('SENSORS', payload);
            pushToast(
                r.success
                    ? { title: okTitle, variant: 'success' }
                    : {
                          title: `${okTitle} gagal`,
                          description: r.message,
                          variant: 'error',
                      },
            );
            return r.success;
        } catch (e) {
            pushToast({
                title: `${okTitle} gagal`,
                description: e instanceof Error ? e.message : undefined,
                variant: 'error',
            });
            return false;
        } finally {
            setBusy(null);
        }
    }

    async function save(idx: number) {
        const ch = idx + 1;
        const c = rows[idx];
        const ok = await runCmd(
            ch,
            'set',
            {
                SENSORS: {
                    cmd: 'SET',
                    type: 'DIGITAL',
                    ch,
                    mode: 3,
                    s: [c.name, c.defaultState, c.failsafe],
                },
            },
            `Channel ${ch} disimpan`,
        );
        if (ok) {
            update(idx, { configured: true });
            void mirror(
                rows.map((r, i) =>
                    i === idx ? { ...r, configured: true } : r,
                ),
            );
        }
    }

    // The logger already holds the change; a failed mirror only means a reload shows old values.
    async function mirror(next: LogicOutRow[]) {
        try {
            await persist(
                next.flatMap((r, i) =>
                    r.configured
                        ? [
                              {
                                  ch: i + 1,
                                  name: r.name,
                                  defaultState: r.defaultState,
                                  failsafe: r.failsafe,
                              },
                          ]
                        : [],
                ),
            );
        } catch (e) {
            pushToast({
                title: 'Digital Output belum tercatat di server',
                description: e instanceof Error ? e.message : undefined,
                variant: 'error',
            });
        }
    }

    async function control(idx: number, state: 0 | 1) {
        const ch = idx + 1;
        const ok = await runCmd(
            ch,
            state ? 'on' : 'off',
            { SENSORS: { cmd: 'CTRL', type: 'DIGITAL', ch, state } },
            `Channel ${ch} ${state ? 'ON' : 'OFF'}`,
        );
        if (ok) update(idx, { active: state === 1 });
    }

    async function remove(idx: number) {
        const ch = idx + 1;
        const ok = await runCmd(
            ch,
            'del',
            { SENSORS: { cmd: 'DEL', type: 'DIGITAL', ch } },
            `Channel ${ch} dihapus`,
        );
        if (ok) {
            update(idx, { configured: false, active: false });
            void mirror(
                rows.map((r, i) =>
                    i === idx ? { ...r, configured: false, active: false } : r,
                ),
            );
        }
    }

    return (
        <CommandCard title="Digital Output" icon={Power}>
            <div className="space-y-3">
                {rows.map((c, idx) => {
                    const ch = idx + 1;
                    const rowBusy = busy?.ch === ch ? busy.action : null;
                    return (
                        <div
                            key={ch}
                            className="space-y-2 rounded-md border p-3"
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-medium">
                                    Channel {ch}
                                </span>
                                {c.configured && (
                                    <Badge
                                        variant="outline"
                                        className={
                                            c.active
                                                ? 'text-emerald-600'
                                                : 'text-muted-foreground'
                                        }
                                    >
                                        {c.active ? 'Aktif' : 'Non Aktif'}
                                    </Badge>
                                )}
                            </div>
                            <div className="grid gap-2 sm:grid-cols-3">
                                <Field label="Nama">
                                    <Input
                                        className={inputClass}
                                        value={c.name}
                                        onChange={(e) =>
                                            update(idx, {
                                                name: e.target.value,
                                            })
                                        }
                                        placeholder="e.g. Relay1"
                                    />
                                </Field>
                                <Field label="Default State (boot)">
                                    <select
                                        className={selectClass}
                                        value={c.defaultState}
                                        onChange={(e) =>
                                            update(idx, {
                                                defaultState: Number(
                                                    e.target.value,
                                                ),
                                            })
                                        }
                                    >
                                        <option value={0}>OFF saat boot</option>
                                        <option value={1}>ON saat boot</option>
                                    </select>
                                </Field>
                                <Field label="Failsafe">
                                    <select
                                        className={selectClass}
                                        value={c.failsafe}
                                        onChange={(e) =>
                                            update(idx, {
                                                failsafe: Number(
                                                    e.target.value,
                                                ),
                                            })
                                        }
                                    >
                                        <option value={0}>
                                            Keep last state
                                        </option>
                                        <option value={1}>Force OFF</option>
                                    </select>
                                </Field>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={!canSend || rowBusy !== null}
                                    onClick={() => save(idx)}
                                >
                                    {rowBusy === 'set' ? (
                                        <Loader2 className="size-3.5 animate-spin" />
                                    ) : (
                                        <Send className="size-3.5" />
                                    )}{' '}
                                    Simpan
                                </Button>
                                {c.configured && (
                                    <>
                                        <span className="mx-1 h-5 w-px bg-border" />
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            disabled={
                                                !canSend || rowBusy !== null
                                            }
                                            onClick={() => control(idx, 1)}
                                        >
                                            {rowBusy === 'on' ? (
                                                <Loader2 className="size-3.5 animate-spin" />
                                            ) : null}{' '}
                                            ON
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            disabled={
                                                !canSend || rowBusy !== null
                                            }
                                            onClick={() => control(idx, 0)}
                                        >
                                            {rowBusy === 'off' ? (
                                                <Loader2 className="size-3.5 animate-spin" />
                                            ) : null}{' '}
                                            OFF
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            className="text-red-600 hover:text-red-600"
                                            disabled={
                                                !canSend || rowBusy !== null
                                            }
                                            onClick={() => remove(idx)}
                                        >
                                            {rowBusy === 'del' ? (
                                                <Loader2 className="size-3.5 animate-spin" />
                                            ) : (
                                                <Trash2 className="size-3.5" />
                                            )}{' '}
                                            Hapus
                                        </Button>
                                    </>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </CommandCard>
    );
}

function ButtonRow({ children }: { children: ReactNode }) {
    return <div className="flex flex-wrap gap-2">{children}</div>;
}

// Normalized MAP_DATA slot value: empty/placeholder → 'none' (the firmware's empty-slot sentinel).
function effSlotName(name: string): string {
    return name && name.trim() !== '' ? name.trim() : 'none';
}

// ── Sequential "sync" loading: each GET is sent one at a time and we wait for the reply
// before sending the next. The overlay mirrors the "Syncing Device Data" dialog: an overall
// progress bar plus per-step cards (icon box, label, active description + mini progress bar).
type SyncStepStatus = 'pending' | 'active' | 'done' | 'error';
type SyncStepIcon = ComponentType<{ className?: string }>;
type SyncStep = {
    label: string;
    description?: string;
    icon?: SyncStepIcon;
    status: SyncStepStatus;
};
type SyncState = { title: string; subtitle?: string; steps: SyncStep[] };

function SyncProgressOverlay({
    data,
    overallProgress,
    stepProgress,
    onCancel,
}: {
    data: SyncState;
    overallProgress: number;
    stepProgress: number;
    onCancel: () => void;
}) {
    const allSettled = data.steps.every(
        (s) => s.status === 'done' || s.status === 'error',
    );
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
            <div className="w-full max-w-lg animate-in rounded-xl border bg-background p-6 shadow-xl duration-200 zoom-in-95 fade-in">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <h2 className="text-base font-semibold">
                            {data.title}
                        </h2>
                        {data.subtitle && (
                            <p className="truncate text-sm text-muted-foreground">
                                {data.subtitle}
                            </p>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={onCancel}
                        className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
                    >
                        <X className="size-4" />
                    </button>
                </div>

                <div className="my-5 space-y-2">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>Overall Progress</span>
                        <span className="font-mono">
                            {Math.round(overallProgress)}%
                        </span>
                    </div>
                    <Progress
                        value={overallProgress}
                        className="h-2 [&>div]:bg-emerald-500 [&>div]:transition-all [&>div]:duration-200"
                    />
                </div>

                <div className="space-y-1">
                    {data.steps.map((step, i) => {
                        const isActive = step.status === 'active';
                        const isDone = step.status === 'done';
                        const isError = step.status === 'error';
                        const StepIcon = step.icon ?? Circle;
                        return (
                            <div
                                key={i}
                                className={`flex items-center gap-4 rounded-lg border px-4 py-3 transition-all duration-300 ${
                                    isActive
                                        ? 'border-emerald-500/40 bg-emerald-500/5 shadow-sm'
                                        : isDone
                                          ? 'border-emerald-500/20 bg-emerald-500/5'
                                          : isError
                                            ? 'border-red-500/30 bg-red-500/5'
                                            : 'border-transparent'
                                }`}
                            >
                                <div
                                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-all duration-300 ${
                                        isDone
                                            ? 'bg-emerald-500/20 text-emerald-500'
                                            : isActive
                                              ? 'bg-emerald-500/10 text-emerald-500'
                                              : isError
                                                ? 'bg-red-500/10 text-red-500'
                                                : 'bg-muted text-muted-foreground'
                                    }`}
                                >
                                    {isDone ? (
                                        <Check className="size-5 animate-in duration-300 fade-in zoom-in" />
                                    ) : isActive ? (
                                        <Loader2 className="size-5 animate-spin" />
                                    ) : isError ? (
                                        <CircleAlert className="size-5" />
                                    ) : (
                                        <StepIcon className="size-5" />
                                    )}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p
                                        className={`text-sm font-medium transition-colors duration-200 ${
                                            isDone
                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                : isActive
                                                  ? 'text-foreground'
                                                  : isError
                                                    ? 'text-red-600 dark:text-red-400'
                                                    : 'text-muted-foreground'
                                        }`}
                                    >
                                        {step.label}
                                    </p>
                                    {isActive && step.description && (
                                        <p className="mt-0.5 animate-in text-xs text-muted-foreground duration-200 fade-in slide-in-from-left-2">
                                            {step.description}
                                        </p>
                                    )}
                                    {isActive && (
                                        <div className="mt-2">
                                            <Progress
                                                value={stepProgress}
                                                className="h-1 [&>div]:bg-emerald-500 [&>div]:transition-all [&>div]:duration-100"
                                            />
                                        </div>
                                    )}
                                </div>
                                {isDone && (
                                    <CheckCircle2 className="size-4 shrink-0 animate-in text-emerald-500 duration-300 fade-in zoom-in" />
                                )}
                            </div>
                        );
                    })}
                </div>

                <div className="mt-5 flex justify-end">
                    <Button variant="outline" size="sm" onClick={onCancel}>
                        {allSettled ? 'Tutup' : 'Cancel'}
                    </Button>
                </div>
            </div>
        </div>
    );
}

export const ProtocolPanel = forwardRef<ProtocolPanelHandle, ProtocolPageProps>(
    function ProtocolPanel(
        {
            logger,
            tabs,
            extraTabs = [],
            readOnly = false,
            ioRow = false,
            mapOnly = false,
            ftpOnly = false,
            powerOnly = false,
            manualSync = false,
            transportMode = 'mqtt',
            commandTransport,
        },
        ref,
    ) {
        const shownTabs = tabs ?? ALL_PROTOCOL_TABS;
        const now = useMemo(() => new Date(), []);

        // Which Mode-tab panel this is, for hydrating/persisting its last-synced form state.
        // Device Configuration → ioRow; Module (EWS/GCM) → the tabbed panel without the other flags.
        const deviceId = logger.deviceIdentifier ?? '';
        const isModulePanel =
            !ioRow && !mapOnly && !ftpOnly && !powerOnly && tabs != null;
        // Read once at init so the useState defaults below can hydrate from the cache.
        const ioSnapshot = ioRow
            ? getCachedPanelState<IoSnapshot>(deviceId, 'io')
            : null;
        const moduleSnapshot = isModulePanel
            ? getCachedPanelState<ModuleSnapshot>(deviceId, 'module')
            : null;
        // Manual-sync I/O card with nothing read yet: start every field EMPTY instead of at a
        // plausible-looking default (ON, 192.168.1.100, browser clock). A default that looks
        // like a device value is worse than a blank — it reads as "24V is on" when in truth
        // nothing has been asked of the logger. Selects render a "—" placeholder while blank.
        const startBlank = ioRow && manualSync && !ioSnapshot?.synced;
        const blank = <T,>(value: T, empty: T): T =>
            startBlank ? empty : value;

        const [loading, setLoading] = useState<string | null>(null);
        // Has this device's I/O config been read at least once? Only gates the manual-sync
        // Device Configuration card (logger detail → Mode tab); the auto-pulling I/O tab is
        // unaffected. Hydrates from the snapshot so a tab switch does not re-lock the card.
        const [ioSynced, setIoSynced] = useState(ioSnapshot?.synced ?? false);
        const [responses, setResponses] = useState<
            Record<string, CommandResult | null>
        >({});
        const [activeTab, setActiveTab] = useState<string>(
            shownTabs[0] ?? 'system',
        );

        // Pre-filled on the station's clock, not the operator's: setting the RTC
        // of a Papua logger from a desk in Jakarta otherwise writes a time two
        // hours behind, and every reading that device sends inherits the error.
        const rtcOffset = logger.timezoneOffset ?? 7;
        const rtcNow = new Date(
            now.getTime() + (rtcOffset * 60 + now.getTimezoneOffset()) * 60_000,
        );
        const [rtc, setRtc] = useState(
            ioSnapshot?.rtc ??
                blank(
                    {
                        date: rtcNow.toISOString().slice(0, 10),
                        time: rtcNow.toISOString().slice(11, 19),
                        timezone: `+${rtcOffset}`,
                    },
                    { date: '', time: '', timezone: '' },
                ),
        );
        const [net, setNet] = useState(
            ioSnapshot?.net ??
                blank(
                    {
                        dhcp: '1',
                        ip: '192.168.1.100',
                        subnet: '255.255.255.0',
                        gateway: '192.168.1.1',
                        dns: '8.8.8.8',
                    },
                    { dhcp: '', ip: '', subnet: '', gateway: '', dns: '' },
                ),
        );
        const [simApn, setSimApn] = useState(
            ioSnapshot?.sim?.apn ?? blank('internet', ''),
        );
        // BL11 cellular radio-access preference: AUTO lets the modem pick; 2G/3G/4G force a generation.
        const [simNetmode, setSimNetmode] = useState(
            ioSnapshot?.sim?.netmode ?? blank('AUTO', ''),
        );
        // Live SIM status from the last GET ({"SIM":{status,csq,net,netmode,rat}}) — read-only readout.
        const [simInfo, setSimInfo] = useState<{
            status?: string;
            csq?: number;
            net?: number;
            rat?: string;
        } | null>(null);
        // BL11LEO Iridium schedule. `dry:1` builds the payload and dumps it to Serial 1 without
        // spending a credit — the only safe way to rehearse a schedule.
        //
        // Hydration order: the in-memory panel snapshot (survives a tab switch) → the copy the
        // server holds (survives a refresh) → empty. Without the server copy the card came back
        // blank after every reload even though the device clearly had a schedule, because
        // panelStateCache is a plain Map and this panel is manualSync (no auto-GET on mount).
        const leoStored = logger.leoSendConfig ?? null;
        const [leoSend, setLeoSend] = useState(
            ioSnapshot?.leoSend ??
                (leoStored
                    ? {
                          enabled: leoStored.enabled ? '1' : '0',
                          mode: leoStored.mode || 'NOW',
                          pack:
                              leoStored.pack != null
                                  ? String(leoStored.pack)
                                  : '1',
                          roll:
                              leoStored.roll != null
                                  ? String(leoStored.roll)
                                  : '0',
                          dry: leoStored.dry ? '1' : '0',
                      }
                    : {
                          enabled: '1',
                          mode: 'NOW',
                          pack: '1',
                          roll: '0',
                          dry: '0',
                      }),
        );
        const [leoTimes, setLeoTimes] = useState<string[]>(
            ioSnapshot?.leoTimes ?? leoStored?.times ?? [],
        );
        // The device announces v2 by returning pack/roll at all, so trust that over a version
        // constant — the version v2 landed in was never published, and a device that reports `pack`
        // demonstrably supports it. This is why the stored copy keeps "absent" as null.
        const [leoV2Detected, setLeoV2Detected] = useState(
            leoStored?.pack != null,
        );
        const [pumpState, setPumpState] = useState('1');
        // What the pump module last reported (GCM_PUMP GET): running state + fault bitmask.
        const [gcmPumpStatus, setGcmPumpStatus] = useState<{
            state: number;
            fault: number;
        } | null>(null);
        const [out24State, setOut24State] = useState(
            ioSnapshot?.out24 ?? blank('1', ''),
        );
        const [out12State, setOut12State] = useState(
            ioSnapshot?.out12 ?? blank('1', ''),
        );
        const [doorCloseState, setDoorCloseState] = useState(
            ioSnapshot?.doorClose ?? blank('1', ''),
        );
        const [alertState, setAlertState] = useState(
            ioSnapshot?.alert ?? blank('1', ''),
        );
        const [modbusTcp, setModbusTcp] = useState(
            ioSnapshot?.modbusTcp ??
                blank({ enable: '1', port: '502' }, { enable: '', port: '' }),
        );
        // Telemetry publish intervals: SENT_60S / SENT_1S, each just enable 1/0.
        const [telemetry, setTelemetry] = useState(
            ioSnapshot?.telemetry ??
                blank({ s60: '1', s1: '0' }, { s60: '', s1: '' }),
        );
        // STARLINK (BL-1): enable + which dish readings are collected, plus the last values read.
        const [starlink, setStarlink] = useState<StarlinkConfig>(
            ioSnapshot?.starlink ?? starlinkConfig(startBlank ? '' : '0'),
        );
        // ROUTER: cellular router polled over RS485 Modbus RTU for signal quality.
        const [router, setRouter] = useState<RouterConfig>(
            ioSnapshot?.router ?? routerDefaultConfig(blank('0', '')),
        );
        // Live signal values from the last ROUTER GET — read-only readout, not cached.
        const [routerReading, setRouterReading] =
            useState<RouterReading | null>(null);
        // MODBUSTCP GETMAP register-map viewer (popup, mirrors the FTP read flow).
        const [modbusMapOpen, setModbusMapOpen] = useState(false);
        const [modbusMapLoading, setModbusMapLoading] = useState(false);
        const [modbusMap, setModbusMap] = useState<ModbusMap | null>(null);
        const [modbusMapError, setModbusMapError] = useState<string | null>(
            null,
        );
        const [powerCal, setPowerCal] = useState({
            sensor: 'bat',
            vRef: '',
            iRef: '',
        });
        const [ftpLogFile, setFtpLogFile] = useState('20260502.txt');

        // ── Protocol v3 modules: GCM / GCM_PUMP / GCM_GATE / GCM_MAP ──
        const gcmModuleEmpty: GcmModule = { slave: '0', mode: '1', sn: '' };
        const [gcm, setGcm] = useState<{
            enable: string;
            id1: GcmModule;
            id2: GcmModule;
            id3: GcmModule;
            id4: GcmModule;
            id5: GcmModule;
        }>(
            moduleSnapshot?.gcm ?? {
                enable: '1',
                id1: { ...gcmModuleEmpty },
                id2: { ...gcmModuleEmpty },
                id3: { ...gcmModuleEmpty },
                id4: { ...gcmModuleEmpty },
                id5: { ...gcmModuleEmpty },
            },
        );
        // `gcm` above is the Binding Slave form (what the operator is editing). `gcmSaved` is the
        // binding the logger actually has — last read by GET, or confirmed by SET / RST. The
        // module picker and every per-module section follow `gcmSaved`, so a module chosen in
        // the form but not yet SET never shows controls for hardware the logger isn't bound to.
        const [gcmSaved, setGcmSaved] = useState<typeof gcm | null>(
            moduleSnapshot?.gcmSaved ?? null,
        );
        // True while a GCM SET is waiting for the logger to finish talking to the modules.
        const [gcmSetPending, setGcmSetPending] = useState(false);
        const [gcmPumpId, setGcmPumpId] = useState('1');
        const [gcmGateId, setGcmGateId] = useState('1');
        const [gcmGateTarget, setGcmGateTarget] = useState('0');
        // Live gate status from GCM_GATE GET: pos/run/full_close/full_open/fault.
        const [gcmGateStatus, setGcmGateStatus] =
            useState<GateLiveStatus | null>(null);
        // GCM_GATE_CAL: travel limits of the selected AWGC gate. The inputs are what the operator
        // wants to write ('' = leave unchanged); gcmGateCal is what the module last reported.
        const [gcmGateCalInput, setGcmGateCalInput] = useState({
            minClose: '',
            maxOpen: '',
        });
        const [gcmGateCal, setGcmGateCal] = useState<GateCalReading | null>(
            null,
        );
        // GCM_GATE_WARN (§4): EWS horn pre-warning before AWGC moves. Per-AWGC-module config + runtime.
        const [gcmWarnId, setGcmWarnId] = useState('1');
        const [gcmWarn, setGcmWarn] = useState({
            enable: '0',
            level: '1',
            clear_level: '0',
            on_sec: '15',
            off_sec: '5',
            repeat: '2',
            ews_fail: 'BLOCK',
        });
        // act = gerakan AWGC yang memicu pre-warning: [open, close, target, stop]. Default: stop OFF.
        const [gcmWarnAct, setGcmWarnAct] = useState<boolean[]>([
            true,
            true,
            true,
            false,
        ]);
        const [gcmWarnStatus, setGcmWarnStatus] = useState<{
            ews_ready: number;
            active: number;
            phase: string;
            cycle: number;
            remaining_sec: number;
            last_error: string;
        } | null>(null);
        // GCM_AUTO for the selected module. `gcmAuto` is the full reading (all pages merged) as
        // last returned by the logger; the form below is what the operator is editing.
        // gcmAutoUnsupported = the logger answered "not supported" (F407 build).
        const [gcmAuto, setGcmAuto] = useState<GcmAutoReading | null>(null);
        const [gcmAutoForm, setGcmAutoForm] = useState<GcmAutoSettings>({
            enable: false,
            source: '',
            hyst: '0',
            source2: '',
            hyst2: '0',
            holdSec: '60',
            gapSec: '300',
        });
        const [gcmAutoRules, setGcmAutoRules] = useState<GcmAutoRuleRow[]>([]);
        const [gcmAutoUnsupported, setGcmAutoUnsupported] = useState(false);
        const [gcmMapId, setGcmMapId] = useState(
            moduleSnapshot?.gcmMapId ?? '1',
        );
        // GCM_MAP is name-based like MAP_DATA: each register (16–20) maps to a sensor name. '-' = empty.
        const [gcmMapRows, setGcmMapRows] = useState<
            { reg: string; name: string }[]
        >(
            moduleSnapshot?.gcmMapRows ?? [
                { reg: '16', name: '-' },
                { reg: '17', name: '-' },
                { reg: '18', name: '-' },
                { reg: '19', name: '-' },
                { reg: '20', name: '-' },
            ],
        );
        // Animated error popup when a GCM-family read fails (e.g. Modbus read fail).
        const [gcmError, setGcmError] = useState<string | null>(null);
        // Popup warning when two GCM modules are bound to the same Modbus slave ID.
        const [bindingError, setBindingError] = useState<string | null>(null);

        // Styled confirmation popup (replaces the browser's native window.confirm) used by
        // every actionButton that passes a confirmMessage.
        const [confirmDialog, setConfirmDialog] = useState<{
            message: string;
            onConfirm: () => void;
        } | null>(null);

        // Sequential GET sync overlay (I/O on mount, GCM on tab-enter): one command at a time.
        const [syncState, setSyncState] = useState<SyncState | null>(null);
        // Animated mini-bar value (0..100) for the step currently in flight.
        const [syncProgress, setSyncProgress] = useState(0);
        // Set by the Cancel button to stop the runner from advancing to the next step.
        const syncCancelRef = useRef(false);

        // ── MAP_DATA: name-based telemetry/LCD/SD ordering (s1..s43; s44..s50 reserved) ──
        const MAP_SLOT_MAX = 43;
        const mappableSensors = useMemo(
            () =>
                logger.sensors.filter(
                    (sensor) => (sensor.name ?? '').trim() !== '',
                ),
            [logger.sensors],
        );
        // Digital Output relays as last read by the global "Sync from Device" (persisted to DB).
        // A digital output is connection_type 'digital' + mode 3 (same identity the CTRL endpoint
        // uses) — NOT the heuristic `type` field, which guessType never sets to 'digital-output'.
        // The Logic OUT tab hydrates each channel's name from here and shows Aktif/Non-Aktif from
        // the synced value (1 = ON, 0 = OFF) — so the Module sync never needs its own SENSORS GET.
        // Set by the Module Sync's SENSORS GET: what the logger holds right now.
        const [digitalRead, setDigitalRead] = useState<LogicOutConfig[] | null>(
            null,
        );
        const digitalOutputs = useMemo(() => {
            const list: LogicOutDevice[] = [];
            for (const s of logger.sensors) {
                if (
                    s.connectionType === 'digital' &&
                    Number(s.analogMode) === 3 &&
                    s.channel != null
                ) {
                    list.push({
                        ch: s.channel,
                        name: s.name,
                        value: Number(s.value ?? 0),
                        defaultState: s.defaultState ?? null,
                        failsafe: s.failsafe ?? null,
                    });
                }
            }
            if (!digitalRead) return list;
            return digitalRead.map((o) => ({
                ...o,
                value: list.find((d) => d.ch === o.ch)?.value ?? 0,
            }));
        }, [logger.sensors, digitalRead]);
        const persistDigitalOutputs = useCallback(
            (outputs: LogicOutConfig[]) =>
                saveDigitalOutputs(logger.id, outputs),
            [logger.id],
        );
        // Current device mapping (slot -> sensor name) shown to the user; sourced from MAP_DATA GET.
        // A row with name === '' is an unsaved placeholder waiting for the user to pick a sensor.
        const [mapSlots, setMapSlots] = useState<
            { slot: number; name: string }[]
        >([]);
        // Baseline = the mapping as last loaded/saved on the device; used to send only what changed.
        const [mapBaseline, setMapBaseline] = useState<
            { slot: number; name: string }[]
        >([]);
        const [mapStatus, setMapStatus] = useState<{
            ok: boolean;
            msg: string;
        } | null>(null);
        const [mapReadState, setMapReadState] = useState<
            'idle' | 'loading' | 'loaded' | 'error'
        >('idle');
        const [mapBusy, setMapBusy] = useState<
            'read' | 'write' | 'auto' | 'clear' | null
        >(null);
        const mapAutoLoadAttemptRef = useRef<string | null>(null);
        // Available sensor names for the picker only (NOT shown as a list), from SENSORS GET_NAME.
        const [deviceSensors, setDeviceSensors] = useState<
            { nama: string; nilai: number | null; satuan: string }[] | null
        >(null);

        type EwsRuleRow = { min: string; max: string; level: string };
        // null until a GET has actually been read back — deliberately NOT false.
        //
        // This switch reports whether a physical sirine is armed in the field. Defaulting it to
        // "off" would state that as fact before the logger was ever asked, and a technician
        // reading "off" on an EWS that is really running (or pressing the switch to "turn it on"
        // and thereby turning it off) is a failure with consequences outdoors. Unknown is shown
        // as unknown until the device says otherwise.
        const [ewsEnable, setEwsEnable] = useState<boolean | null>(
            moduleSnapshot?.ewsEnable ?? null,
        );
        // Target state of an enable/disable SET still awaiting the device's verdict (null = idle).
        // Kept separate from `loading` because that flag covers every EWS command, and only the
        // toggle needs to hold its own position until the device answers.
        const [ewsEnablePending, setEwsEnablePending] = useState<
            boolean | null
        >(null);
        const [ewsMode, setEwsMode] = useState<'MANUAL' | 'AUTO'>(
            moduleSnapshot?.ewsMode ?? 'MANUAL',
        );
        // AUTO source is now just a sensor name (same pool as GCM map / Data Mapping / Calibration).
        const [ewsSourceName, setEwsSourceName] = useState(
            moduleSnapshot?.ewsSourceName ?? '',
        );
        const [ewsRules, setEwsRules] = useState<EwsRuleRow[]>(
            moduleSnapshot?.ewsRules ?? [
                { min: '0', max: '10', level: '0' },
                { min: '10', max: '70', level: '1' },
                { min: '70', max: '90', level: '2' },
                { min: '90', max: '9999', level: '3' },
            ],
        );
        const [ewsManualLevel, setEwsManualLevel] = useState('0');
        // RS232 channel the EWS module is wired to (1 or 2). Sent together with enable on SET.
        const [ewsCh, setEwsCh] = useState(moduleSnapshot?.ewsCh ?? '1');
        const [ewsOutMode, setEwsOutMode] = useState<EwsOutMode>(
            moduleSnapshot?.ewsOutMode ?? 'MODULE',
        );
        const [ewsOutSupported, setEwsOutSupported] = useState(
            moduleSnapshot?.ewsOutSupported ?? false,
        );

        const canSend =
            !readOnly &&
            (transportMode === 'serial'
                ? Boolean(commandTransport)
                : Boolean(logger.deviceIdentifier));
        const variant = inferBoardVariant(logger);
        // Mutually exclusive by construction: inferBoardVariant() tests LEO first, so a satellite
        // board never reads as cellular.
        const isSatelliteBoard = variant === 'BL11LEO';
        const isCellularBoard = variant === 'BL11';
        const isEthernetBoard = variant === 'BL110' || variant === 'BL1100';
        // BL-1 only has INFO, NET, RTC, SENSORS, MAP_DATA, SENT_60S/1S, POWER, RESEND, FTP, OTA,
        // BT and REBOOT: no Power Output / Sensor Door / Alert, Modbus TCP, Router, SIM or Module.
        const isBl1Board = variant === 'BL1';
        const routerTelemetrySupported = firmwareSupportsRouterTelemetry(
            logger.firmwareVersion,
        );
        // Telemetry (SENT_60S / SENT_1S) exists on BL-1 from the start, whatever firmware it reports.
        const telemetrySupported = routerTelemetrySupported || isBl1Board;
        // BL11 (cellular) has no external router to poll: its own modem is read through SIM, so the
        // Router card and its ROUTER GET are hidden there.
        const routerSupported =
            routerTelemetrySupported && !isCellularBoard && !isBl1Board;
        const gcmAutoSupported = firmwareSupportsGcmAuto(
            logger.firmwareVersion,
        );

        const leoV2 =
            leoV2Detected || firmwareSupportsLeoSendV2(logger.firmwareVersion);
        // Always the v2 cap. The schedule limit is not gated on feature detection the way pack/roll
        // are: firmware validates the count itself and answers TOO_MANY_TIMES with its own max, so a
        // v1 board fails visibly and recoverably. Capping the editor at 8 instead meant an operator
        // on v2 firmware silently could not reach 16 until they happened to press Sync — the limit
        // looked like a product decision rather than a stale reading.
        const leoMaxTimes = LEO_SEND_MAX_TIMES_V2;
        // On v1 firmware pack/roll do not exist, so the projection must ignore whatever is in state.
        const leoPack = leoV2 ? numberValue(leoSend.pack, 1) : 1;
        const leoRoll = leoV2 ? numberValue(leoSend.roll, 0) : 0;
        const leoSends = leoSendsPerDay(leoTimes.length, leoPack, leoRoll);
        // The card always writes dry:0, so the projection is the real bill — never zeroed out. This
        // is separate from what the device currently reports; see leoDeviceInDryMode.
        const leoCredits = leoSends;
        const leoOverBudget = leoCredits > LEO_SEND_DAILY_CREDIT_BUDGET;
        // Read back from the last GET only, to warn that a bench session left the unit in dry mode.
        const leoDeviceInDryMode = numberValue(leoSend.dry, 0) === 1;
        // GCM master switch as the logger reports it (not the unsaved form).
        const gcmEnabled = numberValue(gcmSaved?.enable ?? '0') === 1;
        const gcmWarnEnabled = numberValue(gcmWarn.enable) === 1;
        // Two independent signals must agree before the output selector appears: the firmware is
        // at least v2.1.3, and the device itself reported `out` in its GET reply. Either one
        // missing → the panel keeps the pre-feature module-only behaviour.
        const ewsOutFirmwareOk = firmwareSupportsEwsOut(logger.firmwareVersion);
        const ewsOutAvailable = ewsOutSupported && ewsOutFirmwareOk;
        // The device reports an online output mode we're not allowed to drive from here — worth
        // saying out loud, otherwise the hidden selector looks like the mode simply isn't set.
        const ewsOutVersionMismatch =
            ewsOutSupported && !ewsOutFirmwareOk && ewsOutMode !== 'MODULE';
        const ewsUsesModule = !ewsOutAvailable || ewsOutMode !== 'ONLINE';

        // Modules the logger is actually bound to (`gcmSaved`, not the form). Only these get the
        // module picker and their Gate / Pump / Mapping / Pre-warning / Auto sections.
        const boundGcmModules = useMemo(
            () =>
                gcmSaved
                    ? ([1, 2, 3, 4, 5] as const).filter(
                          (n) => numberValue(gcmSaved[`id${n}`].slave) > 0,
                      )
                    : [],
            [gcmSaved],
        );
        const pumpModules = useMemo(
            () =>
                boundGcmModules.filter(
                    (n) => numberValue(gcmSaved?.[`id${n}`].mode ?? '1') === 2,
                ),
            [gcmSaved, boundGcmModules],
        );
        const gateModules = useMemo(
            () =>
                boundGcmModules.filter(
                    (n) => numberValue(gcmSaved?.[`id${n}`].mode ?? '1') === 1,
                ),
            [gcmSaved, boundGcmModules],
        );

        type GcmState = typeof gcm;
        type GcmKey = 'id1' | 'id2' | 'id3' | 'id4' | 'id5';

        // Two bound modules must not share a Modbus slave ID. Returns a warning message or null.
        function duplicateSlaveMessage(state: GcmState): string | null {
            const seen = new Map<number, number[]>();
            ([1, 2, 3, 4, 5] as const).forEach((n) => {
                const slave = numberValue(state[`id${n}` as GcmKey].slave);
                if (slave > 0) {
                    const arr = seen.get(slave) ?? [];
                    arr.push(n);
                    seen.set(slave, arr);
                }
            });
            for (const [slave, mods] of seen) {
                if (mods.length > 1) {
                    return `Slave ID ${slave} is used by ${mods.map((n) => `GCM${n}`).join(' & ')}. Each GCM must have a unique slave ID.`;
                }
            }
            return null;
        }

        // Update one GCM module and immediately warn (popup) if the change collides with another's slave ID.
        function updateGcmModule(key: GcmKey, mod: GcmModule) {
            const next = { ...gcm, [key]: mod };
            setGcm(next);
            const dup = duplicateSlaveMessage(next);
            if (dup) setBindingError(dup);
        }

        // One module picker drives every per-module section: gcmMapId is the selected module (any
        // bound one), and the gate / pre-warning / pump ids follow it whenever it is of that mode.
        // Snap to the first bound module after a binding change drops the selected one.
        useEffect(() => {
            const mapIds = boundGcmModules.map((n) => String(n));
            if (mapIds.length > 0 && !mapIds.includes(gcmMapId)) {
                setGcmMapId(mapIds[0]);
                return;
            }

            const pumpIds = pumpModules.map((n) => String(n));
            const gateIds = gateModules.map((n) => String(n));
            if (pumpIds.includes(gcmMapId) && gcmPumpId !== gcmMapId)
                setGcmPumpId(gcmMapId);
            if (gateIds.includes(gcmMapId) && gcmGateId !== gcmMapId)
                setGcmGateId(gcmMapId);
            // GCM_GATE_WARN hanya untuk modul AWGC (sama pool dengan gate).
            if (gateIds.includes(gcmMapId) && gcmWarnId !== gcmMapId)
                setGcmWarnId(gcmMapId);
        }, [
            boundGcmModules,
            pumpModules,
            gateModules,
            gcmMapId,
            gcmPumpId,
            gcmGateId,
            gcmWarnId,
        ]);

        // I/O row only auto-pulls on mount when NOT in manual-sync mode. On the logger detail page
        // (manualSync) the read is triggered by the I/O card's Sync button instead.
        useEffect(() => {
            if (ioRow && !manualSync && logger.deviceIdentifier) loadIo();
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [ioRow]);

        // Hydrate from the shared cache WITHOUT querying the device, and re-hydrate whenever the cache
        // changes — so a sync triggered from ANY tab updates this panel live, even while it's on screen
        // (fixes: Data Mapping not refreshing when you sync while already on the Sensors tab).
        useEffect(() => {
            const deviceId = logger.deviceIdentifier;
            if (!deviceId) return;
            const hydrate = () => {
                const names = getCachedSensorNames(deviceId);
                if (names) setDeviceSensors(names);
                if (mapOnly) {
                    const slots = getCachedMapSlots(deviceId);
                    if (slots !== null) {
                        setMapSlots(slots);
                        setMapBaseline(slots.map((s) => ({ ...s })));
                        setMapReadState('loaded');
                    }
                }
            };
            hydrate();
            return subscribeDeviceCache(hydrate);
        }, [logger.deviceIdentifier, mapOnly]);

        useEffect(() => {
            if (!mapOnly) return;
            const deviceId = logger.deviceIdentifier;
            if (!deviceId || !canSend) return;
            if (getCachedMapSlots(deviceId) !== null) return;
            if (mapAutoLoadAttemptRef.current === deviceId) return;

            let cancelled = false;
            mapAutoLoadAttemptRef.current = deviceId;
            setMapReadState('loading');
            setMapStatus(null);
            setMapBusy('read');

            Promise.all([readMapSlots(deviceId), readSensorNames(deviceId)])
                .then(([slots, names]) => {
                    if (cancelled) return;
                    if (names) setDeviceSensors(names);
                    if (slots !== null) {
                        setMapSlots(slots);
                        setMapBaseline(slots.map((entry) => ({ ...entry })));
                        setMapReadState('loaded');
                    } else {
                        setMapReadState('error');
                        setMapStatus({
                            ok: false,
                            msg: 'Mapping tidak dapat dimuat dari perangkat.',
                        });
                    }
                })
                .catch((error) => {
                    if (cancelled) return;
                    setMapReadState('error');
                    setMapStatus({
                        ok: false,
                        msg:
                            error instanceof Error
                                ? error.message
                                : 'Mapping tidak dapat dimuat dari perangkat.',
                    });
                })
                .finally(() => {
                    if (cancelled) return;
                    setMapBusy((current) =>
                        current === 'read' ? null : current,
                    );
                });

            return () => {
                cancelled = true;
            };
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [
            canSend,
            commandTransport,
            logger.deviceIdentifier,
            mapOnly,
            transportMode,
        ]);

        const powerCalSensors = isEthernetBoard
            ? ['bat', 'out5', 'out12', 'out24']
            : ['bat'];
        // Picker pool prefers live device names; falls back to DB names when device not yet synced.
        const sensorNamePool = deviceSensors
            ? deviceSensors.map((sensor) => sensor.nama)
            : mappableSensors.map((sensor) => sensor.name);

        async function runProtocolCommand(
            module: string,
            payload: Payload,
        ): Promise<CommandResult> {
            if (transportMode === 'serial') {
                if (!commandTransport) {
                    return {
                        success: false,
                        message: 'Dongle serial belum terhubung.',
                    };
                }
                return commandTransport(module, payload);
            }

            const response = await postJson('/api/mqtt/protocol/command', {
                id_logger: logger.deviceIdentifier,
                module,
                payload,
            });
            return (await response.json()) as CommandResult;
        }

        function normalizeDeviceSensorNames(
            value: JsonValue | undefined,
        ): { nama: string; nilai: number | null; satuan: string }[] | null {
            const root = value as { SENSORS?: unknown } | undefined;
            const list = root?.SENSORS;
            if (!Array.isArray(list)) return null;

            const sensors = list.flatMap((entry) => {
                if (!entry || typeof entry !== 'object') return [];
                const item = entry as Record<string, unknown>;
                const nama =
                    typeof item.nama === 'string' ? item.nama.trim() : '';
                if (!nama) return [];
                const nilai = Number(item.nilai);
                return [
                    {
                        nama,
                        nilai: Number.isFinite(nilai) ? nilai : null,
                        satuan:
                            typeof item.satuan === 'string' ? item.satuan : '',
                    },
                ];
            });

            return sensors.length > 0 ? sensors : null;
        }

        async function readSensorNames(
            deviceId: string,
            force = false,
        ): Promise<
            { nama: string; nilai: number | null; satuan: string }[] | null
        > {
            if (transportMode !== 'serial') {
                return fetchSensorNamesViaMqtt(deviceId, force);
            }

            if (!force) {
                const cached = getCachedSensorNames(deviceId);
                if (cached) return cached;
            }

            const result = await runProtocolCommand('SENSORS', {
                SENSORS: { cmd: 'GET_NAME' },
            });
            const names = normalizeDeviceSensorNames(result.data);
            if (result.success && names) {
                setCachedSensorNames(deviceId, names);
                return names;
            }

            return getCachedSensorNames(deviceId);
        }

        async function send(
            module: string,
            payload: Payload,
            key = module,
        ): Promise<CommandResult | null> {
            if (readOnly) {
                setResponses((current) => ({
                    ...current,
                    [key]: {
                        success: false,
                        message: 'Akses logger ini read-only.',
                    },
                }));
                return null;
            }

            if (transportMode !== 'serial' && !logger.deviceIdentifier) {
                setResponses((current) => ({
                    ...current,
                    [key]: {
                        success: false,
                        message: 'Logger belum punya device identifier.',
                    },
                }));
                return null;
            }

            setLoading(key);
            try {
                const data = await runProtocolCommand(module, payload);
                setResponses((current) => ({ ...current, [key]: data }));
                // Surface EWS/GCM control replies as a top-right toast (no-op for other modules).
                notifyModuleResponse(module, data.success, data.data);
                return data;
            } catch (error) {
                setResponses((current) => ({
                    ...current,
                    [key]: {
                        success: false,
                        message:
                            error instanceof Error
                                ? error.message
                                : 'Request gagal.',
                    },
                }));
                return null;
            } finally {
                setLoading(null);
            }
        }

        // Gate motor control (Open/Close/Stop). The device's first reply is just "Queued", and the
        // live OPENING/CLOSING status may or may not arrive via the pub push — so we toast the action
        // the operator triggered as soon as the command is accepted (dedupes with any later SSE event).
        function sendGcmGate(action: 'Open' | 'Close' | 'Stop', cmd: string) {
            const id = numberValue(gcmGateId);
            void send('GCM_GATE', { GCM_GATE: { cmd, id } }, 'GCM_GATE').then(
                (result) => {
                    if (!result) return;
                    pushToast(
                        result.success
                            ? {
                                  title: `GCM${id} Gate ${action}`,
                                  variant: 'success',
                              }
                            : {
                                  title: `GCM${id} Gate ${action} gagal`,
                                  description: result.message,
                                  variant: 'error',
                              },
                    );
                },
            );
        }

        // Tell the server which GCM units this logger now holds, so Production › Modul shows
        // them as Registered. The logger already saved the binding, so a failure here only warns.
        async function recordGcmBinding(binding: GcmBinding) {
            try {
                const res = await postJson(
                    `/loggers/${logger.id}/gcm-binding`,
                    { modules: gcmBoundModules(binding) },
                );
                if (!res.ok) throw new Error(`Server merespons ${res.status}.`);
            } catch (error) {
                pushToast({
                    title: 'Binding GCM belum tercatat di Production',
                    description:
                        error instanceof Error ? error.message : String(error),
                    variant: 'error',
                });
            }
        }

        // GCM SET: the logger contacts every bound module (slave + serial number) before it
        // answers, which takes a while — `gcmSetPending` keeps that wait visible. The reply has
        // no serial numbers, so the form keeps the ones it sent.
        async function sendGcmBinding() {
            const built = buildGcmSet(gcm);
            if (!built.ok) return localError('GCM', built.error);
            setGcmSetPending(true);
            const r = await send('GCM', built.payload, 'GCM');
            setGcmSetPending(false);
            if (!r) return;
            const inner = (
                r.data as { GCM?: Record<string, unknown> } | undefined
            )?.GCM;
            if (!r.success) {
                // Refused (e.g. serial-number auth failed): the logger keeps its old binding,
                // so `gcmSaved` — and with it the per-module sections — stays as it was.
                pushToast({
                    title: 'Binding GCM gagal disimpan',
                    description: r.message,
                    variant: 'error',
                });
                return;
            }
            const next = inner ? parseGcmBinding(inner, gcm) : gcm;
            setGcm(next);
            // Slots whose serial number the module did not confirm stay closed.
            const failed = inner ? gcmAuthFailures(inner, next) : [];
            const saved = withoutGcmSlots(next, failed);
            setGcmSaved(saved);
            void recordGcmBinding(saved);
            if (failed.length > 0) {
                pushToast({
                    title: 'Sebagian binding GCM gagal',
                    description: `Autentikasi SN gagal untuk ${failed.map((n) => `GCM${n}`).join(', ')}. Cek serial number dan slave ID modulnya.`,
                    variant: 'error',
                });
                return;
            }
            pushToast({ title: 'Binding GCM tersimpan', variant: 'success' });
        }

        // GCM RST: every slot back to [0,0] and GCM disabled.
        async function resetGcmBinding() {
            const r = await send('GCM', { GCM: { cmd: 'RST' } }, 'GCM');
            if (!r) return;
            if (!r.success) {
                pushToast({
                    title: 'Reset binding GCM gagal',
                    description: r.message,
                    variant: 'error',
                });
                return;
            }
            const inner = (
                r.data as { GCM?: Record<string, unknown> } | undefined
            )?.GCM;
            const reset = inner
                ? parseGcmBinding(inner)
                : {
                      enable: '0',
                      id1: { ...gcmModuleEmpty },
                      id2: { ...gcmModuleEmpty },
                      id3: { ...gcmModuleEmpty },
                      id4: { ...gcmModuleEmpty },
                      id5: { ...gcmModuleEmpty },
                  };
            setGcm(reset);
            setGcmSaved(reset);
            void recordGcmBinding(reset);
            setGcmGateStatus(null);
            setGcmPumpStatus(null);
            setGcmGateCal(null);
            clearGcmAuto();
            pushToast({ title: 'Binding GCM direset', variant: 'success' });
        }

        // SET target. The logger refuses a target outside the module's calibrated travel
        // ("target out of range", with the min_close/max_open it checked against), so it is
        // checked here first against the last limits read; a refusal that still happens (limits
        // changed on the module) is toasted with those limits, which also refresh the card.
        function sendGcmGateTarget(id: number) {
            const check = checkGateTarget(gcmGateTarget, gcmGateCal);
            if (!check.ok) return localError('GCM_GATE', check.error);
            void send(
                'GCM_GATE',
                { GCM_GATE: { cmd: 'SET', id, target: check.target } },
                'GCM_GATE',
            ).then((result) => {
                if (!result) return;
                if (result.success) {
                    pushToast({
                        title: `GCM${id} menuju posisi ${check.target}`,
                        variant: 'success',
                    });
                    return;
                }
                const inner = (
                    result.data as
                        | { GCM_GATE?: Record<string, unknown> }
                        | undefined
                )?.GCM_GATE;
                const cal = inner ? parseGateCal(inner) : null;
                if (cal) {
                    setGcmGateCal(cal);
                    setGcmGateCalInput((prev) =>
                        prev.minClose === '' && prev.maxOpen === ''
                            ? {
                                  minClose: String(cal.minClose),
                                  maxOpen: String(cal.maxOpen),
                              }
                            : prev,
                    );
                }
                pushToast({
                    title: `GCM${id} target ditolak`,
                    description: gateTargetRejectMessage(
                        result.message,
                        result.data,
                    ),
                    variant: 'error',
                });
            });
        }

        // Client-side validation failure — nothing was sent to the device.
        //
        // `responses` is only rendered for the modules that own a result panel (MODBUSTCP, FTP,
        // POWER), so for EWS/GCM this state alone is invisible: the operator would click Apply and
        // see literally nothing happen. Toast it as well, which is the channel this panel already
        // uses for EWS/GCM feedback.
        function localError(key: string, message: string) {
            setResponses((current) => ({
                ...current,
                [key]: { success: false, message },
            }));
            pushToast({ title: key, description: message, variant: 'error' });
        }

        // Entering a tab auto-pulls its current state from the device — but only when NOT in
        // manual-sync mode (the logger detail page reads via each card's Sync button instead).
        function handleTabChange(value: string) {
            setActiveTab(value);
            if (manualSync) return;
            if (value === 'map' && canSend && mapBusy === null) {
                loadMap();
            }
            if (value === 'gcm' && canSend && loading !== 'GCM') {
                loadGcmAll();
            }
            if (value === 'io' && canSend) {
                loadIo();
            }
        }

        async function gcmGet(
            module: string,
            payload: Payload,
        ): Promise<CommandResult> {
            if (!canSend) {
                throw new Error(
                    readOnly
                        ? 'Akses logger ini read-only.'
                        : 'Logger belum punya device identifier.',
                );
            }
            return runProtocolCommand(module, payload);
        }

        // The platform keeps a copy of the LEO schedule because the board is configured locally over
        // USB and nothing else records what it is running. Best-effort on purpose: if this fails the
        // device is still configured correctly, only our copy is stale — never fail the sync or the
        // SET over it.
        //
        // pack/roll are sent as null when the firmware did not report them (LEO_SEND v1). "No pack
        // field" and "pack is 1" are different facts; collapsing them would mislabel record times.
        async function persistLeoSendConfig(snapshot: {
            enabled: boolean;
            mode: string;
            pack: number | null;
            roll: number | null;
            dry: boolean | null;
            times: string[];
        }) {
            if (!logger.deviceIdentifier) return;
            try {
                await postJson('/api/serial/leo-send/import', {
                    id_logger: logger.deviceIdentifier,
                    ...snapshot,
                });
            } catch {
                /* noop — see above */
            }
        }

        // Open the register-map popup and pull it from the device with {"MODBUSTCP":{"cmd":"GETMAP"}}.
        // The firmware replies {"MODBUSTCP":{"status":"OK","sbase":..,"dbase":..,"slots":[…]}}.
        async function loadModbusMap() {
            if (!canSend) return;
            setModbusMapOpen(true);
            setModbusMapLoading(true);
            setModbusMapError(null);
            try {
                const res = await gcmGet('MODBUSTCP', {
                    MODBUSTCP: { cmd: 'GETMAP' },
                });
                const inner = (
                    res.data as { MODBUSTCP?: ModbusMap } | undefined
                )?.MODBUSTCP;
                if (
                    res.success &&
                    inner &&
                    (Array.isArray(inner.fixed) || Array.isArray(inner.slots))
                ) {
                    setModbusMap(inner);
                } else {
                    setModbusMap(null);
                    setModbusMapError(
                        res.message ??
                            'Gagal membaca register map dari device.',
                    );
                }
            } catch (error) {
                setModbusMap(null);
                setModbusMapError(
                    error instanceof Error ? error.message : 'Request gagal.',
                );
            } finally {
                setModbusMapLoading(false);
            }
        }

        function cancelSync() {
            syncCancelRef.current = true;
            setSyncState(null);
        }

        // Overall progress = completed steps + the in-flight step's animated fraction, over total.
        const syncOverall = (() => {
            if (!syncState) return 0;
            const total = syncState.steps.length || 1;
            const done = syncState.steps.filter(
                (s) => s.status === 'done' || s.status === 'error',
            ).length;
            const active = syncState.steps.some((s) => s.status === 'active');
            return Math.min(
                100,
                ((done + (active ? syncProgress / 100 : 0)) / total) * 100,
            );
        })();

        // Run GET steps strictly in sequence (send one, await its reply, then the next) while
        // surfacing live progress in the overlay. A step that throws is marked 'error' but the
        // sequence keeps going. The overlay auto-dismisses shortly after the last step settles.
        // Returns how the run ended so callers can tell "device answered" from "every step
        // failed / user cancelled" — the I/O card uses it to decide whether to unlock.
        async function runSyncSteps(
            title: string,
            subtitle: string,
            steps: {
                label: string;
                description?: string;
                icon?: SyncStepIcon;
                run: () => Promise<void>;
            }[],
        ): Promise<{ done: number; failed: number; cancelled: boolean }> {
            syncCancelRef.current = false;
            setSyncState({
                title,
                subtitle,
                steps: steps.map((s) => ({
                    label: s.label,
                    description: s.description,
                    icon: s.icon,
                    status: 'pending' as SyncStepStatus,
                })),
            });
            const mark = (index: number, status: SyncStepStatus) =>
                setSyncState((prev) =>
                    prev
                        ? {
                              ...prev,
                              steps: prev.steps.map((s, i) =>
                                  i === index ? { ...s, status } : s,
                              ),
                          }
                        : prev,
                );

            let done = 0;
            let failed = 0;
            for (let i = 0; i < steps.length; i += 1) {
                if (syncCancelRef.current)
                    return { done, failed, cancelled: true };
                mark(i, 'active');
                // Creep the active step's mini-bar toward ~90% while we await the device reply.
                setSyncProgress(8);
                const timer = setInterval(
                    () =>
                        setSyncProgress((p) =>
                            p < 90 ? p + Math.max(1, (90 - p) * 0.08) : p,
                        ),
                    120,
                );
                try {
                    await steps[i].run();
                    mark(i, 'done');
                    done += 1;
                } catch {
                    mark(i, 'error');
                    failed += 1;
                } finally {
                    clearInterval(timer);
                    setSyncProgress(100);
                }
            }
            if (syncCancelRef.current) return { done, failed, cancelled: true };
            // Hold the finished state briefly so the user sees the green checks, then dismiss.
            setTimeout(() => {
                if (!syncCancelRef.current) setSyncState(null);
            }, 1000);
            return { done, failed, cancelled: false };
        }

        // Pull the current I/O polarity/state from the device one command at a time, showing
        // sync progress in the overlay. Each step reflects the reply into its dropdown. On Ethernet
        // boards the Modbus TCP server state is read as a 4th step.
        async function loadIo() {
            if (!canSend) return;
            const steps: {
                label: string;
                description?: string;
                icon?: SyncStepIcon;
                run: () => Promise<void>;
            }[] = [
                {
                    // Power outputs: P_OUT GET → {"12":1,"24":1} (1 = on, 0 = off).
                    label: 'Power Output',
                    description: 'Membaca status output 24V & 12V…',
                    icon: Zap,
                    run: async () => {
                        const o = await gcmGet('P_OUT', {
                            P_OUT: { cmd: 'GET' },
                        });
                        const oInner = (
                            o.data as
                                | { P_OUT?: Record<string, number> }
                                | undefined
                        )?.P_OUT;
                        if (o.success && oInner) {
                            if (oInner['12'] !== undefined)
                                setOut12State(String(oInner['12']));
                            if (oInner['24'] !== undefined)
                                setOut24State(String(oInner['24']));
                        } else if (!o.success) {
                            throw new Error(o.message ?? 'P_OUT read failed.');
                        }
                    },
                },
                {
                    label: 'Sensor Pintu',
                    description: 'Membaca polaritas sensor pintu…',
                    icon: DoorOpen,
                    run: async () => {
                        const d = await gcmGet('SENS_DOOR', {
                            SENS_DOOR: { cmd: 'GET' },
                        });
                        const dInner = (
                            d.data as
                                | { SENS_DOOR?: Record<string, number> }
                                | undefined
                        )?.SENS_DOOR;
                        if (
                            d.success &&
                            dInner &&
                            dInner.close_st !== undefined
                        )
                            setDoorCloseState(String(dInner.close_st));
                        else if (!d.success)
                            throw new Error(
                                d.message ?? 'SENS_DOOR read failed.',
                            );
                    },
                },
                {
                    label: 'Buzzer Alert',
                    description: 'Membaca status buzzer global…',
                    icon: Bell,
                    run: async () => {
                        const a = await gcmGet('ALERT', {
                            ALERT: { cmd: 'GET' },
                        });
                        const aInner = (
                            a.data as
                                | { ALERT?: Record<string, number> }
                                | undefined
                        )?.ALERT;
                        if (a.success && aInner && aInner.state !== undefined)
                            setAlertState(String(aInner.state));
                        else if (!a.success)
                            throw new Error(a.message ?? 'ALERT read failed.');
                    },
                },
            ];

            if (isEthernetBoard || isBl1Board) {
                steps.push({
                    // MODBUSTCP GET → {"MODBUSTCP":{"enable":1,"port":502}}.
                    label: 'Modbus TCP',
                    description: 'Membaca status Modbus TCP server…',
                    icon: Server,
                    run: async () => {
                        const r = await gcmGet('MODBUSTCP', {
                            MODBUSTCP: { cmd: 'GET' },
                        });
                        const inner = (
                            r.data as
                                | {
                                      MODBUSTCP?: {
                                          enable?: number;
                                          port?: number;
                                      };
                                  }
                                | undefined
                        )?.MODBUSTCP;
                        if (r.success && inner) {
                            setModbusTcp((m) => ({
                                enable:
                                    inner.enable !== undefined
                                        ? String(inner.enable)
                                        : m.enable,
                                port:
                                    inner.port !== undefined
                                        ? String(inner.port)
                                        : m.port,
                            }));
                        } else if (!r.success) {
                            throw new Error(
                                r.message ?? 'MODBUSTCP read failed.',
                            );
                        }
                    },
                });
                steps.push({
                    // NET GET → {"NET":[use_dhcp, mac, ip, subnet, gateway, dns]}. 1=DHCP, 0=Static.
                    label: 'NET',
                    description: 'Membaca konfigurasi jaringan…',
                    icon: Network,
                    run: async () => {
                        const r = await gcmGet('NET', { NET: { cmd: 'GET' } });
                        const data = r.data as { NET?: unknown } | undefined;
                        const arr = (
                            Array.isArray(data?.NET)
                                ? data?.NET
                                : Array.isArray(r.data)
                                  ? r.data
                                  : undefined
                        ) as unknown[] | undefined;
                        if (r.success && arr && arr.length >= 1) {
                            setNet((prev) => ({
                                dhcp: Number(arr[0]) === 1 ? '1' : '0',
                                ip:
                                    typeof arr[2] === 'string'
                                        ? arr[2]
                                        : prev.ip,
                                subnet:
                                    typeof arr[3] === 'string'
                                        ? arr[3]
                                        : prev.subnet,
                                gateway:
                                    typeof arr[4] === 'string'
                                        ? arr[4]
                                        : prev.gateway,
                                dns:
                                    typeof arr[5] === 'string'
                                        ? arr[5]
                                        : prev.dns,
                            }));
                        } else if (!r.success) {
                            throw new Error(r.message ?? 'NET read failed.');
                        }
                    },
                });
            }

            if (isCellularBoard) {
                steps.push({
                    // SIM GET → {"SIM":{"status":"ON","csq":18,"net":1,"apn":"internet","netmode":"AUTO","rat":"LTE"}}.
                    label: 'SIM',
                    description: 'Membaca APN, koneksi & sinyal seluler…',
                    icon: Wifi,
                    run: async () => {
                        const r = await gcmGet('SIM', { SIM: { cmd: 'GET' } });
                        const inner = (
                            r.data as
                                | {
                                      SIM?: {
                                          status?: string;
                                          csq?: number;
                                          net?: number;
                                          apn?: string;
                                          netmode?: string;
                                          rat?: string;
                                      };
                                  }
                                | undefined
                        )?.SIM;
                        if (r.success && inner) {
                            if (typeof inner.apn === 'string' && inner.apn)
                                setSimApn(inner.apn);
                            if (
                                typeof inner.netmode === 'string' &&
                                inner.netmode
                            )
                                setSimNetmode(inner.netmode.toUpperCase());
                            setSimInfo({
                                status: inner.status,
                                csq: inner.csq,
                                net: inner.net,
                                rat: inner.rat,
                            });
                        } else if (!r.success) {
                            throw new Error(r.message ?? 'SIM read failed.');
                        }
                    },
                });
            }

            // BL11LEO reads its Iridium schedule where a cellular board reads SIM. Before the LEO
            // variant existed this board fell into the branch above and burned a 12 s timeout on a
            // SIM GET it can never answer.
            if (isSatelliteBoard) {
                steps.push({
                    // LEO_SEND GET → {"LEO_SEND":{"enabled":1,"mode":"NOW","pack":2,"roll":0,"count":2,
                    // "times":["12:00","18:00"]}}. `pack`/`roll` are absent on v1 firmware.
                    label: 'LEO_SEND',
                    description: 'Membaca jadwal kirim Iridium…',
                    icon: Satellite,
                    run: async () => {
                        const r = await gcmGet('LEO_SEND', {
                            LEO_SEND: { cmd: 'GET' },
                        });
                        const inner = (
                            r.data as
                                | {
                                      LEO_SEND?: {
                                          enabled?: number;
                                          mode?: string;
                                          pack?: number;
                                          roll?: number;
                                          dry?: number;
                                          times?: unknown;
                                      };
                                  }
                                | undefined
                        )?.LEO_SEND;
                        if (!r.success) {
                            throw new Error(
                                r.message ?? 'LEO_SEND read failed.',
                            );
                        }
                        if (!inner) return;

                        // Feature detection, not version detection — see leoV2Detected.
                        if (
                            inner.pack !== undefined ||
                            inner.roll !== undefined
                        )
                            setLeoV2Detected(true);

                        setLeoSend((previous) => ({
                            enabled:
                                inner.enabled !== undefined
                                    ? String(inner.enabled)
                                    : previous.enabled,
                            mode:
                                typeof inner.mode === 'string' && inner.mode
                                    ? inner.mode.toUpperCase()
                                    : previous.mode,
                            // Absent on v1 — keep what the form had rather than inventing a default.
                            pack:
                                inner.pack !== undefined
                                    ? String(inner.pack)
                                    : previous.pack,
                            roll:
                                inner.roll !== undefined
                                    ? String(inner.roll)
                                    : previous.roll,
                            dry:
                                inner.dry !== undefined
                                    ? String(inner.dry)
                                    : previous.dry,
                        }));

                        const times = Array.isArray(inner.times)
                            ? inner.times
                                  .filter(
                                      (t): t is string => typeof t === 'string',
                                  )
                                  .map((t) => t.slice(0, 5))
                            : null;
                        if (times) setLeoTimes(times);

                        // Snapshot straight from the device response, not from state — the setters
                        // above have not applied yet at this point.
                        await persistLeoSendConfig({
                            enabled:
                                numberValue(String(inner.enabled ?? 1), 1) ===
                                1,
                            mode:
                                typeof inner.mode === 'string' && inner.mode
                                    ? inner.mode.toUpperCase()
                                    : 'NOW',
                            pack: inner.pack ?? null,
                            roll: inner.roll ?? null,
                            dry:
                                inner.dry === undefined
                                    ? null
                                    : inner.dry === 1,
                            times: times ?? [],
                        });
                    },
                });
            }

            // Firmware < 2.2.3 has neither command — skip both reads rather than time out on them.
            if (telemetrySupported) {
                steps.push({
                    // SENT_60S GET → {"SENT_60S":{"enable":1}}, SENT_1S GET → {"SENT_1S":{"enable":1}}.
                    // One overlay row for both; a failure of one still applies the other.
                    label: 'Telemetry',
                    description: 'Membaca status telemetry 60 detik & 1 detik…',
                    icon: Timer,
                    run: async () => {
                        const errors: string[] = [];
                        for (const [module, field] of [
                            ['SENT_60S', 's60'],
                            ['SENT_1S', 's1'],
                        ] as const) {
                            const r = await gcmGet(module, {
                                [module]: { cmd: 'GET' },
                            });
                            const inner = (
                                r.data as
                                    | Record<string, { enable?: number }>
                                    | undefined
                            )?.[module];
                            if (r.success && inner?.enable !== undefined) {
                                const enable =
                                    Number(inner.enable) === 1 ? '1' : '0';
                                setTelemetry((prev) => ({
                                    ...prev,
                                    [field]: enable,
                                }));
                            } else if (!r.success) {
                                errors.push(
                                    r.message ?? `${module} read failed.`,
                                );
                            }
                        }
                        if (errors.length === 2) throw new Error(errors[0]);
                    },
                });
            }

            if (isBl1Board) {
                steps.push({
                    // STARLINK GET → enable + "nama":[status,nilai] for every dish reading.
                    label: 'Starlink',
                    description: 'Membaca pengaturan & data Starlink…',
                    icon: Satellite,
                    run: async () => {
                        const r = await gcmGet('STARLINK', {
                            STARLINK: { cmd: 'GET' },
                        });
                        if (!r.success)
                            throw new Error(
                                r.message ?? 'STARLINK read failed.',
                            );
                        const parsed = parseStarlinkGet(r.data);
                        if (parsed) setStarlink(parsed);
                    },
                });
            }

            if (routerSupported) {
                steps.push({
                    // ROUTER GET → config (slave/function/baudrate/format/pct_range/p) + live values.
                    label: 'Router',
                    description: 'Membaca konfigurasi & sinyal router (RS485)…',
                    icon: RouterIcon,
                    run: async () => {
                        const r = await gcmGet('ROUTER', {
                            ROUTER: { cmd: 'GET' },
                        });
                        if (!r.success)
                            throw new Error(r.message ?? 'ROUTER read failed.');
                        // The sync overlay blocks editing, so the form captured at sync start is current.
                        const parsed = parseRouterGet(r.data, router);
                        if (parsed) {
                            setRouter(parsed.config);
                            setRouterReading(parsed.reading);
                        }
                    },
                });
            }

            steps.push({
                // RTC GET → {"date":"YYYY-MM-DD","time":"HH:MM:SS","timezone":"7"} (with/without RTC wrapper).
                label: 'RTC',
                description: 'Membaca jam real-time…',
                icon: Clock,
                run: async () => {
                    const r = await gcmGet('RTC', { RTC: { command: 'GET' } });
                    const data = r.data as
                        | Record<string, JsonValue>
                        | undefined;
                    const inner = (
                        data &&
                        typeof data.RTC === 'object' &&
                        data.RTC !== null
                            ? data.RTC
                            : data
                    ) as
                        | {
                              date?: string;
                              time?: string;
                              timezone?: string | number;
                          }
                        | undefined;
                    if (r.success && inner) {
                        setRtc((prev) => ({
                            date:
                                typeof inner.date === 'string' && inner.date
                                    ? inner.date
                                    : prev.date,
                            time:
                                typeof inner.time === 'string' && inner.time
                                    ? inner.time
                                    : prev.time,
                            timezone:
                                inner.timezone !== undefined &&
                                inner.timezone !== null
                                    ? String(inner.timezone)
                                    : prev.timezone,
                        }));
                    } else if (!r.success) {
                        throw new Error(r.message ?? 'RTC read failed.');
                    }
                },
            });

            // The overlay shows a few grouped rows (like the Module sync) instead of one row per
            // GET. Each group still runs its reads one at a time; it is marked failed only when
            // every read in it failed, and partial failures are named in a toast afterwards.
            const syncGroups: {
                label: string;
                icon: SyncStepIcon;
                members: string[];
            }[] = [
                {
                    label: 'I/O',
                    icon: Zap,
                    members: ['Power Output', 'Sensor Pintu', 'Buzzer Alert'],
                },
                {
                    label: 'Jaringan',
                    icon: Network,
                    members: ['Modbus TCP', 'NET', 'SIM', 'LEO_SEND'],
                },
                {
                    label: 'Sistem',
                    icon: Clock,
                    members: ['Telemetry', 'Starlink', 'Router', 'RTC'],
                },
            ];
            const failedReads: string[] = [];
            const groupedSteps = syncGroups.flatMap((group) => {
                const members = steps.filter(
                    (s) =>
                        group.members.includes(s.label) &&
                        // BL-1 has no Power Output / Sensor Door / Alert / Modbus TCP.
                        !(
                            isBl1Board &&
                            BL1_UNSUPPORTED_STEPS.includes(s.label)
                        ),
                );
                if (members.length === 0) return [];
                return [
                    {
                        label: group.label,
                        description: `Membaca ${members.map((m) => m.label).join(', ')}…`,
                        icon: group.icon,
                        run: async () => {
                            let answered = 0;
                            for (const member of members) {
                                if (syncCancelRef.current) return;
                                try {
                                    await member.run();
                                    answered += 1;
                                } catch {
                                    failedReads.push(member.label);
                                }
                            }
                            if (answered === 0)
                                throw new Error(`${group.label} gagal dibaca.`);
                        },
                    },
                ];
            });
            // A step no group lists still runs, as its own row, rather than being dropped.
            const grouped = new Set(syncGroups.flatMap((g) => g.members));
            const ungroupedSteps = steps.filter((s) => !grouped.has(s.label));

            const outcome = await runSyncSteps(
                'Sinkronisasi Device Configuration',
                `Mengambil status terbaru dari ${logger.deviceIdentifier}…`,
                [...groupedSteps, ...ungroupedSteps],
            );
            // Unlock only when the device actually answered something. A fully failed or
            // cancelled sync leaves the card locked so the shown values stay trustworthy.
            if (!outcome.cancelled && outcome.done > 0) setIoSynced(true);
            if (!outcome.cancelled && failedReads.length > 0)
                pushToast({
                    title: 'Sebagian konfigurasi gagal dibaca',
                    description: failedReads.join(', '),
                    variant: 'error',
                });
        }

        // Two read steps sharing a `bound` list and the master `enabled` flag (both filled by step
        // 1, read by step 2) and an `errBox` that captures the first failure. Reused by the
        // GCM-only sync and the combined Module sync (EWS + GCM).
        function gcmSyncSteps(
            bound: { n: number; slave: number; mode: number }[],
            errBox: { msg: string | null },
            ctx: { enabled: boolean } = { enabled: false },
        ): {
            label: string;
            description?: string;
            icon?: SyncStepIcon;
            run: () => Promise<void>;
        }[] {
            return [
                {
                    label: 'Binding Modul',
                    description: 'Membaca binding slave tiap modul…',
                    icon: Layers,
                    run: async () => {
                        const g = await gcmGet('GCM', { GCM: { cmd: 'GET' } });
                        const gInner = (
                            g.data as
                                | { GCM?: Record<string, unknown> }
                                | undefined
                        )?.GCM;
                        if (g.success && gInner) {
                            // GET answers [slave, mode, sn] per slot (see gcm-binding.ts).
                            const parsed = parseGcmBinding(gInner);
                            setGcm(parsed);
                            // What GET reports is what the logger has — the panels follow it.
                            setGcmSaved(parsed);
                            ctx.enabled = Number(gInner.enable) === 1;
                            ([1, 2, 3, 4, 5] as const).forEach((n) => {
                                const mod =
                                    parsed[
                                        `id${n}` as
                                            | 'id1'
                                            | 'id2'
                                            | 'id3'
                                            | 'id4'
                                            | 'id5'
                                    ];
                                const slave = numberValue(mod.slave);
                                if (slave > 0)
                                    bound.push({
                                        n,
                                        slave,
                                        mode: numberValue(mod.mode),
                                    });
                            });
                        } else if (!g.success) {
                            errBox.msg =
                                errBox.msg ?? g.message ?? 'GCM read failed.';
                            throw new Error(errBox.msg);
                        }
                    },
                },
                {
                    label: 'Detail Modul',
                    description:
                        'Membaca mapping, status, batas bukaan & Auto modul…',
                    icon: ListOrdered,
                    run: async () => {
                        // Only while GCM is enabled and a module is bound — with GCM off the
                        // firmware answers every per-module command "disabled" anyway.
                        if (!ctx.enabled) return;
                        const target =
                            bound.find(
                                (b) =>
                                    b.n === numberValue(gcmSelectedRef.current),
                            ) ?? bound[0];
                        if (!target) return;
                        focusGcmModule(target.n);
                        await loadGcmModuleDetails(target.n, target.mode);
                    },
                },
            ];
        }

        // GCM-only sync — sequential GET of the GCM family with the progress overlay.
        async function loadGcmAll() {
            if (!canSend) return;
            setLoading('GCM');
            setGcmError(null);
            const bound: { n: number; slave: number; mode: number }[] = [];
            const errBox = { msg: null as string | null };
            await runSyncSteps(
                'Sinkronisasi GCM',
                `Mengambil data terbaru dari ${logger.deviceIdentifier}…`,
                gcmSyncSteps(bound, errBox),
            );
            setLoading(null);
            if (errBox.msg) setGcmError(errBox.msg);
        }

        // Combined Module sync (the Module card's Sync button). The overlay shows just two rows:
        //   "Module"       → EWS read + GCM slave binding (the two GETs folded into one step)
        //   "Detail Modul" → the selected module's mapping, gate/pump status, travel limits and
        //                    Auto config — skipped when GCM is disabled or nothing is bound
        // Logic Output is intentionally NOT read here — its config/status comes from the global
        // "Sync from Device" (synced DB sensors), so the Module sync never touches SENSORS.
        async function loadModule() {
            if (!canSend) return;
            setLoading('GCM');
            setGcmError(null);
            const bound: { n: number; slave: number; mode: number }[] = [];
            const errBox = { msg: null as string | null };
            const [bindingStep, mappingStep] = gcmSyncSteps(bound, errBox, {
                enabled: false,
            });

            const moduleStep = {
                label: 'Module',
                description: 'Membaca EWS & binding modul…',
                icon: Cpu,
                run: async () => {
                    // EWS is best-effort here: a read failure must not block the GCM binding read.
                    try {
                        const e = await gcmGet('EWS', { EWS: { cmd: 'GET' } });
                        setResponses((current) => ({ ...current, EWS: e }));
                        const inner = (
                            e.data as
                                | {
                                      EWS?: {
                                          enable?: number;
                                          mode?: string;
                                          out?: unknown;
                                          source?: string;
                                          ch?: number;
                                          rules?: {
                                              min: number;
                                              max: number;
                                              level: number;
                                          }[];
                                      };
                                  }
                                | undefined
                        )?.EWS;
                        if (e.success && inner) {
                            setEwsEnable(Number(inner.enable) === 1);
                            setEwsOutSupported(
                                Object.prototype.hasOwnProperty.call(
                                    inner,
                                    'out',
                                ),
                            );
                            setEwsOutMode(normalizeEwsOutMode(inner.out));
                            if (
                                inner.mode === 'AUTO' ||
                                inner.mode === 'MANUAL'
                            )
                                setEwsMode(inner.mode);
                            if (inner.ch !== undefined)
                                setEwsCh(String(inner.ch));
                            if (
                                typeof inner.source === 'string' &&
                                inner.source !== 'NONE'
                            )
                                setEwsSourceName(inner.source);
                            if (
                                Array.isArray(inner.rules) &&
                                inner.rules.length > 0
                            ) {
                                setEwsRules(
                                    inner.rules.map((r) => ({
                                        min: String(r.min),
                                        max: String(r.max),
                                        level: String(r.level),
                                    })),
                                );
                            }
                        }
                    } catch {
                        /* EWS read failed — non-fatal, keep going to the GCM binding read */
                    }
                    await bindingStep.run();
                },
            };
            // Digital Output: read the configured outputs from the logger and mirror them into the
            // DB. Best-effort, like EWS: a failed read leaves the panel as it was.
            const digitalStep = {
                label: 'Digital Output',
                description: 'Membaca konfigurasi digital output…',
                icon: Power,
                run: async () => {
                    try {
                        const r = await gcmGet('SENSORS', {
                            SENSORS: { cmd: 'GET' },
                        });
                        const outputs = r.success
                            ? parseDigitalOutputs(r.data)
                            : null;
                        if (!outputs) return;
                        setDigitalRead(outputs);
                        await saveDigitalOutputs(logger.id, outputs);
                    } catch {
                        /* non-fatal */
                    }
                },
            };
            // BL11 (cellular) only has Digital Output in the Module card — no EWS / GCM to read.
            await runSyncSteps(
                'Sinkronisasi Module',
                `Mengambil data terbaru dari ${logger.deviceIdentifier}…`,
                isCellularBoard
                    ? [digitalStep]
                    : [moduleStep, digitalStep, mappingStep],
            );
            setLoading(null);
            if (errBox.msg) setGcmError(errBox.msg);
        }

        // Expose an explicit read trigger to the parent card's Sync button: the I/O row pulls I/O
        // state; the tabs panel (Module card) pulls EWS + GCM.
        useImperativeHandle(ref, () => ({
            sync: () => {
                if (!canSend || loading === 'GCM' || mapBusy !== null) return;
                if (ioRow) void loadIo();
                else void loadModule();
            },
        }));

        // Persist the Device Configuration (I/O) form to the device cache whenever it changes, so
        // leaving the Mode tab (which unmounts this panel) and returning restores the last-synced
        // values from cache — no forced re-sync. Mirrors the sensor-name / map-slot caching.
        useEffect(() => {
            if (!ioRow || !deviceId) return;
            setCachedPanelState(deviceId, 'io', {
                out24: out24State,
                out12: out12State,
                doorClose: doorCloseState,
                alert: alertState,
                modbusTcp,
                net,
                sim: { apn: simApn, netmode: simNetmode },
                leoSend,
                leoTimes,
                rtc,
                telemetry,
                starlink,
                router,
                synced: ioSynced,
            } satisfies IoSnapshot);
        }, [
            ioRow,
            deviceId,
            ioSynced,
            out24State,
            out12State,
            doorCloseState,
            alertState,
            modbusTcp,
            net,
            simApn,
            simNetmode,
            leoSend,
            leoTimes,
            rtc,
            telemetry,
            starlink,
            router,
        ]);

        // Same persistence for the Module (EWS + GCM) panel.
        useEffect(() => {
            if (!isModulePanel || !deviceId) return;
            setCachedPanelState(deviceId, 'module', {
                gcm,
                gcmSaved,
                gcmMapRows,
                gcmMapId,
                ewsEnable,
                ewsMode,
                ewsSourceName,
                ewsRules,
                ewsCh,
                ewsOutMode,
                ewsOutSupported,
            } satisfies ModuleSnapshot);
        }, [
            isModulePanel,
            deviceId,
            gcm,
            gcmSaved,
            gcmMapRows,
            gcmMapId,
            ewsEnable,
            ewsMode,
            ewsSourceName,
            ewsRules,
            ewsCh,
            ewsOutMode,
            ewsOutSupported,
        ]);

        // Map GET response m:[[reg, name], …] → rows. Empty name → '-' (the UI's empty sentinel).
        function parseGcmMapRows(
            m: Array<[number, number | string]>,
        ): { reg: string; name: string }[] {
            return m.map(([reg, name]) => ({
                reg: String(reg),
                name:
                    typeof name === 'string' && name.trim() !== '' ? name : '-',
            }));
        }

        async function loadGcmPump(id: number) {
            if (!logger.deviceIdentifier) return;
            setLoading('GCM');
            try {
                const p = await gcmGet('GCM_PUMP', {
                    GCM_PUMP: { cmd: 'GET', id },
                });
                const pInner = (
                    p.data as { GCM_PUMP?: Record<string, unknown> } | undefined
                )?.GCM_PUMP;
                if (p.success && pInner && pInner.state !== undefined) {
                    setPumpState(String(pInner.state));
                    setGcmPumpStatus({
                        state: Number(pInner.state),
                        fault: gcmFaultValue(pInner),
                    });
                } else if (!p.success)
                    setGcmError(p.message ?? 'GCM_PUMP read failed.');
            } catch (e) {
                setGcmError(e instanceof Error ? e.message : 'Request gagal.');
            } finally {
                setLoading(null);
            }
        }

        // Resolves true when the reply also carried the travel limits (min_close/max_open), so a
        // caller reading the whole module can skip the separate GCM_GATE_CAL GET.
        async function loadGcmGate(id: number): Promise<boolean> {
            if (!logger.deviceIdentifier) return false;
            let carriedLimits = false;
            setLoading('GCM');
            setGcmGateStatus(null);
            try {
                const g = await gcmGet('GCM_GATE', {
                    GCM_GATE: { cmd: 'GET', id },
                });
                const gInner = (
                    g.data as { GCM_GATE?: Record<string, unknown> } | undefined
                )?.GCM_GATE;
                if (g.success && gInner && gInner.pos !== undefined) {
                    const n = (key: string) => Number(gInner[key] ?? 0);
                    setGcmGateStatus({
                        pos: n('pos'),
                        run: n('run'),
                        full_close: n('full_close'),
                        full_open: n('full_open'),
                        fault: gcmFaultValue(gInner),
                        phase: Array.isArray(gInner.phase)
                            ? gInner.phase.map(Number)
                            : null,
                    });
                    // Newer firmware also reports the travel limits here — the same values
                    // GCM_GATE_CAL GET returns, so the limits card fills without its own read.
                    const cal = parseGateCal(gInner);
                    if (cal) {
                        carriedLimits = true;
                        setGcmGateCal(cal);
                        setGcmGateCalInput((prev) =>
                            prev.minClose === '' && prev.maxOpen === ''
                                ? {
                                      minClose: String(cal.minClose),
                                      maxOpen: String(cal.maxOpen),
                                  }
                                : prev,
                        );
                    }
                } else if (!g.success) {
                    setGcmError(g.message ?? 'GCM_GATE read failed.');
                }
            } catch (e) {
                setGcmError(e instanceof Error ? e.message : 'Request gagal.');
            } finally {
                setLoading(null);
            }
            return carriedLimits;
        }

        // A GET/SET reply carries the limits now stored on the module: show them and put them in
        // the inputs, so what the operator edits next starts from the device's real values.
        function applyGateCal(result: CommandResult) {
            const reading = parseGateCal(result.data);
            if (!reading) return;
            setGcmGateCal(reading);
            setGcmGateCalInput({
                minClose: String(reading.minClose),
                maxOpen: String(reading.maxOpen),
            });
        }

        // `id` is explicit: during a Module sync the gate id in state has not caught up yet.
        async function loadGcmGateCal(id = numberValue(gcmGateId)) {
            const result = await send(
                'GCM_GATE_CAL',
                { GCM_GATE_CAL: { cmd: 'GET', id } },
                'GCM_GATE_CAL',
            );
            if (!result) return;
            if (result.success) applyGateCal(result);
            else
                pushToast({
                    title: `GCM${id} batas bukaan gagal dibaca`,
                    description: gateCalErrorMessage(result.message),
                    variant: 'error',
                });
        }

        async function sendGcmGateCalSet(payload: GateCalSetPayload) {
            const id = payload.GCM_GATE_CAL.id;
            const result = await send('GCM_GATE_CAL', payload, 'GCM_GATE_CAL');
            if (!result) return;
            if (result.success) {
                applyGateCal(result);
                const reading = parseGateCal(result.data);
                pushToast({
                    title: `GCM${id} batas bukaan tersimpan`,
                    description: reading
                        ? `Min Close ${reading.minClose} · Max Open ${reading.maxOpen}`
                        : undefined,
                    variant: 'success',
                });
            } else {
                pushToast({
                    title: `GCM${id} batas bukaan gagal disimpan`,
                    description: gateCalErrorMessage(result.message),
                    variant: 'error',
                });
            }
        }

        // ── GCM_AUTO ──
        // The module the Auto card belongs to, read at reply time: a slow multi-page GET must not
        // land its rules under a module the operator has switched away from in the meantime.
        const gcmSelectedRef = useRef(gcmMapId);
        gcmSelectedRef.current = gcmMapId;

        function clearGcmAuto() {
            setGcmAuto(null);
            setGcmAutoRules([]);
            setGcmAutoUnsupported(false);
        }

        function gcmAutoFailed(id: number, result: CommandResult) {
            if (
                (result.message ?? '').trim().toLowerCase() === 'not supported'
            ) {
                setGcmAutoUnsupported(true);
                return;
            }
            pushToast({
                title: `GCM${id} Auto gagal`,
                description: gcmAutoErrorMessage(result.message),
                variant: 'error',
            });
        }

        // SET / GET / RST all answer with the status object but only page 1 of the rules (8 per
        // page). Read the remaining pages before showing anything, so the editor never holds a
        // partial rule list that a later Save would write back as the whole set.
        async function applyGcmAutoReply(first: CommandResult, id: number) {
            const reading = parseGcmAuto(first.data);
            if (!reading) return;
            const pages = [reading];
            for (let page = 2; page <= reading.pages; page += 1) {
                const r = await send(
                    'GCM_AUTO',
                    { GCM_AUTO: { cmd: 'GET', id, page } },
                    'GCM_AUTO',
                );
                const parsed = r?.success ? parseGcmAuto(r.data) : null;
                if (!parsed) {
                    pushToast({
                        title: `GCM${id} Auto: aturan halaman ${page} gagal dibaca`,
                        description: r
                            ? gcmAutoErrorMessage(r.message)
                            : undefined,
                        variant: 'error',
                    });
                    return;
                }
                pages.push(parsed);
            }
            if (numberValue(gcmSelectedRef.current) !== id) return;
            const merged = mergeGcmAutoPages(pages);
            setGcmAuto(merged);
            setGcmAutoForm(merged.settings);
            setGcmAutoRules(merged.rules);
            setGcmAutoUnsupported(false);
        }

        // The source pickers list the logger's own output names (SENSORS GET_NAME). Until that
        // has been read the pool falls back to the synced DB sensors, which lack the module
        // outputs a GCM_AUTO source usually is (e.g. "GCM1.Gate_Position"), so every stored
        // source would show as "tidak terdaftar". Read it once before the first Auto GET.
        async function ensureDeviceSensorNames() {
            if (deviceSensors !== null || !logger.deviceIdentifier) return;
            const names = await readSensorNames(logger.deviceIdentifier);
            if (names) setDeviceSensors(names);
        }

        // withGate=false when the caller reads GCM_GATE itself (the whole-module read below).
        async function loadGcmAuto(id: number, withGate = true) {
            await ensureDeviceSensorNames();
            const r = await send(
                'GCM_AUTO',
                { GCM_AUTO: { cmd: 'GET', id } },
                'GCM_AUTO',
            );
            if (!r) return;
            if (!r.success) return gcmAutoFailed(id, r);
            await applyGcmAutoReply(r, id);
            // A gate module's own outputs (GCM1.Gate_Position, …) are the usual AUTO sources, and
            // GCM_AUTO only reports their value while it runs. GCM_GATE GET carries them (plus
            // the travel limits the rule targets are checked against), so read it alongside.
            if (withGate && gateModules.some((n) => n === id))
                await loadGcmGate(id);
        }

        async function saveGcmAuto(id: number) {
            if (!gcmAuto) return;
            const built = buildGcmAutoConfigSet(
                id,
                gcmAuto.mode,
                gcmAutoForm,
                gcmAutoRules,
                gcmAuto.settings.enable,
            );
            if (!built.ok) return localError('GCM_AUTO', built.error);
            const r = await send('GCM_AUTO', built.payload, 'GCM_AUTO');
            if (!r) return;
            if (!r.success) return gcmAutoFailed(id, r);
            pushToast({
                title: `Konfigurasi Auto GCM${id} tersimpan`,
                variant: 'success',
            });
            await applyGcmAutoReply(r, id);
        }

        async function setGcmAutoEnable(id: number, enable: boolean) {
            const r = await send(
                'GCM_AUTO',
                { GCM_AUTO: { cmd: 'SET', id, enable: enable ? 1 : 0 } },
                'GCM_AUTO',
            );
            if (!r) return;
            if (!r.success) return gcmAutoFailed(id, r);
            pushToast({
                title: `Auto GCM${id} ${enable ? 'dinyalakan' : 'dimatikan'}`,
                variant: 'success',
            });
            await applyGcmAutoReply(r, id);
        }

        // CLEAR removes every rule on the logger; source, source2 and the parameters stay. The
        // ack carries only {status, id, count}, so the configuration is read back afterwards.
        async function clearGcmAutoRules(id: number) {
            const r = await send(
                'GCM_AUTO',
                { GCM_AUTO: { cmd: 'CLEAR', id } },
                'GCM_AUTO',
            );
            if (!r) return;
            if (!r.success) return gcmAutoFailed(id, r);
            pushToast({
                title: `Semua aturan Auto GCM${id} dihapus`,
                variant: 'success',
            });
            await loadGcmAuto(id);
        }

        async function resetGcmAuto(id: number) {
            const r = await send(
                'GCM_AUTO',
                { GCM_AUTO: { cmd: 'RST', id } },
                'GCM_AUTO',
            );
            if (!r) return;
            if (!r.success) return gcmAutoFailed(id, r);
            pushToast({ title: `Auto GCM${id} direset`, variant: 'success' });
            await applyGcmAutoReply(r, id);
        }

        // The single module picker. Everything shown per module is dropped on a switch so no
        // reading of one module is ever displayed under another; the mapping is re-read (as the
        // old per-section selector did) and, where supported, the Auto configuration too.
        // Drop everything shown for the previously selected module and make `n` the selection.
        function focusGcmModule(n: number) {
            gcmSelectedRef.current = String(n);
            setGcmMapId(String(n));
            setGcmGateStatus(null);
            setGcmPumpStatus(null);
            setGcmGateCal(null);
            setGcmGateCalInput({ minClose: '', maxOpen: '' });
            setGcmWarnStatus(null);
            clearGcmAuto();
        }

        // Everything shown for one module, read in one go: mapping, then the gate status (whose
        // reply usually carries the travel limits too — else GCM_GATE_CAL is asked separately)
        // or the pump state, then the Auto configuration where the firmware has it. `mode` is
        // passed in because during a Module sync the binding in state is not updated yet.
        async function loadGcmModuleDetails(n: number, mode: number) {
            await loadGcmMap(n);
            if (mode === 2) {
                await loadGcmPump(n);
            } else {
                const carriedLimits = await loadGcmGate(n);
                if (!carriedLimits) await loadGcmGateCal(n);
            }
            if (gcmAutoSupported) await loadGcmAuto(n, false);
        }

        async function selectGcmModule(n: number) {
            if (String(n) === gcmMapId) return;
            focusGcmModule(n);
            if (!canSend || !gcmEnabled) return;
            await loadGcmModuleDetails(
                n,
                numberValue(gcmSaved?.[`id${n}` as GcmKey].mode ?? '1'),
            );
        }

        // GCM_GATE_WARN GET → config tersimpan + status runtime (ews_ready/active/phase/cycle/…).
        async function loadGcmWarn(id: number) {
            if (!logger.deviceIdentifier) return;
            setLoading('GCM_GATE_WARN');
            setGcmWarnStatus(null);
            try {
                const w = await gcmGet('GCM_GATE_WARN', {
                    GCM_GATE_WARN: { cmd: 'GET', id },
                });
                const inner = (
                    w.data as
                        | { GCM_GATE_WARN?: Record<string, number | string> }
                        | undefined
                )?.GCM_GATE_WARN;
                if (w.success && inner && inner.enable !== undefined) {
                    setGcmWarn({
                        enable: String(inner.enable ?? 0),
                        level: String(inner.level ?? 1),
                        clear_level: String(inner.clear_level ?? 0),
                        on_sec: String(inner.on_sec ?? 15),
                        off_sec: String(inner.off_sec ?? 5),
                        repeat: String(inner.repeat ?? 2),
                        ews_fail:
                            inner.ews_fail === 'ALLOW' ? 'ALLOW' : 'BLOCK',
                    });
                    const actArr = (inner as Record<string, unknown>).act;
                    if (Array.isArray(actArr) && actArr.length >= 4) {
                        setGcmWarnAct(
                            actArr.slice(0, 4).map((v) => Number(v) === 1),
                        );
                    }
                    setGcmWarnStatus({
                        ews_ready: Number(inner.ews_ready ?? 0),
                        active: Number(inner.active ?? 0),
                        phase: String(inner.phase ?? 'IDLE'),
                        cycle: Number(inner.cycle ?? 0),
                        remaining_sec: Number(inner.remaining_sec ?? 0),
                        last_error: String(inner.last_error ?? 'NONE'),
                    });
                } else if (!w.success) {
                    setGcmError(w.message ?? 'GCM_GATE_WARN read failed.');
                }
            } catch (e) {
                setGcmError(e instanceof Error ? e.message : 'Request gagal.');
            } finally {
                setLoading(null);
            }
        }

        // GCM_GATE_WARN SET — validasi range sebelum kirim (firmware menolak di luar rentang).
        function sendGcmWarnSet() {
            const id = numberValue(gcmWarnId);
            const enable = numberValue(gcmWarn.enable);
            const level = numberValue(gcmWarn.level);
            const clearLevel = numberValue(gcmWarn.clear_level);
            const onSec = numberValue(gcmWarn.on_sec);
            const offSec = numberValue(gcmWarn.off_sec);
            const repeat = numberValue(gcmWarn.repeat);
            if (enable === 1) {
                if (level < 0 || level > 8)
                    return localError('GCM_GATE_WARN', 'level harus 0–8.');
                if (clearLevel < 0 || clearLevel > 8)
                    return localError(
                        'GCM_GATE_WARN',
                        'clear_level harus 0–8.',
                    );
                if (onSec < 10 || onSec > 30)
                    return localError(
                        'GCM_GATE_WARN',
                        'on_sec harus 10–30 detik.',
                    );
                if (offSec < 0 || offSec > 60)
                    return localError(
                        'GCM_GATE_WARN',
                        'off_sec harus 0–60 detik.',
                    );
                if (repeat < 1 || repeat > 5)
                    return localError('GCM_GATE_WARN', 'repeat harus 1–5.');
            }
            send(
                'GCM_GATE_WARN',
                {
                    GCM_GATE_WARN: {
                        cmd: 'SET',
                        id,
                        enable,
                        act: gcmWarnAct.map((b) => (b ? 1 : 0)),
                        level,
                        clear_level: clearLevel,
                        on_sec: onSec,
                        off_sec: offSec,
                        repeat,
                        ews_fail:
                            gcmWarn.ews_fail === 'ALLOW' ? 'ALLOW' : 'BLOCK',
                    },
                },
                'GCM_GATE_WARN',
            );
        }

        async function loadGcmMap(id: number) {
            if (!logger.deviceIdentifier) return;
            setLoading('GCM');
            try {
                const m = await gcmGet('GCM_MAP', {
                    GCM_MAP: { cmd: 'GET', id },
                });
                const mInner = (
                    m.data as
                        | { GCM_MAP?: { m?: Array<[number, number | string]> } }
                        | undefined
                )?.GCM_MAP;
                if (m.success && Array.isArray(mInner?.m)) {
                    setGcmMapRows(parseGcmMapRows(mInner.m));
                } else if (!m.success) {
                    setGcmError(m.message ?? 'GCM_MAP read failed.');
                }
            } catch (e) {
                setGcmError(e instanceof Error ? e.message : 'Request gagal.');
            } finally {
                setLoading(null);
            }
        }

        // ── MAP_DATA handlers (slot-based) ──
        function parseMapSlots(
            inner: Record<string, JsonValue>,
        ): { slot: number; name: string }[] {
            const slots: { slot: number; name: string }[] = [];
            for (let slot = 1; slot <= MAP_SLOT_MAX; slot += 1) {
                const name = inner[`s${slot}`];
                if (typeof name === 'string' && name.trim() !== '') {
                    slots.push({ slot, name: name.trim() });
                }
            }
            return slots;
        }

        async function readMapSlots(
            deviceId: string,
            force = false,
        ): Promise<{ slot: number; name: string }[] | null> {
            if (transportMode !== 'serial') {
                return fetchMapSlots(deviceId, force);
            }

            if (!force) {
                const cached = getCachedMapSlots(deviceId);
                if (cached !== null) return cached;
            }

            const mapData = await runProtocolCommand('MAP_DATA', {
                MAP_DATA: { cmd: 'GET' },
            });
            setResponses((current) => ({ ...current, MAP_DATA: mapData }));

            const inner = (
                mapData.data as
                    | { MAP_DATA?: Record<string, JsonValue> }
                    | undefined
            )?.MAP_DATA;
            if (mapData.success && inner) {
                const parsed = parseMapSlots(inner);
                setCachedMapSlots(deviceId, parsed);
                return parsed;
            }

            return getCachedMapSlots(deviceId);
        }

        // The Data Map "Muat dari perangkat" action — the explicit device read. Fetches MAP_DATA +
        // refreshes the shared sensor-name cache (force), so GCM/Calibration can reuse both without
        // querying the hardware again.
        async function loadMap() {
            if (!logger.deviceIdentifier) {
                localError('MAP_DATA', 'Logger belum punya device identifier.');
                return;
            }
            const deviceId = logger.deviceIdentifier;
            setMapBusy('read');
            setMapReadState('loading');
            try {
                const [mapData, names] = await Promise.all([
                    runProtocolCommand('MAP_DATA', {
                        MAP_DATA: { cmd: 'GET' },
                    }),
                    readSensorNames(deviceId, true), // force refresh via selected transport
                ]);

                setResponses((current) => ({ ...current, MAP_DATA: mapData }));
                const inner = (
                    mapData.data as
                        | { MAP_DATA?: Record<string, JsonValue> }
                        | undefined
                )?.MAP_DATA;
                if (mapData.success && inner) {
                    const parsed = parseMapSlots(inner);
                    setMapSlots(parsed);
                    setMapBaseline(parsed.map((entry) => ({ ...entry }))); // baseline for the change diff
                    setCachedMapSlots(deviceId, parsed); // share with re-mounts of this panel
                    setMapStatus(null);
                    setMapReadState('loaded');
                } else {
                    setMapReadState('error');
                    setMapStatus({
                        ok: false,
                        msg:
                            mapData.message ||
                            'Mapping tidak dapat dimuat dari perangkat.',
                    });
                }

                if (names) setDeviceSensors(names);
            } catch (error) {
                setMapReadState('error');
                localError(
                    'MAP_DATA',
                    error instanceof Error ? error.message : 'Request gagal.',
                );
            } finally {
                setMapBusy((current) => (current === 'read' ? null : current));
            }
        }

        // Edits are local only — nothing is sent until the user presses "Set".
        function assignSlot(slot: number, name: string) {
            setMapStatus(null);
            setMapSlots((slots) => {
                const others = slots.filter((entry) => entry.slot !== slot);
                return [...others, { slot, name }].sort(
                    (a, b) => a.slot - b.slot,
                );
            });
        }

        // sensor name → the other slots that already map it, for the picker's "used" tag.
        function mapUsedSlots(exceptSlot: number): Map<string, number[]> {
            const used = new Map<string, number[]>();
            for (const entry of mapSlots) {
                if (entry.slot === exceptSlot) continue;
                if (!entry.name || entry.name === 'none') continue;
                used.set(entry.name, [
                    ...(used.get(entry.name) ?? []),
                    entry.slot,
                ]);
            }
            return used;
        }

        function addMapping() {
            const used = new Set(mapSlots.map((entry) => entry.slot));
            let next = 1;
            while (next <= MAP_SLOT_MAX && used.has(next)) next += 1;
            if (next > MAP_SLOT_MAX) {
                localError(
                    'MAP_DATA',
                    `Semua slot terpakai (maksimum ${MAP_SLOT_MAX}).`,
                );
                return;
            }
            setMapSlots((slots) =>
                [...slots, { slot: next, name: '' }].sort(
                    (a, b) => a.slot - b.slot,
                ),
            );
        }

        // Move a row to a different slot number (the user chooses where the mapping goes).
        function changeSlot(oldSlot: number, newSlot: number) {
            if (oldSlot === newSlot) return;
            setMapStatus(null);
            setMapSlots((slots) => {
                if (slots.some((entry) => entry.slot === newSlot)) return slots; // slot already used — ignore
                return slots
                    .map((entry) =>
                        entry.slot === oldSlot
                            ? { ...entry, slot: newSlot }
                            : entry,
                    )
                    .sort((a, b) => a.slot - b.slot);
            });
        }

        // Send ONE MAP_DATA SET containing only the slots whose value differs from the baseline.
        async function saveMap() {
            if (!logger.deviceIdentifier) {
                localError('MAP_DATA', 'Logger belum punya device identifier.');
                return;
            }
            const baseMap = new Map(
                mapBaseline.map((e) => [e.slot, effSlotName(e.name)]),
            );
            const curMap = new Map(
                mapSlots.map((e) => [e.slot, effSlotName(e.name)]),
            );
            const slots = Array.from(
                new Set([...baseMap.keys(), ...curMap.keys()]),
            ).sort((a, b) => a - b);

            const body: Record<string, JsonValue> = { cmd: 'SET' };
            let changes = 0;
            for (const slot of slots) {
                const before = baseMap.get(slot) ?? 'none';
                const after = curMap.get(slot) ?? 'none';
                if (before !== after) {
                    body[`s${slot}`] = after;
                    changes += 1;
                }
            }

            if (changes === 0) {
                setMapStatus({
                    ok: true,
                    msg: 'Tidak ada perubahan untuk dikirim.',
                });
                return;
            }

            setMapBusy('write');
            setMapStatus(null);
            try {
                const data = await runProtocolCommand('MAP_DATA', {
                    MAP_DATA: body,
                });
                if (data.success) {
                    // New baseline = current mapping (drop empty placeholders).
                    const savedSlots = mapSlots
                        .filter((e) => effSlotName(e.name) !== 'none')
                        .map((e) => ({ ...e }));
                    setMapBaseline(savedSlots);
                    setCachedMapSlots(logger.deviceIdentifier, savedSlots);
                    setMapReadState('loaded');
                    setMapStatus({
                        ok: true,
                        msg: `${changes} slot terkirim ke perangkat.`,
                    });
                } else {
                    setMapStatus({
                        ok: false,
                        msg: data.message || 'Gagal mengirim ke perangkat.',
                    });
                }
            } catch (error) {
                setMapStatus({
                    ok: false,
                    msg:
                        error instanceof Error
                            ? error.message
                            : 'Request gagal.',
                });
            } finally {
                setMapBusy((current) => (current === 'write' ? null : current));
            }
        }

        // Ask the device to auto-generate the slot mapping ({"MAP_DATA":{"cmd":"AUTO"}}), then re-read it
        // so the freshly assigned slots land in the editor. Firmware replies {"MAP_DATA":{"status":"OK"}}.
        async function autoMap() {
            if (!logger.deviceIdentifier) {
                localError('MAP_DATA', 'Logger belum punya device identifier.');
                return;
            }
            setMapBusy('auto');
            setMapStatus(null);
            try {
                const data = await runProtocolCommand('MAP_DATA', {
                    MAP_DATA: { cmd: 'AUTO' },
                });
                if (data.success) {
                    await loadMap(); // pull the device's new auto mapping into the editor (clears status)
                    setMapStatus({
                        ok: true,
                        msg: 'Auto mapping berhasil dari perangkat.',
                    });
                } else {
                    setMapStatus({
                        ok: false,
                        msg: data.message || 'Auto mapping gagal.',
                    });
                }
            } catch (error) {
                setMapStatus({
                    ok: false,
                    msg:
                        error instanceof Error
                            ? error.message
                            : 'Request gagal.',
                });
            } finally {
                setMapBusy((current) => (current === 'auto' ? null : current));
            }
        }

        // Wipe the device's mapping ({"MAP_DATA":{"cmd":"CLEAR"}}) and reset the local editor to empty.
        async function clearMap() {
            if (!logger.deviceIdentifier) {
                localError('MAP_DATA', 'Logger belum punya device identifier.');
                return;
            }
            const deviceId = logger.deviceIdentifier;
            setMapBusy('clear');
            setMapStatus(null);
            try {
                const data = await runProtocolCommand('MAP_DATA', {
                    MAP_DATA: { cmd: 'CLEAR' },
                });
                if (data.success) {
                    setMapSlots([]);
                    setMapBaseline([]);
                    setMapReadState('loaded');
                    setCachedMapSlots(deviceId, []); // keep re-mounts of this panel in sync
                    setMapStatus({
                        ok: true,
                        msg: 'Mapping di perangkat dihapus.',
                    });
                } else {
                    setMapStatus({
                        ok: false,
                        msg: data.message || 'Gagal menghapus mapping.',
                    });
                }
            } catch (error) {
                setMapStatus({
                    ok: false,
                    msg:
                        error instanceof Error
                            ? error.message
                            : 'Request gagal.',
                });
            } finally {
                setMapBusy((current) => (current === 'clear' ? null : current));
            }
        }

        // True when the current mapping differs from the baseline (enables the Set button).
        const mapDirty = (() => {
            const base = new Map(
                mapBaseline.map((e) => [e.slot, effSlotName(e.name)]),
            );
            const cur = new Map(
                mapSlots.map((e) => [e.slot, effSlotName(e.name)]),
            );
            for (const slot of new Set([...base.keys(), ...cur.keys()])) {
                if ((base.get(slot) ?? 'none') !== (cur.get(slot) ?? 'none'))
                    return true;
            }
            return false;
        })();

        function actionButton(
            label: string,
            key: string,
            onClick: () => void,
            variant: 'default' | 'outline' | 'destructive' = 'outline',
            confirmMessage?: string,
            // Blocks a SET whose field was never read back (e.g. that step of the sync failed):
            // numberValue('') is 0, so sending it would quietly write OFF/Disable to the device.
            blockedUnread = false,
            // Icon shown when idle (default: Send). Motor buttons use direction icons instead.
            Icon: ComponentType<{ className?: string }> = Send,
        ) {
            const busy = loading === key;
            return (
                <Button
                    type="button"
                    size="sm"
                    variant={variant}
                    disabled={!canSend || busy || blockedUnread}
                    onClick={() => {
                        if (confirmMessage) {
                            setConfirmDialog({
                                message: confirmMessage,
                                onConfirm: onClick,
                            });
                            return;
                        }
                        onClick();
                    }}
                >
                    {busy ? (
                        <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                        <Icon className="size-3.5" />
                    )}
                    {label}
                </Button>
            );
        }

        function sendPowerCalSet() {
            const body: Record<string, JsonValue> = {
                cmd: 'SET',
                sensor: powerCal.sensor,
            };

            if (powerCal.vRef.trim() !== '')
                body.v_ref = numberValue(powerCal.vRef);
            if (powerCal.iRef.trim() !== '')
                body.i_ref = numberValue(powerCal.iRef);

            if (body.v_ref === undefined && body.i_ref === undefined) {
                localError('POWER_CAL', 'Isi minimal v_ref atau i_ref.');
                return;
            }

            if (
                body.v_ref !== undefined &&
                (Number(body.v_ref) < 0.01 || Number(body.v_ref) > 60)
            ) {
                localError('POWER_CAL', 'v_ref harus 0.01 sampai 60.0 Volt.');
                return;
            }

            if (
                body.i_ref !== undefined &&
                (Number(body.i_ref) < 0 || Number(body.i_ref) > 50)
            ) {
                localError('POWER_CAL', 'i_ref harus 0 sampai 50.0 Ampere.');
                return;
            }

            send('POWER_CAL', { POWER_CAL: body }, 'POWER_CAL');
        }

        type EwsResult<T> =
            | { ok: true; value: T }
            | { ok: false; error: string };

        function buildEwsRulesPayload(): EwsResult<JsonValue[]> {
            if (ewsRules.length === 0)
                return { ok: false, error: 'Tambahkan minimal 1 rule.' };
            if (ewsRules.length > 8)
                return { ok: false, error: 'Maksimal 8 rules.' };
            const out: JsonValue[] = [];
            for (let i = 0; i < ewsRules.length; i++) {
                const r = ewsRules[i];
                const min = Number(r.min);
                const max = Number(r.max);
                const level = Number(r.level);
                if (!Number.isFinite(min) || !Number.isFinite(max)) {
                    return {
                        ok: false,
                        error: `Rule #${i + 1}: min/max harus angka.`,
                    };
                }
                if (max <= min) {
                    return {
                        ok: false,
                        error: `Rule #${i + 1}: max harus > min.`,
                    };
                }
                if (!Number.isInteger(level) || level < 0 || level > 8) {
                    return {
                        ok: false,
                        error: `Rule #${i + 1}: level harus integer 0–8.`,
                    };
                }
                // Rules are evaluated `min <= nilai < max`, and a value landing between two rules
                // triggers nothing at all — no level change, no event, no error. That failure is
                // invisible in the field, so require the boundaries to meet exactly: the previous
                // rule's max must be the next rule's min. Equality also rules out overlap, where
                // which rule wins would be anyone's guess.
                const previous = i > 0 ? Number(ewsRules[i - 1].max) : null;
                if (previous !== null && Number.isFinite(previous)) {
                    if (min > previous) {
                        return {
                            ok: false,
                            error: `Rule #${i + 1}: min (${min}) harus sama dengan max rule #${i} (${previous}). Nilai di celah ${previous}–${min} tidak akan memicu apa pun.`,
                        };
                    }
                    if (min < previous) {
                        return {
                            ok: false,
                            error: `Rule #${i + 1}: min (${min}) menumpuk dengan rule #${i} yang berakhir di ${previous}. Set min = ${previous}.`,
                        };
                    }
                }
                out.push({ min, max, level });
            }
            return { ok: true, value: out };
        }

        // `out` is chosen while EWS is off and locked once it's on, so the value on screen is
        // always the one the device is about to be given — no stale-form hazard, and nothing to
        // reconcile mid-flight.
        function withEwsOut(payload: Payload): Payload {
            return ewsOutAvailable ? { ...payload, out: ewsOutMode } : payload;
        }

        // Enable/disable toggle (the slider). Enabling claims the chosen RS232 channel, so `ch`
        // rides along on enable=1 — and so does `out`, because enabling is the moment the
        // destination is actually committed.
        //
        // The switch deliberately does NOT flip optimistically. With out MODULE/BOTH the firmware
        // sends `Cek` to the module and only answers once the module replies or times out — up to
        // 15 seconds (§4) — and it can refuse outright (ONLINE while a GCM_GATE_WARN slot is
        // active, or an RS232 channel already taken by a sensor). Flipping first would show "on"
        // for that whole window and then have to take it back. Instead the toggle holds its
        // position, a spinner says the click landed, and the state changes only on OK.
        function toggleEwsEnable(next: boolean) {
            setEwsEnablePending(next);
            const payload: Payload = next
                ? withEwsOut({
                      cmd: 'SET',
                      enable: 1,
                      ...(ewsUsesModule ? { ch: numberValue(ewsCh) } : {}),
                  })
                : { cmd: 'SET', enable: 0 };
            void send('EWS', { EWS: payload }, 'EWS').then((result) => {
                if (result?.success) setEwsEnable(next);
                setEwsEnablePending(null);
            });
        }

        // Output destination (MODULE / ONLINE / BOTH). Selectable only while EWS is off, so this
        // just records the pick — nothing is sent until the enable=1 SET commits it. That ordering
        // is what makes the firmware re-check the RS232 port and validate `ch` for every change of
        // destination, instead of a bare `out` SET slipping past both.
        function setEwsOutputMode(mode: EwsOutMode) {
            if (mode === 'ONLINE' && gcmWarnEnabled) {
                localError(
                    'EWS',
                    'Matikan EWS Pre-Warning dulu sebelum pilih output ONLINE.',
                );
                return;
            }
            setEwsOutMode(mode);
        }

        // Change the RS232 channel. If EWS is already enabled, re-apply immediately so the module
        // moves to the new channel (SET enable=1 with the new ch); otherwise just remember the choice.
        function setEwsChannel(ch: string) {
            setEwsCh(ch);
            if (ewsEnable) {
                send(
                    'EWS',
                    {
                        EWS: withEwsOut({
                            cmd: 'SET',
                            enable: 1,
                            ch: numberValue(ch),
                        }),
                    },
                    'EWS',
                );
            }
        }

        function sendEwsSetMode() {
            if (ewsMode === 'MANUAL') {
                send('EWS', { EWS: { cmd: 'SET', mode: 'MANUAL' } }, 'EWS');
                return;
            }
            // AUTO: source is a sensor name (same pool as GCM map / Data Mapping / Calibration).
            if (!ewsSourceName) {
                localError('EWS', 'Pilih Source terlebih dahulu.');
                return;
            }
            const rules = buildEwsRulesPayload();
            if (!rules.ok) {
                localError('EWS', rules.error);
                return;
            }
            send(
                'EWS',
                {
                    EWS: withEwsOut({
                        cmd: 'SET',
                        mode: 'AUTO',
                        source: ewsSourceName,
                        rules: rules.value,
                    }),
                },
                'EWS',
            );
        }

        function sendEwsCtrl() {
            if (ewsMode === 'AUTO') {
                localError(
                    'EWS',
                    'Switch mode ke MANUAL dulu sebelum kirim CTRL.',
                );
                return;
            }
            const level = numberValue(ewsManualLevel);
            if (!Number.isInteger(level) || level < 0 || level > 8) {
                localError('EWS', 'level CTRL harus 0–8.');
                return;
            }
            send('EWS', { EWS: { cmd: 'CTRL', level } }, 'EWS');
        }

        function addEwsRule() {
            if (ewsRules.length >= 8) return;
            const last = ewsRules[ewsRules.length - 1];
            const nextMin = last ? last.max : '0';
            setEwsRules([...ewsRules, { min: nextMin, max: '', level: '0' }]);
        }

        function removeEwsRule(index: number) {
            setEwsRules(ewsRules.filter((_, i) => i !== index));
        }

        function updateEwsRule(
            index: number,
            field: keyof EwsRuleRow,
            value: string,
        ) {
            setEwsRules(
                ewsRules.map((row, i) =>
                    i === index ? { ...row, [field]: value } : row,
                ),
            );
        }

        // Data Map (MAP_DATA) body — shared between the standalone `mapOnly` card (in the logger's
        // Sensors panel) and, when present, the "Data Map" tab.
        const mapBody = (
            <div className="space-y-4">
                <span className="text-xs text-muted-foreground">
                    Pilihan sensor:{' '}
                    {deviceSensors ? (
                        <span className="font-medium text-emerald-600">
                            live device ({deviceSensors.length})
                        </span>
                    ) : (
                        `DB cloud (${mappableSensors.length})`
                    )}
                </span>

                {mapSlots.length === 0 ? (
                    mapReadState === 'loading' ? (
                        <p className="flex items-center justify-center gap-2 rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">
                            <Loader2 className="size-3.5 animate-spin" />
                            Memuat mapping dari perangkat...
                        </p>
                    ) : mapReadState === 'error' ? (
                        <p className="rounded-md border border-dashed border-red-200 p-3 text-center text-xs text-red-600">
                            Mapping tidak dapat dimuat dari perangkat. Tekan{' '}
                            <span className="font-medium">Refresh</span> atau
                            Sync untuk coba lagi.
                        </p>
                    ) : (
                        <p className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">
                            Belum ada mapping. Tekan{' '}
                            <span className="font-medium">Tambah mapping</span>{' '}
                            untuk membuat baru.
                        </p>
                    )
                ) : (
                    <ul className="space-y-1.5">
                        {mapSlots.map(({ slot, name }) => (
                            <li
                                key={slot}
                                className="flex items-center gap-2 rounded-md border bg-card px-2.5 py-2 text-sm"
                            >
                                <Select
                                    value={String(slot)}
                                    onValueChange={(value) =>
                                        changeSlot(slot, parseInt(value, 10))
                                    }
                                >
                                    <SelectTrigger
                                        size="sm"
                                        className="w-[68px] shrink-0 tabular-nums"
                                    >
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {Array.from(
                                            { length: MAP_SLOT_MAX },
                                            (_, i) => i + 1,
                                        )
                                            .filter(
                                                (n) =>
                                                    n === slot ||
                                                    !mapSlots.some(
                                                        (e) => e.slot === n,
                                                    ),
                                            )
                                            .map((n) => (
                                                <SelectItem
                                                    key={n}
                                                    value={String(n)}
                                                >
                                                    {n}
                                                </SelectItem>
                                            ))}
                                    </SelectContent>
                                </Select>
                                <SensorPicker
                                    slot={slot}
                                    value={name}
                                    options={sensorNamePool}
                                    usedSlots={mapUsedSlots(slot)}
                                    onSelect={(value) =>
                                        assignSlot(slot, value)
                                    }
                                />
                            </li>
                        ))}
                    </ul>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="gap-1"
                            disabled={
                                !canSend ||
                                mapBusy !== null ||
                                mapSlots.length >= MAP_SLOT_MAX
                            }
                            onClick={addMapping}
                        >
                            <Plus className="size-3.5" /> Tambah mapping
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="gap-1.5"
                            disabled={!canSend || mapBusy !== null}
                            onClick={loadMap}
                        >
                            {mapBusy === 'read' ? (
                                <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                                <RefreshCw className="size-3.5" />
                            )}
                            Refresh
                        </Button>
                        {/* AUTO: device auto-generates the slot mapping, then we re-read it. Overwrites the current map. */}
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="gap-1.5"
                            disabled={!canSend || mapBusy !== null}
                            onClick={() =>
                                setConfirmDialog({
                                    message:
                                        'Auto-map ulang? Mapping di perangkat akan ditimpa oleh hasil auto mapping.',
                                    onConfirm: autoMap,
                                })
                            }
                        >
                            {mapBusy === 'auto' ? (
                                <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                                <Wand2 className="size-3.5" />
                            )}{' '}
                            Auto
                        </Button>
                        {/* CLEAR: wipe the device's mapping entirely. */}
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="gap-1.5 text-red-600 hover:text-red-600"
                            disabled={!canSend || mapBusy !== null}
                            onClick={() =>
                                setConfirmDialog({
                                    message:
                                        'Hapus semua mapping di perangkat? Tindakan ini tidak bisa dibatalkan.',
                                    onConfirm: clearMap,
                                })
                            }
                        >
                            {mapBusy === 'clear' ? (
                                <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                                <Trash2 className="size-3.5" />
                            )}{' '}
                            Clear
                        </Button>
                    </div>
                    <Button
                        type="button"
                        size="sm"
                        className="gap-1.5"
                        disabled={!canSend || !mapDirty || mapBusy !== null}
                        onClick={saveMap}
                    >
                        {mapBusy === 'write' ? (
                            <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                            <Send className="size-3.5" />
                        )}
                        Set{mapDirty ? ` (kirim perubahan)` : ''}
                    </Button>
                </div>

                {mapStatus && (
                    <p
                        className={`text-xs ${mapStatus.ok ? 'text-emerald-600' : 'text-red-600'}`}
                    >
                        {mapStatus.msg}
                    </p>
                )}
            </div>
        );

        // A never-read select shows "—" instead of silently falling back to its first option,
        // which the browser would otherwise render as if it were the device's answer.
        const unreadOption = (value: string) =>
            value === '' ? <option value="">—</option> : null;

        // GCM_GATE_CAL SET, validated up front so the confirm dialog only appears for a payload
        // that will actually be sent, and names exactly the fields that will change.
        const gateCalSet = buildGateCalSet(
            numberValue(gcmGateId),
            gcmGateCalInput.minClose,
            gcmGateCalInput.maxOpen,
            gcmGateCal,
        );
        // Checked before the confirm dialog, so an out-of-range target never gets as far as
        // "Gerakkan pintu …?" — the button reports the problem instead.
        const gateTargetCheck = checkGateTarget(gcmGateTarget, gcmGateCal);
        const gateCalConfirmText = gateCalSet.ok
            ? [
                  gateCalSet.payload.GCM_GATE_CAL.min_close !== undefined &&
                      `Min Close ${gateCalSet.payload.GCM_GATE_CAL.min_close}`,
                  gateCalSet.payload.GCM_GATE_CAL.max_open !== undefined &&
                      `Max Open ${gateCalSet.payload.GCM_GATE_CAL.max_open}`,
              ]
                  .filter(Boolean)
                  .join(', ')
            : '';

        // ── Selected GCM module (the single picker) ──
        const selectedGcm = numberValue(gcmMapId);
        const selectedGcmModule =
            gcmSaved && selectedGcm >= 1 && selectedGcm <= 5
                ? gcmSaved[`id${selectedGcm}` as GcmKey]
                : null;
        const selectedIsGate = gateModules.some((n) => n === selectedGcm);
        const selectedIsPump = pumpModules.some((n) => n === selectedGcm);

        // ── GCM_AUTO derived state ──
        const gcmAutoMode = gcmAuto?.mode ?? (selectedIsPump ? 'PUMP' : 'AWGC');
        // What the logger reports, not the form: source/source2/rules are locked while it runs.
        const gcmAutoRunning = gcmAuto?.settings.enable ?? false;
        const gcmAutoIssues = validateGcmAutoRules(
            gcmAutoRules,
            gcmAutoMode,
            gcmAutoForm.source2 !== '',
        );
        const gcmAutoOutside =
            gcmAutoMode === 'AWGC'
                ? gcmAutoTargetsOutside(gcmAutoRules, gcmGateCal)
                : [];
        const gcmAutoComparable = (
            settings: GcmAutoSettings,
            rules: GcmAutoRuleRow[],
        ) =>
            JSON.stringify({
                ...settings,
                enable: undefined,
                rules: rules.map((rule) => ({ ...rule, no: undefined })),
            });
        const gcmAutoDirty =
            gcmAuto !== null &&
            gcmAutoComparable(gcmAutoForm, gcmAutoRules) !==
                gcmAutoComparable(gcmAuto.settings, gcmAuto.rules);
        // Source value for the status strip. The logger's own evaluation wins when it reports one
        // (AUTO running); otherwise the gate's last GCM_GATE GET for its own outputs, then the
        // value SENSORS GET_NAME last returned for any other sensor.
        const gcmAutoSourceValue = (
            reported: number | null,
            sourceName: string,
        ): number | null => {
            if (reported !== null) return reported;
            if (!sourceName) return null;
            const fromGate = gateOutputValue(
                sourceName,
                selectedGcm,
                gcmGateStatus,
            );
            if (fromGate !== null) return fromGate;
            return (
                deviceSensors?.find((sensor) => sensor.nama === sourceName)
                    ?.nilai ?? null
            );
        };
        const updateGcmAutoRule = (
            index: number,
            patch: Partial<GcmAutoRuleRow>,
        ) =>
            setGcmAutoRules(
                gcmAutoRules.map((rule, i) =>
                    i === index ? { ...rule, ...patch } : rule,
                ),
            );

        // I/O controls (Power Output, SENS_DOOR, ALERT) — shared between the standalone "I/O"
        // tab and the Mode tab's 3-across `ioRow` layout.
        const ioCards = (
            <>
                <CommandCard title="Power Output" icon={Zap}>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex items-end gap-2">
                            <div className="flex-1">
                                <Field label="Output 24V">
                                    <select
                                        className={`${selectClass} w-full`}
                                        value={out24State}
                                        onChange={(event) =>
                                            setOut24State(event.target.value)
                                        }
                                    >
                                        {unreadOption(out24State)}
                                        <option value="1">ON</option>
                                        <option value="0">OFF</option>
                                    </select>
                                </Field>
                            </div>
                            {actionButton(
                                'SET',
                                'P_OUT',
                                () =>
                                    send(
                                        'P_OUT24',
                                        {
                                            P_OUT24: {
                                                cmd: 'SET',
                                                state: numberValue(out24State),
                                            },
                                        },
                                        'P_OUT',
                                    ),
                                'destructive',
                                'Change the 24V power output?',
                                out24State === '',
                            )}
                        </div>
                        {/* BL11 and BL11LEO only expose the 24V output — their P_OUT GET returns just
                        {"24":x}, and the firmware rejects a 12V command outright ("BL11 tidak punya
                        output 12V"). Showing the control would read as "12V is off" rather than
                        "there is no 12V rail". */}
                        {!isCellularBoard && !isSatelliteBoard && (
                            <div className="flex items-end gap-2">
                                <div className="flex-1">
                                    <Field label="Output 12V">
                                        <select
                                            className={`${selectClass} w-full`}
                                            value={out12State}
                                            onChange={(event) =>
                                                setOut12State(
                                                    event.target.value,
                                                )
                                            }
                                        >
                                            {unreadOption(out12State)}
                                            <option value="1">ON</option>
                                            <option value="0">OFF</option>
                                        </select>
                                    </Field>
                                </div>
                                {actionButton(
                                    'SET',
                                    'P_OUT',
                                    () =>
                                        send(
                                            'P_OUT12',
                                            {
                                                P_OUT12: {
                                                    cmd: 'SET',
                                                    state: numberValue(
                                                        out12State,
                                                    ),
                                                },
                                            },
                                            'P_OUT',
                                        ),
                                    'destructive',
                                    'Change the 12V power output?',
                                    out12State === '',
                                )}
                            </div>
                        )}
                    </div>
                </CommandCard>

                <CommandCard title="Sensor Door" icon={DoorOpen}>
                    <div className="flex items-end gap-2">
                        <div className="flex-1">
                            <Field label="Close State">
                                <select
                                    className={`${selectClass} w-full`}
                                    value={doorCloseState}
                                    onChange={(event) =>
                                        setDoorCloseState(event.target.value)
                                    }
                                >
                                    {unreadOption(doorCloseState)}
                                    <option value="1">NC</option>
                                    <option value="0">NO</option>
                                </select>
                            </Field>
                        </div>
                        {actionButton(
                            'SET',
                            'SENS_DOOR',
                            () =>
                                send(
                                    'SENS_DOOR',
                                    {
                                        SENS_DOOR: {
                                            cmd: 'SET',
                                            close_st:
                                                numberValue(doorCloseState),
                                        },
                                    },
                                    'SENS_DOOR',
                                ),
                            'outline',
                            undefined,
                            doorCloseState === '',
                        )}
                    </div>
                </CommandCard>

                <CommandCard title="Alert" icon={Bell}>
                    <div className="flex items-end gap-2">
                        <div className="flex-1">
                            <Field label="State">
                                <select
                                    className={`${selectClass} w-full`}
                                    value={alertState}
                                    onChange={(event) =>
                                        setAlertState(event.target.value)
                                    }
                                >
                                    {unreadOption(alertState)}
                                    <option value="1">ON</option>
                                    <option value="0">OFF</option>
                                </select>
                            </Field>
                        </div>
                        {actionButton(
                            'SET',
                            'ALERT',
                            () =>
                                send(
                                    'ALERT',
                                    {
                                        ALERT: {
                                            cmd: 'SET',
                                            state: numberValue(alertState),
                                        },
                                    },
                                    'ALERT',
                                ),
                            'outline',
                            undefined,
                            alertState === '',
                        )}
                    </div>
                </CommandCard>
            </>
        );

        // NET / SIM / Modbus TCP / RTC cards for the Device Configuration row. SET sits inline with the
        // inputs (no GET — the card's Sync button pulls these in the loadIo sequence).
        const netIsDhcp = numberValue(net.dhcp) === 1;
        const sendNet = () =>
            send(
                'NET',
                {
                    NET: {
                        cmd: 'SET',
                        d: netIsDhcp
                            ? [1]
                            : [0, net.ip, net.subnet, net.gateway, net.dns],
                    },
                },
                'NET',
            );
        // SIM SET pushes APN + connection mode. The device replies {"SIMSET":{"status":"PROSESS",…}} and
        // keeps trying — it only reports {STATUS:1} once online, and auto-reverts to the previous mode
        // after ~2 min offline (e.g. forced 2G with no coverage falls back to 4G). Toast that expectation.
        const sendSim = () =>
            void send(
                'SIM',
                { SIM: { cmd: 'SET', apn: simApn, netmode: simNetmode } },
                'SIM',
            ).then((result) => {
                if (result?.success) {
                    pushToast({
                        title: `SIM diproses (${simNetmode})`,
                        description:
                            'Logger sedang menerapkan koneksi. Bila tak kunjung online, otomatis kembali ke mode sebelumnya setelah ±2 menit.',
                        variant: 'success',
                    });
                } else if (result) {
                    pushToast({
                        title: 'SIM SET gagal',
                        description: result.message,
                        variant: 'error',
                    });
                }
            });
        // LEO_SEND SET. `times` are the data-capture times, not send times — on pack:2 the device
        // sends at every second entry. v1 firmware has no pack/roll, so those keys are omitted
        // entirely rather than sent as defaults: an unknown key is a parse error on some builds.
        const sendLeoSend = () => {
            if (leoTimes.length === 0) {
                setResponses((current) => ({
                    ...current,
                    LEO_SEND: {
                        success: false,
                        message:
                            'Tambahkan minimal satu jam ambil data sebelum SET.',
                    },
                }));
                return;
            }
            void send(
                'LEO_SEND',
                {
                    LEO_SEND: {
                        enabled: numberValue(leoSend.enabled, 1),
                        mode: leoSend.mode,
                        ...(leoV2 ? { pack: leoPack, roll: leoRoll } : {}),
                        // Always 0. Sent explicitly rather than omitted so a unit left in dry mode
                        // by a bench session is cleared the moment its schedule is saved here.
                        dry: 0,
                        times: leoTimes,
                    },
                },
                'LEO_SEND',
            ).then((result) => {
                if (!result?.success) return;
                setLeoSend((previous) => ({ ...previous, dry: '0' }));
                void persistLeoSendConfig({
                    enabled: numberValue(leoSend.enabled, 1) === 1,
                    mode: leoSend.mode,
                    pack: leoV2 ? leoPack : null,
                    roll: leoV2 ? leoRoll : null,
                    dry: false,
                    times: leoTimes,
                });
                pushToast({
                    title: 'Jadwal Iridium tersimpan',
                    description: `${leoTimes.length} jam ambil data → ${leoSends} pengiriman/hari (${leoCredits} kredit).`,
                    variant: leoOverBudget ? 'error' : 'success',
                });
            });
        };
        // TEST builds a payload from the current readings and prints it without waiting for a
        // schedule. Independent of `dry` — TEST never transmits.
        const sendLeoTest = () =>
            void send('LEO_SEND', { LEO_SEND: 'TEST' }, 'LEO_SEND');
        // SENT_60S / SENT_1S SET → {"SENT_60S":{"Status":"OK"}}. These simple acks carry no state,
        // so the toast is the operator's only confirmation that the logger took the change.
        const sendTelemetry = (
            module: 'SENT_60S' | 'SENT_1S',
            enable: string,
        ) =>
            void send(
                module,
                { [module]: { cmd: 'SET', enable: numberValue(enable) } },
                module,
            ).then((result) => {
                if (!result) return;
                const label =
                    module === 'SENT_60S'
                        ? 'Telemetry 60 detik'
                        : 'Telemetry 1 detik';
                pushToast(
                    result.success
                        ? {
                              title: `${label} ${enable === '1' ? 'diaktifkan' : 'dimatikan'}`,
                              variant: 'success',
                          }
                        : {
                              title: `${label} gagal disimpan`,
                              description: result.message,
                              variant: 'error',
                          },
                );
            });
        // STARLINK SET → {"STARLINK":{"status":"OK"}}. One request carries the master switch and
        // every reading's 1/0; a reading left unread ('') is not sent, so it stays as it is.
        const sendStarlink = () => {
            const items = Object.fromEntries(
                STARLINK_ITEMS.filter(
                    ({ key }) => starlink.items[key] !== '',
                ).map(({ key }) => [key, numberValue(starlink.items[key])]),
            );
            void send(
                'STARLINK',
                {
                    STARLINK: {
                        cmd: 'SET',
                        enable: numberValue(starlink.enable),
                        ...items,
                    },
                },
                'STARLINK',
            ).then((result) => {
                if (!result) return;
                pushToast(
                    result.success
                        ? {
                              title: 'Pengaturan Starlink tersimpan',
                              description:
                                  'Data yang baru aktif mengisi slot kosong pertama; cek Data Map.',
                              variant: 'success',
                          }
                        : {
                              title: 'Starlink gagal disimpan',
                              description: result.message,
                              variant: 'error',
                          },
                );
            });
        };
        // ROUTER SET → {"ROUTER SET":"OK"}. Disable sends only enable:0 (see router-config.ts).
        const sendRouter = () => {
            const built = buildRouterSet(router);
            if (!built.ok) return localError('ROUTER', built.error);
            void send('ROUTER', built.payload, 'ROUTER').then((result) => {
                if (!result) return;
                if (result.success && router.enable === '0')
                    setRouterReading(null);
                pushToast(
                    result.success
                        ? {
                              title:
                                  router.enable === '1'
                                      ? 'Konfigurasi router tersimpan'
                                      : 'Router dimatikan',
                              variant: 'success',
                          }
                        : {
                              title: 'Router gagal disimpan',
                              description: result.message,
                              variant: 'error',
                          },
                );
            });
        };
        const routerEnabled = router.enable === '1';
        const routerEnableField = (
            <Field label="Enable">
                <select
                    className={`${selectClass} w-full`}
                    value={router.enable}
                    onChange={(event) =>
                        setRouter({ ...router, enable: event.target.value })
                    }
                >
                    {unreadOption(router.enable)}
                    <option value="1">Enable</option>
                    <option value="0">Disable</option>
                </select>
            </Field>
        );
        const routerSetButton = actionButton(
            'SET',
            'ROUTER',
            sendRouter,
            'outline',
            undefined,
            router.enable === '',
        );
        const updateRouterParam = (
            index: number,
            patch: Partial<RouterParam>,
        ) =>
            setRouter({
                ...router,
                params: router.params.map((param, i) =>
                    i === index ? { ...param, ...patch } : param,
                ),
            });
        const netDhcpField = (
            <Field label="DHCP">
                <select
                    className={`${selectClass} w-full`}
                    value={net.dhcp}
                    onChange={(event) =>
                        setNet({ ...net, dhcp: event.target.value })
                    }
                >
                    {unreadOption(net.dhcp)}
                    <option value="1">DHCP</option>
                    <option value="0">Static</option>
                </select>
            </Field>
        );
        const deviceConfigRow = (
            <>
                {/* NET — Ethernet (BL110/BL1100). DHCP hides the static fields & sends d:[1]; Static sends d:[0, …]. */}
                {(isEthernetBoard || isBl1Board) && (
                    <CommandCard title="NET" icon={Network}>
                        {netIsDhcp ? (
                            // DHCP: just the mode selector + SET mepet to its right.
                            <div className="flex items-end gap-2">
                                <div className="flex-1">{netDhcpField}</div>
                                {actionButton(
                                    'SET',
                                    'NET',
                                    sendNet,
                                    'outline',
                                    undefined,
                                    net.dhcp === '',
                                )}
                            </div>
                        ) : (
                            // Static: SET sits mepet to the right of Gateway; DNS drops to the next row.
                            <div className="grid gap-3 sm:grid-cols-2">
                                {netDhcpField}
                                <Field label="IP">
                                    <Input
                                        className={inputClass}
                                        value={net.ip}
                                        onChange={(event) =>
                                            setNet({
                                                ...net,
                                                ip: event.target.value,
                                            })
                                        }
                                    />
                                </Field>
                                <Field label="Subnet">
                                    <Input
                                        className={inputClass}
                                        value={net.subnet}
                                        onChange={(event) =>
                                            setNet({
                                                ...net,
                                                subnet: event.target.value,
                                            })
                                        }
                                    />
                                </Field>
                                <div className="flex items-end gap-2">
                                    <div className="flex-1">
                                        <Field label="Gateway">
                                            <Input
                                                className={inputClass}
                                                value={net.gateway}
                                                onChange={(event) =>
                                                    setNet({
                                                        ...net,
                                                        gateway:
                                                            event.target.value,
                                                    })
                                                }
                                            />
                                        </Field>
                                    </div>
                                    {actionButton(
                                        'SET',
                                        'NET',
                                        sendNet,
                                        'outline',
                                        undefined,
                                        net.dhcp === '',
                                    )}
                                </div>
                                <Field label="DNS">
                                    <Input
                                        className={inputClass}
                                        value={net.dns}
                                        onChange={(event) =>
                                            setNet({
                                                ...net,
                                                dns: event.target.value,
                                            })
                                        }
                                    />
                                </Field>
                            </div>
                        )}
                    </CommandCard>
                )}

                {/* Modbus TCP server (BL110/BL1100 only) — to the right of NET. */}
                {isEthernetBoard && (
                    <CommandCard title="Modbus TCP" icon={Server}>
                        <div className="flex items-end gap-2">
                            <div className="grid flex-1 grid-cols-2 gap-2">
                                <Field label="Enable">
                                    <select
                                        className={`${selectClass} w-full`}
                                        value={modbusTcp.enable}
                                        onChange={(event) =>
                                            setModbusTcp({
                                                ...modbusTcp,
                                                enable: event.target.value,
                                            })
                                        }
                                    >
                                        {unreadOption(modbusTcp.enable)}
                                        <option value="1">Enable</option>
                                        <option value="0">Disable</option>
                                    </select>
                                </Field>
                                <Field label="Port">
                                    <Input
                                        className={inputClass}
                                        type="number"
                                        min="1"
                                        max="65535"
                                        value={modbusTcp.port}
                                        onChange={(event) =>
                                            setModbusTcp({
                                                ...modbusTcp,
                                                port: event.target.value,
                                            })
                                        }
                                    />
                                </Field>
                            </div>
                            {actionButton(
                                'SET',
                                'MODBUSTCP',
                                // The raw reply is no longer printed in the card; a toast says
                                // whether the logger took the change.
                                () =>
                                    void send(
                                        'MODBUSTCP',
                                        {
                                            MODBUSTCP: {
                                                cmd: 'SET',
                                                enable: numberValue(
                                                    modbusTcp.enable,
                                                ),
                                                port: numberValue(
                                                    modbusTcp.port,
                                                    502,
                                                ),
                                            },
                                        },
                                        'MODBUSTCP',
                                    ).then((result) => {
                                        if (!result) return;
                                        pushToast(
                                            result.success
                                                ? {
                                                      title: 'Modbus TCP tersimpan',
                                                      variant: 'success',
                                                  }
                                                : {
                                                      title: 'Modbus TCP gagal disimpan',
                                                      description:
                                                          result.message,
                                                      variant: 'error',
                                                  },
                                        );
                                    }),
                                'outline',
                                undefined,
                                modbusTcp.enable === '',
                            )}
                        </div>
                        {/* Read the live register map (GETMAP) so a SCADA configurator can see slot → register/type. */}
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="mt-2 w-full gap-1.5"
                            disabled={!canSend || modbusMapLoading}
                            onClick={loadModbusMap}
                        >
                            {modbusMapLoading ? (
                                <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                                <Table2 className="size-3.5" />
                            )}
                            Baca Register Map
                        </Button>
                    </CommandCard>
                )}

                {/* BL11LEO has neither NET nor SIM — no Ethernet, no cellular modem. Its uplink is
                Iridium SBD, so the schedule card takes the SIM card's slot. Config is written over
                USB (this board has no MQTT), which the serial transport already handles. */}
                {isSatelliteBoard && (
                    <CommandCard title="Jadwal Iridium" icon={Satellite}>
                        {/* No dry-run control: SET always writes dry:0. Rehearsing a schedule is a
                        bench activity done over COM50, not something to leave reachable on a page
                        that configures live units — a device left in dry mode looks like it is
                        transmitting when it is not. */}
                        <div className="grid gap-3 sm:grid-cols-2">
                            <Field label="Penjadwalan">
                                <select
                                    className={`${selectClass} w-full`}
                                    value={leoSend.enabled}
                                    onChange={(event) =>
                                        setLeoSend({
                                            ...leoSend,
                                            enabled: event.target.value,
                                        })
                                    }
                                >
                                    <option value="1">Aktif</option>
                                    <option value="0">Non-Aktif</option>
                                </select>
                            </Field>
                            <Field label="Nilai sensor">
                                <select
                                    className={`${selectClass} w-full`}
                                    value={leoSend.mode}
                                    onChange={(event) =>
                                        setLeoSend({
                                            ...leoSend,
                                            mode: event.target.value,
                                        })
                                    }
                                >
                                    <option value="NOW">NOW</option>
                                    <option value="AVG">AVG</option>
                                </select>
                            </Field>
                        </div>

                        {/* The control is gone but the device can still be in dry mode from an
                        earlier bench session. Say so, otherwise the schedule reads as live when
                        nothing is reaching the satellite. Pressing SET clears it. */}
                        {leoDeviceInDryMode && (
                            <div className="mt-3 flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-[11px] text-amber-600 dark:text-amber-400">
                                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                                <span>
                                    Alat ini sedang dalam mode uji (
                                    <code>dry:1</code>) — payload hanya keluar
                                    ke Serial 1, tidak dikirim ke satelit. Tekan
                                    SET untuk mengaktifkan pengiriman sungguhan.
                                </span>
                            </div>
                        )}

                        {/* pack/roll exist only on LEO_SEND v2. On v1 firmware the row is replaced by
                        a note so the absence is explained rather than looking like a missing feature. */}
                        {leoV2 ? (
                            <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                <Field label="Record per paket (pack)">
                                    <select
                                        className={`${selectClass} w-full`}
                                        value={leoSend.pack}
                                        onChange={(event) =>
                                            setLeoSend({
                                                ...leoSend,
                                                pack: event.target.value,
                                            })
                                        }
                                    >
                                        <option value="1">
                                            1 — satu kredit satu data
                                        </option>
                                        <option value="2">
                                            2 — satu kredit dua data
                                        </option>
                                    </select>
                                </Field>
                                <Field label="Pemasangan record (roll)">
                                    <select
                                        className={`${selectClass} w-full`}
                                        value={leoSend.roll}
                                        disabled={leoPack !== 2}
                                        onChange={(event) =>
                                            setLeoSend({
                                                ...leoSend,
                                                roll: event.target.value,
                                            })
                                        }
                                    >
                                        <option value="0">
                                            Pasangan tetap — hemat
                                        </option>
                                        <option value="1">
                                            Bergulir — tahan paket hilang
                                        </option>
                                    </select>
                                </Field>
                            </div>
                        ) : null}

                        {/* Capture times. The device sorts ascending on SET, so order here is free. */}
                        <div className="mt-4">
                            <div className="mb-2 flex items-center justify-between">
                                <span className="text-xs font-medium">
                                    Jam ambil data
                                </span>
                                <span className="font-mono text-[11px] text-muted-foreground">
                                    {leoTimes.length}/{leoMaxTimes}
                                </span>
                            </div>
                            {leoTimes.length === 0 ? null : (
                                <div className="flex flex-wrap gap-2">
                                    {leoTimes.map((time, index) => (
                                        <div
                                            key={`leo-time-${index}`}
                                            className="flex items-center gap-1 rounded-md border bg-background px-1.5 py-1"
                                        >
                                            <input
                                                type="time"
                                                className="h-6 bg-transparent text-xs outline-none"
                                                value={time}
                                                onChange={(event) =>
                                                    setLeoTimes(
                                                        leoTimes.map((t, i) =>
                                                            i === index
                                                                ? event.target
                                                                      .value
                                                                : t,
                                                        ),
                                                    )
                                                }
                                            />
                                            <button
                                                type="button"
                                                aria-label={`Hapus jam ${time}`}
                                                className="text-muted-foreground hover:text-red-500"
                                                onClick={() =>
                                                    setLeoTimes(
                                                        leoTimes.filter(
                                                            (_, i) =>
                                                                i !== index,
                                                        ),
                                                    )
                                                }
                                            >
                                                <X className="size-3" />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-7 gap-1 text-xs"
                                    disabled={
                                        !canSend ||
                                        leoTimes.length >= leoMaxTimes
                                    }
                                    onClick={() =>
                                        setLeoTimes([...leoTimes, '00:00'])
                                    }
                                >
                                    <Plus className="size-3" /> Tambah jam
                                </Button>
                                {leoTimes.length > 0 && (
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        className="h-7 text-xs text-muted-foreground"
                                        disabled={!canSend}
                                        onClick={() => setLeoTimes([])}
                                    >
                                        Kosongkan
                                    </Button>
                                )}
                            </div>
                        </div>

                        {/* Only shown when the schedule outspends the plan. The always-on projection
                        was removed as clutter; the firmware still accepts a schedule that costs more
                        than the subscription allows, so the over-limit case has to stay visible —
                        otherwise it surfaces on the bill a month later. */}
                        {leoOverBudget && (
                            <div className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-[11px] text-amber-600 dark:text-amber-400">
                                {leoCredits} kredit/hari — melebihi kuota{' '}
                                {LEO_SEND_DAILY_CREDIT_BUDGET} kredit/hari.
                            </div>
                        )}

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                            {actionButton('SET', 'LEO_SEND', sendLeoSend)}
                            {actionButton('TEST', 'LEO_SEND', sendLeoTest)}
                        </div>
                        {responses.LEO_SEND && (
                            <p
                                className={`mt-2 text-xs ${
                                    responses.LEO_SEND.success
                                        ? 'text-emerald-600'
                                        : 'text-red-600'
                                }`}
                            >
                                {resultText(responses.LEO_SEND)}
                            </p>
                        )}
                    </CommandCard>
                )}

                {/* BL11 (cellular) has no NET; the SIM/APN card takes its place. The raw response box is
                intentionally omitted — SIM SET replies {"SIMSET":{"status":"PROSESS"}} then {STATUS:1},
                which we surface as a toast rather than a JSON dump. */}
                {isCellularBoard && (
                    <CommandCard title="SIM" icon={Wifi}>
                        {/* APN | Koneksi on top; SET sits mepet to the right of Koneksi. */}
                        <div className="grid gap-3 sm:grid-cols-2">
                            <Field label="APN">
                                <Input
                                    className={inputClass}
                                    value={simApn}
                                    onChange={(event) =>
                                        setSimApn(event.target.value)
                                    }
                                />
                            </Field>
                            <div className="flex items-end gap-2">
                                <div className="flex-1">
                                    <Field label="Koneksi">
                                        <select
                                            className={`${selectClass} w-full`}
                                            value={simNetmode}
                                            onChange={(event) =>
                                                setSimNetmode(
                                                    event.target.value,
                                                )
                                            }
                                        >
                                            {unreadOption(simNetmode)}
                                            <option value="AUTO">AUTO</option>
                                            <option value="4G">4G</option>
                                            <option value="3G">3G</option>
                                            <option value="2G">2G</option>
                                        </select>
                                    </Field>
                                </div>
                                {actionButton(
                                    'SET',
                                    'SIM',
                                    sendSim,
                                    'outline',
                                    undefined,
                                    simNetmode === '',
                                )}
                            </div>
                        </div>
                        {/* Live status readout from the last SIM GET: registration, signal (CSQ 0–31), radio tech. */}
                        {simInfo && (
                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                {simInfo.status && (
                                    <span>
                                        Status:{' '}
                                        <span
                                            className={
                                                simInfo.status.toUpperCase() ===
                                                'ON'
                                                    ? 'font-medium text-emerald-600 dark:text-emerald-400'
                                                    : 'font-medium text-muted-foreground'
                                            }
                                        >
                                            {simInfo.status}
                                        </span>
                                    </span>
                                )}
                                {simInfo.csq !== undefined && (
                                    <span>
                                        Sinyal:{' '}
                                        <span className="font-medium text-foreground">
                                            {simInfo.csq === 99
                                                ? '—'
                                                : `${simInfo.csq}/31`}
                                        </span>
                                    </span>
                                )}
                                {simInfo.rat && (
                                    <span>
                                        Jaringan:{' '}
                                        <span className="font-medium text-foreground">
                                            {simInfo.rat}
                                        </span>
                                    </span>
                                )}
                            </div>
                        )}
                    </CommandCard>
                )}

                <CommandCard title="RTC" icon={Clock}>
                    {/* Date | Time on top; Timezone (under Date) with SET mepet to its right. */}
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Date">
                            <Input
                                className={inputClass}
                                type="date"
                                value={rtc.date}
                                onChange={(event) =>
                                    setRtc({ ...rtc, date: event.target.value })
                                }
                            />
                        </Field>
                        <Field label="Time">
                            <Input
                                className={inputClass}
                                type="time"
                                step="1"
                                value={rtc.time}
                                onChange={(event) =>
                                    setRtc({ ...rtc, time: event.target.value })
                                }
                            />
                        </Field>
                        <div className="flex items-end gap-2">
                            <div className="flex-1">
                                <Field label="Timezone">
                                    <Input
                                        className={inputClass}
                                        value={rtc.timezone}
                                        onChange={(event) =>
                                            setRtc({
                                                ...rtc,
                                                timezone: event.target.value,
                                            })
                                        }
                                    />
                                </Field>
                            </div>
                            {actionButton(
                                'SET',
                                'RTC',
                                () =>
                                    send(
                                        'RTC',
                                        { RTC: { command: 'SET', ...rtc } },
                                        'RTC',
                                    ),
                                'outline',
                                undefined,
                                rtc.date === '' || rtc.time === '',
                            )}
                        </div>
                    </div>
                </CommandCard>

                {/* Telemetry publish intervals — SENT_60S and SENT_1S share one card, stacked.
                Both this card and Router need firmware 2.2.3+. */}
                {telemetrySupported && (
                    <CommandCard title="Telemetry" icon={Timer}>
                        <div className="grid gap-3">
                            {(
                                [
                                    ['SENT_60S', 's60', 'Telemetry 60 Detik'],
                                    ['SENT_1S', 's1', 'Telemetry 1 Detik'],
                                ] as const
                            ).map(([module, field, label]) => (
                                <div
                                    key={module}
                                    className="flex items-end gap-2"
                                >
                                    <div className="flex-1">
                                        <Field label={label}>
                                            <select
                                                className={`${selectClass} w-full`}
                                                value={telemetry[field]}
                                                onChange={(event) =>
                                                    setTelemetry({
                                                        ...telemetry,
                                                        [field]:
                                                            event.target.value,
                                                    })
                                                }
                                            >
                                                {unreadOption(telemetry[field])}
                                                <option value="1">
                                                    Enable
                                                </option>
                                                <option value="0">
                                                    Disable
                                                </option>
                                            </select>
                                        </Field>
                                    </div>
                                    {actionButton(
                                        'SET',
                                        module,
                                        () =>
                                            sendTelemetry(
                                                module,
                                                telemetry[field],
                                            ),
                                        'outline',
                                        undefined,
                                        telemetry[field] === '',
                                    )}
                                </div>
                            ))}
                        </div>
                    </CommandCard>
                )}

                {/* STARLINK (BL-1) — dish readings the logger collects over its own link. */}
                {isBl1Board && (
                    <CommandCard
                        title="Starlink"
                        icon={Satellite}
                        className="lg:col-span-3"
                    >
                        <div className="grid gap-4">
                            <div className="flex items-end gap-2">
                                <div className="max-w-xs flex-1">
                                    <Field label="Enable">
                                        <select
                                            className={`${selectClass} w-full`}
                                            value={starlink.enable}
                                            onChange={(event) =>
                                                setStarlink({
                                                    ...starlink,
                                                    enable: event.target.value,
                                                })
                                            }
                                        >
                                            {unreadOption(starlink.enable)}
                                            <option value="1">Enable</option>
                                            <option value="0">Disable</option>
                                        </select>
                                    </Field>
                                </div>
                                {actionButton(
                                    'SET',
                                    'STARLINK',
                                    sendStarlink,
                                    'outline',
                                    undefined,
                                    starlink.enable === '',
                                )}
                            </div>
                            <div>
                                <p className="mb-1.5 text-xs font-medium">
                                    Data yang diambil
                                </p>
                                <div className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
                                    {STARLINK_ITEMS.map(
                                        ({ key, label, unit }) => {
                                            const value = starlink.values[key];
                                            return (
                                                <label
                                                    key={key}
                                                    className="flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs hover:bg-accent"
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={
                                                            starlink.items[
                                                                key
                                                            ] === '1'
                                                        }
                                                        onChange={(event) =>
                                                            setStarlink({
                                                                ...starlink,
                                                                items: {
                                                                    ...starlink.items,
                                                                    [key]: event
                                                                        .target
                                                                        .checked
                                                                        ? '1'
                                                                        : '0',
                                                                },
                                                            })
                                                        }
                                                    />
                                                    <span className="flex-1">
                                                        {label}
                                                    </span>
                                                    <span className="font-mono text-muted-foreground">
                                                        {value === undefined ||
                                                        value === null
                                                            ? '—'
                                                            : key ===
                                                                'status_akun'
                                                              ? (STARLINK_ACCOUNT_STATUS[
                                                                    value
                                                                ] ??
                                                                `Kode ${value}`)
                                                              : `${value}${unit ? ` ${unit}` : ''}`}
                                                    </span>
                                                </label>
                                            );
                                        },
                                    )}
                                </div>
                                <p className="mt-2 text-[11px] text-muted-foreground">
                                    Nilai diperbarui sekali per menit. Data yang
                                    dimatikan hilang dari daftar sensor dan Data
                                    Map; data yang baru dinyalakan mengisi slot
                                    kosong pertama.
                                </p>
                            </div>
                        </div>
                    </CommandCard>
                )}

                {/* ROUTER — cellular router polled over RS485 Modbus RTU. Parameters use the same
                shape and data types as an RS485 sensor. Disabled → only the Enable selector. */}
                {routerSupported && (
                    <CommandCard
                        title="Router"
                        icon={RouterIcon}
                        className={routerEnabled ? 'lg:col-span-3' : undefined}
                    >
                        {!routerEnabled ? (
                            // Disabled / unread: a regular one-column card, SET beside the switch.
                            <div className="flex items-end gap-2">
                                <div className="flex-1">
                                    {routerEnableField}
                                </div>
                                {routerSetButton}
                            </div>
                        ) : (
                            // Enabled: full row — connection settings, then parameters, then SET.
                            <>
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                                    {routerEnableField}
                                    <Field label="Slave ID">
                                        <Input
                                            className={inputClass}
                                            type="number"
                                            min="1"
                                            max="247"
                                            value={router.slave}
                                            onChange={(event) =>
                                                setRouter({
                                                    ...router,
                                                    slave: event.target.value,
                                                })
                                            }
                                        />
                                    </Field>
                                    <Field label="Function Code">
                                        <select
                                            className={`${selectClass} w-full`}
                                            value={router.fn}
                                            onChange={(event) =>
                                                setRouter({
                                                    ...router,
                                                    fn: event.target.value,
                                                })
                                            }
                                        >
                                            <option value="3">03 (HR)</option>
                                            <option value="4">04 (IR)</option>
                                        </select>
                                    </Field>
                                    <Field label="Baudrate">
                                        <select
                                            className={`${selectClass} w-full`}
                                            value={router.baudrate}
                                            onChange={(event) =>
                                                setRouter({
                                                    ...router,
                                                    baudrate:
                                                        event.target.value,
                                                })
                                            }
                                        >
                                            {ROUTER_BAUDRATES.map((rate) => (
                                                <option key={rate} value={rate}>
                                                    {rate}
                                                </option>
                                            ))}
                                        </select>
                                    </Field>
                                    <Field label="Format">
                                        <select
                                            className={`${selectClass} w-full`}
                                            value={router.format}
                                            onChange={(event) =>
                                                setRouter({
                                                    ...router,
                                                    format: event.target.value,
                                                })
                                            }
                                        >
                                            {ROUTER_FORMATS.map((format) => (
                                                <option
                                                    key={format}
                                                    value={format}
                                                >
                                                    {format}
                                                </option>
                                            ))}
                                        </select>
                                    </Field>
                                    {/* pct_range: the two reference points the firmware maps the signal onto 0–100%. */}
                                    <Field label="Rentang % atas">
                                        <Input
                                            className={inputClass}
                                            type="number"
                                            step="any"
                                            value={router.pctHigh}
                                            onChange={(event) =>
                                                setRouter({
                                                    ...router,
                                                    pctHigh: event.target.value,
                                                })
                                            }
                                        />
                                    </Field>
                                    <Field label="Rentang % bawah">
                                        <Input
                                            className={inputClass}
                                            type="number"
                                            step="any"
                                            value={router.pctLow}
                                            onChange={(event) =>
                                                setRouter({
                                                    ...router,
                                                    pctLow: event.target.value,
                                                })
                                            }
                                        />
                                    </Field>
                                </div>

                                <div className="space-y-2 rounded-md border bg-muted/30 p-3">
                                    <div className="flex items-center justify-between">
                                        <p className="text-xs font-semibold text-muted-foreground uppercase">
                                            Parameter ({router.params.length})
                                        </p>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="h-7 gap-1"
                                            onClick={() =>
                                                setRouter({
                                                    ...router,
                                                    params: [
                                                        ...router.params,
                                                        emptyRouterParam(),
                                                    ],
                                                })
                                            }
                                        >
                                            <Plus className="size-3.5" /> Tambah
                                            parameter
                                        </Button>
                                    </div>
                                    <div className="hidden gap-2 text-[11px] font-medium text-muted-foreground sm:grid sm:grid-cols-[minmax(0,1.2fr)_4.5rem_4.5rem_5rem_minmax(0,1.6fr)_2.25rem]">
                                        <span>Nama</span>
                                        <span>Scale</span>
                                        <span>Satuan</span>
                                        <span>Address</span>
                                        <span>Tipe Data (dtype)</span>
                                        <span />
                                    </div>
                                    {router.params.map((param, i) => (
                                        <div
                                            key={i}
                                            className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1.2fr)_4.5rem_4.5rem_5rem_minmax(0,1.6fr)_2.25rem]"
                                        >
                                            <Input
                                                aria-label={`Nama parameter ${i + 1}`}
                                                placeholder="Nama"
                                                value={param.name}
                                                onChange={(event) =>
                                                    updateRouterParam(i, {
                                                        name: event.target
                                                            .value,
                                                    })
                                                }
                                            />
                                            <Input
                                                aria-label={`Scale parameter ${i + 1}`}
                                                placeholder="Scale"
                                                inputMode="decimal"
                                                value={param.scale}
                                                onChange={(event) =>
                                                    updateRouterParam(i, {
                                                        scale: event.target
                                                            .value,
                                                    })
                                                }
                                            />
                                            <Input
                                                aria-label={`Satuan parameter ${i + 1}`}
                                                placeholder="Satuan"
                                                value={param.unit}
                                                onChange={(event) =>
                                                    updateRouterParam(i, {
                                                        unit: event.target
                                                            .value,
                                                    })
                                                }
                                            />
                                            <Input
                                                aria-label={`Address parameter ${i + 1}`}
                                                placeholder="Address"
                                                type="number"
                                                min={0}
                                                max={65535}
                                                value={param.address}
                                                onChange={(event) =>
                                                    updateRouterParam(i, {
                                                        address:
                                                            event.target.value,
                                                    })
                                                }
                                            />
                                            <div className="col-span-2 min-w-0 sm:col-span-1">
                                                <DtypeSelect
                                                    value={param.dtype}
                                                    onChange={(code) =>
                                                        updateRouterParam(i, {
                                                            dtype: code,
                                                        })
                                                    }
                                                />
                                            </div>
                                            <Button
                                                type="button"
                                                size="icon"
                                                variant="ghost"
                                                aria-label={`Hapus parameter ${i + 1}`}
                                                className="size-9 text-red-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"
                                                disabled={
                                                    router.params.length <= 1
                                                }
                                                onClick={() =>
                                                    setRouter({
                                                        ...router,
                                                        params: router.params.filter(
                                                            (_, idx) =>
                                                                idx !== i,
                                                        ),
                                                    })
                                                }
                                            >
                                                <Trash2 className="size-3.5" />
                                            </Button>
                                        </div>
                                    ))}
                                </div>

                                {/* Live readout on the left, SET bottom-right: it sends everything above. */}
                                <div className="flex items-end justify-between gap-2">
                                    <div className="flex min-w-0 flex-wrap gap-1.5 text-xs">
                                        {routerReading && (
                                            <>
                                                {routerReading.values.map(
                                                    (v) => (
                                                        <Badge
                                                            key={v.name}
                                                            variant="outline"
                                                            className="tabular-nums"
                                                        >
                                                            {v.name}: {v.value}{' '}
                                                            {v.unit}
                                                        </Badge>
                                                    ),
                                                )}
                                                {routerReading.pct !== null && (
                                                    <Badge
                                                        variant="outline"
                                                        className="tabular-nums"
                                                    >
                                                        Sinyal{' '}
                                                        {routerReading.pct}%
                                                    </Badge>
                                                )}
                                                {routerReading.valid !==
                                                    null && (
                                                    <Badge
                                                        variant="outline"
                                                        className={
                                                            routerReading.valid
                                                                ? 'text-emerald-600'
                                                                : 'text-red-600'
                                                        }
                                                    >
                                                        {routerReading.valid
                                                            ? 'Data valid'
                                                            : 'Data tidak valid'}
                                                    </Badge>
                                                )}
                                            </>
                                        )}
                                    </div>
                                    {routerSetButton}
                                </div>
                            </>
                        )}
                    </CommandCard>
                )}
            </>
        );

        // Logs tab: just the FTP System Logs card, no tab bar.
        if (ftpOnly) {
            return (
                <CommandCard
                    title="FTP System Logs"
                    description="READLOGS dan GETLOG untuk black-box recorder."
                    icon={UploadCloud}
                    result={responses.FTP_LOGS}
                >
                    <Field label="Log file">
                        <Input
                            className={inputClass}
                            value={ftpLogFile}
                            onChange={(event) =>
                                setFtpLogFile(event.target.value)
                            }
                        />
                    </Field>
                    <ButtonRow>
                        {actionButton('READLOGS', 'FTP_LOGS', () =>
                            send(
                                'FTP',
                                { FTP: { cmd: 'READLOGS' } },
                                'FTP_LOGS',
                            ),
                        )}
                        {actionButton('GETLOG', 'FTP_LOGS', () =>
                            send(
                                'FTP',
                                { FTP: { cmd: 'GETLOG', f: ftpLogFile } },
                                'FTP_LOGS',
                            ),
                        )}
                    </ButtonRow>
                </CommandCard>
            );
        }

        // System tab: POWER (live INA219 read) + POWER_CAL (per-rail calibration), no tab bar.
        if (powerOnly) {
            return (
                <div className="grid gap-4 lg:grid-cols-2">
                    <CommandCard
                        title="POWER"
                        description="Baca INA219 live: battery, 5V, 12V, 24V."
                        icon={Power}
                        result={responses.POWER}
                    >
                        <ButtonRow>
                            {actionButton('READ', 'POWER', () =>
                                send(
                                    'POWER',
                                    { POWER: { cmd: 'READ' } },
                                    'POWER',
                                ),
                            )}
                        </ButtonRow>
                    </CommandCard>

                    <CommandCard
                        title="POWER_CAL"
                        description="Kalibrasi INA219 per rail."
                        icon={Cpu}
                        result={responses.POWER_CAL}
                    >
                        <div className="grid gap-3 sm:grid-cols-3">
                            <Field label="Sensor">
                                <select
                                    className={selectClass}
                                    value={powerCal.sensor}
                                    onChange={(event) =>
                                        setPowerCal({
                                            ...powerCal,
                                            sensor: event.target.value,
                                        })
                                    }
                                >
                                    {powerCalSensors.map((sensor) => (
                                        <option key={sensor} value={sensor}>
                                            {sensor}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                            <Field label="v_ref">
                                <Input
                                    className={inputClass}
                                    type="number"
                                    step="0.001"
                                    value={powerCal.vRef}
                                    onChange={(event) =>
                                        setPowerCal({
                                            ...powerCal,
                                            vRef: event.target.value,
                                        })
                                    }
                                />
                            </Field>
                            <Field label="i_ref">
                                <Input
                                    className={inputClass}
                                    type="number"
                                    step="0.001"
                                    value={powerCal.iRef}
                                    onChange={(event) =>
                                        setPowerCal({
                                            ...powerCal,
                                            iRef: event.target.value,
                                        })
                                    }
                                />
                            </Field>
                        </div>
                        <ButtonRow>
                            {actionButton('SET', 'POWER_CAL', sendPowerCalSet)}
                            {actionButton('GET', 'POWER_CAL', () =>
                                send(
                                    'POWER_CAL',
                                    { POWER_CAL: { cmd: 'GET' } },
                                    'POWER_CAL',
                                ),
                            )}
                            {actionButton(
                                'RST',
                                'POWER_CAL',
                                () =>
                                    send(
                                        'POWER_CAL',
                                        { POWER_CAL: { cmd: 'RST' } },
                                        'POWER_CAL',
                                    ),
                                'destructive',
                                'Reset semua kalibrasi INA219 ke default?',
                            )}
                        </ButtonRow>
                    </CommandCard>

                    {/* Confirmation popup for the POWER_CAL RST action. */}
                    <AlertDialog
                        open={confirmDialog !== null}
                        onOpenChange={(open) => {
                            if (!open) setConfirmDialog(null);
                        }}
                    >
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>Konfirmasi</AlertDialogTitle>
                                <AlertDialogDescription>
                                    {confirmDialog?.message}
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel>Batal</AlertDialogCancel>
                                <AlertDialogAction
                                    onClick={() => {
                                        const action = confirmDialog?.onConfirm;
                                        setConfirmDialog(null);
                                        action?.();
                                    }}
                                >
                                    Ya, lanjutkan
                                </AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                </div>
            );
        }

        // Mode tab "Device Configuration": I/O controls (Power Output, Sensor Door, Alert) on top,
        // then NET/SIM + Modbus TCP + RTC. The card's Sync button pulls all of it via loadIo.
        if (ioRow) {
            // Manual-sync card (logger detail → Mode tab): the whole form stays visible but
            // disabled until a sync has pulled the real values off the logger, so the defaults
            // in state can never be edited — or SET back to the device — before they are read.
            const ioLocked = manualSync && !ioSynced;
            return (
                <div className="space-y-4">
                    {!canSend && (
                        <Badge
                            variant="outline"
                            className="mb-3 w-fit text-red-600"
                        >
                            Device identifier kosong — kirim command butuh
                            device terhubung.
                        </Badge>
                    )}
                    {ioLocked && (
                        <div className="flex items-center gap-2 rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
                            <RefreshCw className="size-4 shrink-0" />
                            <span>
                                Konfigurasi belum disinkronkan — nilai di bawah
                                belum tentu sama dengan perangkat. Tekan{' '}
                                <span className="font-medium">Sync</span> di
                                kanan atas untuk membaca dari logger sebelum
                                mengubah.
                            </span>
                        </div>
                    )}
                    {/* fieldset[disabled] mematikan seluruh select/input/button di dalamnya dalam
                        satu langkah — tidak perlu meneruskan flag ke tiap kartu. */}
                    <fieldset
                        disabled={ioLocked}
                        className={`min-w-0 space-y-4 ${ioLocked ? 'pointer-events-none opacity-50 select-none' : ''}`}
                    >
                        {!isBl1Board && (
                            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                {ioCards}
                            </div>
                        )}
                        <div className="grid gap-4 lg:grid-cols-3">
                            {deviceConfigRow}
                        </div>
                    </fieldset>

                    {/* ══════ Modbus TCP Register Map (GETMAP) popup ══════ */}
                    <Dialog
                        open={modbusMapOpen}
                        onOpenChange={setModbusMapOpen}
                    >
                        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
                            <DialogHeader>
                                <DialogTitle className="flex items-center gap-2">
                                    <Table2 className="size-5" /> Modbus TCP
                                    Register Map
                                </DialogTitle>
                            </DialogHeader>

                            <div className="py-1">
                                {modbusMapLoading ? (
                                    <div className="flex flex-col items-center gap-3 py-10">
                                        <Loader2 className="size-8 animate-spin text-muted-foreground" />
                                        <p className="text-sm text-muted-foreground">
                                            Membaca register map dari device…
                                        </p>
                                    </div>
                                ) : modbusMapError ? (
                                    <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-6 text-center">
                                        <CircleAlert className="mx-auto size-8 text-destructive/70" />
                                        <p className="mt-2 text-sm text-destructive">
                                            {modbusMapError}
                                        </p>
                                    </div>
                                ) : modbusMap ? (
                                    <div className="max-h-[60vh] overflow-y-auto rounded-lg border">
                                        <table className="w-full text-sm">
                                            <thead className="sticky top-0 z-20 bg-muted text-xs text-muted-foreground">
                                                <tr>
                                                    <th className="px-3 py-2 text-left font-medium">
                                                        Slot
                                                    </th>
                                                    <th className="px-3 py-2 text-left font-medium">
                                                        Nama
                                                    </th>
                                                    <th className="px-3 py-2 text-left font-medium">
                                                        Tipe
                                                    </th>
                                                    <th className="px-3 py-2 text-right font-medium">
                                                        Alamat
                                                    </th>
                                                    <th className="px-3 py-2 text-right font-medium">
                                                        Register
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {(modbusMap.fixed ?? [])
                                                    .length > 0 && (
                                                    <tr className="border-t bg-muted/40">
                                                        <td
                                                            colSpan={5}
                                                            className="px-3 py-1.5 text-xs font-medium text-muted-foreground"
                                                        >
                                                            Register Sistem
                                                        </td>
                                                    </tr>
                                                )}
                                                {[...(modbusMap.fixed ?? [])]
                                                    .sort((a, b) => a.a - b.a)
                                                    .map((reg) => (
                                                        <tr
                                                            key={`fixed-${reg.a}`}
                                                            className="border-t"
                                                        >
                                                            <td className="px-3 py-2 text-center font-mono text-muted-foreground">
                                                                —
                                                            </td>
                                                            <td className="px-3 py-2 font-medium">
                                                                {reg.n}
                                                            </td>
                                                            <td className="px-3 py-2">
                                                                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                                                                    {reg.t}
                                                                </span>
                                                            </td>
                                                            <td className="px-3 py-2 text-right font-mono">
                                                                {reg.a}
                                                            </td>
                                                            <td className="px-3 py-2 text-right font-mono text-muted-foreground">
                                                                {reg.r}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                {(modbusMap.slots ?? [])
                                                    .length > 0 && (
                                                    <tr className="border-t bg-muted/40">
                                                        <td
                                                            colSpan={5}
                                                            className="px-3 py-1.5 text-xs font-medium text-muted-foreground"
                                                        >
                                                            Slot Sensor
                                                        </td>
                                                    </tr>
                                                )}
                                                {[...(modbusMap.slots ?? [])]
                                                    .sort((a, b) => a.a - b.a)
                                                    .map((slot) => (
                                                        <tr
                                                            key={`slot-${slot.s}`}
                                                            className="border-t"
                                                        >
                                                            <td className="px-3 py-2 font-mono text-muted-foreground">
                                                                {slot.s}
                                                            </td>
                                                            <td className="px-3 py-2 font-medium">
                                                                {slot.n}
                                                            </td>
                                                            <td className="px-3 py-2">
                                                                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                                                                    {slot.t}
                                                                </span>
                                                            </td>
                                                            <td className="px-3 py-2 text-right font-mono">
                                                                {slot.a}
                                                            </td>
                                                            <td className="px-3 py-2 text-right font-mono text-muted-foreground">
                                                                {slot.r}
                                                            </td>
                                                        </tr>
                                                    ))}
                                            </tbody>
                                        </table>
                                    </div>
                                ) : null}
                            </div>

                            <DialogFooter className="gap-2 sm:gap-2">
                                <Button
                                    variant="outline"
                                    onClick={() => setModbusMapOpen(false)}
                                >
                                    Tutup
                                </Button>
                                {!modbusMapLoading && (
                                    <Button
                                        variant="outline"
                                        className="gap-1.5"
                                        onClick={loadModbusMap}
                                        disabled={!canSend}
                                    >
                                        <RefreshCw className="size-4" /> Refresh
                                    </Button>
                                )}
                            </DialogFooter>
                        </DialogContent>
                    </Dialog>

                    {syncState && (
                        <SyncProgressOverlay
                            data={syncState}
                            overallProgress={syncOverall}
                            stepProgress={syncProgress}
                            onCancel={cancelSync}
                        />
                    )}

                    {/* Styled confirmation popup for actionButtons that require a confirm. */}
                    <AlertDialog
                        open={confirmDialog !== null}
                        onOpenChange={(open) => {
                            if (!open) setConfirmDialog(null);
                        }}
                    >
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>Konfirmasi</AlertDialogTitle>
                                <AlertDialogDescription>
                                    {confirmDialog?.message}
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel>Batal</AlertDialogCancel>
                                <AlertDialogAction
                                    onClick={() => {
                                        const action = confirmDialog?.onConfirm;
                                        setConfirmDialog(null);
                                        action?.();
                                    }}
                                >
                                    Ya, lanjutkan
                                </AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                </div>
            );
        }

        // Sensors tab: just the Data Map card, minimalist, no tab bar.
        if (mapOnly) {
            return (
                <div className="space-y-3">
                    {!canSend && (
                        <Badge variant="outline" className="w-fit text-red-600">
                            Device identifier kosong — kirim command butuh
                            device terhubung.
                        </Badge>
                    )}
                    {mapBody}

                    {/* Styled confirmation popup for the Reset action. */}
                    <AlertDialog
                        open={confirmDialog !== null}
                        onOpenChange={(open) => {
                            if (!open) setConfirmDialog(null);
                        }}
                    >
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>Konfirmasi</AlertDialogTitle>
                                <AlertDialogDescription>
                                    {confirmDialog?.message}
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel>Batal</AlertDialogCancel>
                                <AlertDialogAction
                                    onClick={() => {
                                        const action = confirmDialog?.onConfirm;
                                        setConfirmDialog(null);
                                        action?.();
                                    }}
                                >
                                    Ya, lanjutkan
                                </AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                </div>
            );
        }

        return (
            <div className="flex flex-col gap-4">
                {!canSend && (
                    <Badge variant="outline" className="w-fit text-red-600">
                        Device identifier kosong — kirim command butuh device
                        terhubung.
                    </Badge>
                )}

                <Tabs value={activeTab} onValueChange={handleTabChange}>
                    <TabsList className="flex h-auto flex-wrap justify-start">
                        {shownTabs.includes('system') && (
                            <TabsTrigger value="system">System</TabsTrigger>
                        )}
                        {shownTabs.includes('network') && (
                            <TabsTrigger value="network">Network</TabsTrigger>
                        )}
                        {shownTabs.includes('io') && (
                            <TabsTrigger value="io">I/O</TabsTrigger>
                        )}
                        {shownTabs.includes('power') && (
                            <TabsTrigger value="power">Power</TabsTrigger>
                        )}
                        {shownTabs.includes('logs') && (
                            <TabsTrigger value="logs">Logs</TabsTrigger>
                        )}
                        {shownTabs.includes('ews') && (
                            <TabsTrigger value="ews">EWS</TabsTrigger>
                        )}
                        {shownTabs.includes('gcm') && (
                            <TabsTrigger value="gcm">GCM</TabsTrigger>
                        )}
                        {shownTabs.includes('logicout') && (
                            <TabsTrigger value="logicout">
                                Digital Output
                            </TabsTrigger>
                        )}
                        {shownTabs.includes('map') && (
                            <TabsTrigger value="map">Data Map</TabsTrigger>
                        )}
                        {extraTabs.map((tab) => (
                            <TabsTrigger key={tab.value} value={tab.value}>
                                {tab.label}
                            </TabsTrigger>
                        ))}
                    </TabsList>

                    {/* NET / SIM / Modbus TCP / RTC moved to the Mode tab's Device Configuration row (ioRow). */}

                    <TabsContent
                        value="io"
                        className="mt-4 grid gap-4 lg:grid-cols-2"
                    >
                        {/* AWLR_PUMP renamed to GCM_PUMP (spec §3.17) — see the GCM tab. */}
                        {ioCards}
                    </TabsContent>

                    {/* POWER + POWER_CAL moved to the System tab (powerOnly).
                        FTP System Logs moved to the Logs tab (ftpOnly). */}

                    <TabsContent value="ews" className="mt-4 grid gap-4">
                        <CommandCard
                            title="EWS Module"
                            description=""
                            icon={Siren}
                        >
                            <div className="space-y-3 rounded-md border border-border/60 p-3">
                                <div className="flex items-center justify-between gap-3">
                                    <Label className="text-xs font-semibold text-muted-foreground uppercase">
                                        Enable / Disable
                                    </Label>
                                    <div className="flex items-center gap-2">
                                        {/* Output destination sits beside the toggle and is picked
                                            BEFORE enabling: the enable=1 SET is what commits it, so
                                            it locks (greys out) the moment EWS is on. To change it,
                                            disable EWS, pick again, enable. */}
                                        {ewsOutAvailable && (
                                            <div
                                                role="radiogroup"
                                                aria-label="Output level siaga EWS"
                                                className="flex items-center overflow-hidden rounded-md border border-input"
                                            >
                                                {EWS_OUT_OPTIONS.map(
                                                    ({
                                                        value,
                                                        icons,
                                                        hint,
                                                    }) => {
                                                        const active =
                                                            ewsOutMode ===
                                                            value;
                                                        const locked =
                                                            ewsEnable ||
                                                            !canSend ||
                                                            loading === 'EWS' ||
                                                            (value ===
                                                                'ONLINE' &&
                                                                gcmWarnEnabled);
                                                        return (
                                                            <button
                                                                key={value}
                                                                type="button"
                                                                role="radio"
                                                                aria-checked={
                                                                    active
                                                                }
                                                                aria-label={
                                                                    hint
                                                                }
                                                                title={
                                                                    ewsEnable
                                                                        ? `${hint} — matikan EWS dulu untuk mengubah`
                                                                        : hint
                                                                }
                                                                disabled={
                                                                    locked
                                                                }
                                                                onClick={() =>
                                                                    setEwsOutputMode(
                                                                        value,
                                                                    )
                                                                }
                                                                // w-11, not padding: BOTH's two
                                                                // icons would otherwise make it
                                                                // the widest button in the group.
                                                                className={`flex h-7 w-11 items-center justify-center gap-0.5 transition-colors disabled:cursor-not-allowed ${
                                                                    active
                                                                        ? 'bg-primary text-primary-foreground disabled:opacity-40'
                                                                        : 'text-muted-foreground hover:bg-muted disabled:opacity-30'
                                                                }`}
                                                            >
                                                                {icons.map(
                                                                    (
                                                                        Icon,
                                                                        index,
                                                                    ) => (
                                                                        <Icon
                                                                            key={
                                                                                index
                                                                            }
                                                                            className="size-3.5"
                                                                        />
                                                                    ),
                                                                )}
                                                            </button>
                                                        );
                                                    },
                                                )}
                                            </div>
                                        )}
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={ewsEnable === true}
                                            aria-label="Enable EWS"
                                            aria-busy={
                                                ewsEnablePending !== null
                                            }
                                            aria-describedby={
                                                ewsEnable === null
                                                    ? 'ews-enable-unknown'
                                                    : undefined
                                            }
                                            disabled={
                                                !canSend || loading === 'EWS'
                                            }
                                            onClick={() =>
                                                toggleEwsEnable(
                                                    ewsEnable !== true,
                                                )
                                            }
                                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${ewsEnable === true ? 'bg-emerald-500' : ewsEnable === null ? 'border border-dashed border-muted-foreground/50 bg-transparent' : 'bg-input'}`}
                                        >
                                            {/* The knob becomes the spinner while the device is
                                                deciding — the click is visibly acknowledged without
                                                the switch claiming a state it hasn't got yet. */}
                                            {ewsEnablePending !== null ? (
                                                <Loader2
                                                    className={`size-3.5 animate-spin transition-transform ${ewsEnable === true ? 'translate-x-4.5 text-white' : 'translate-x-1 text-muted-foreground'}`}
                                                />
                                            ) : ewsEnable === null ? (
                                                // Unknown: an empty dashed track with the knob
                                                // parked in the middle, so it can't be mistaken for
                                                // either position.
                                                <span className="inline-block size-3 translate-x-3 rounded-full bg-muted-foreground/40" />
                                            ) : (
                                                <span
                                                    className={`inline-block size-4 transform rounded-full bg-white shadow transition-transform ${ewsEnable ? 'translate-x-4' : 'translate-x-0.5'}`}
                                                />
                                            )}
                                        </button>
                                    </div>
                                </div>
                                {/* The switch says whether a sirine is armed in the field. Until a
                                    GET has been read back we don't know, and saying nothing is
                                    safer than showing "off" as though it were a fact. */}
                                {ewsEnable === null &&
                                    ewsEnablePending === null && (
                                        <p
                                            id="ews-enable-unknown"
                                            className="text-xs text-muted-foreground"
                                        >
                                            Status EWS belum dibaca dari logger.
                                            Tekan Sync untuk melihat kondisi
                                            sebenarnya — menekan toggle sekarang
                                            akan mengaktifkan EWS.
                                        </p>
                                    )}
                                {/* Why the wait: with out MODULE/BOTH the firmware talks to the
                                    module before answering, so say so rather than leaving the
                                    operator watching a silent spinner for 15 seconds. */}
                                {ewsEnablePending !== null && (
                                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                        <Loader2 className="size-3.5 shrink-0 animate-spin" />
                                        {ewsEnablePending
                                            ? ewsUsesModule
                                                ? 'Mengaktifkan — firmware mengirim Cek ke modul dulu, balasan bisa sampai 15 detik.'
                                                : 'Mengaktifkan — menunggu balasan logger.'
                                            : 'Menonaktifkan — menunggu balasan logger.'}
                                    </p>
                                )}
                                {ewsEnable && ewsOutVersionMismatch && (
                                    <p className="text-xs text-amber-600">
                                        Device melaporkan output{' '}
                                        <span className="font-medium">
                                            {ewsOutMode}
                                        </span>
                                        , tetapi firmware{' '}
                                        {logger.firmwareVersion ??
                                            'tidak diketahui'}{' '}
                                        di bawah v2.1.3 — pilihan output tidak
                                        ditampilkan. Update firmware untuk
                                        mengubahnya dari sini.
                                    </p>
                                )}
                                {ewsEnable && ewsUsesModule && (
                                    <Field label="RS232 Channel">
                                        <select
                                            className={`${selectClass} w-full`}
                                            value={ewsCh}
                                            disabled={
                                                !canSend || loading === 'EWS'
                                            }
                                            onChange={(event) =>
                                                setEwsChannel(
                                                    event.target.value,
                                                )
                                            }
                                        >
                                            <option value="1">Channel 1</option>
                                            <option
                                                value="2"
                                                disabled={variant !== 'BL1100'}
                                            >
                                                Channel 2
                                            </option>
                                        </select>
                                    </Field>
                                )}
                            </div>

                            {/* The rest of the EWS settings only appear once the module is enabled
                                (toggle on, or a sync that reports enable=1). */}
                            {ewsEnable && (
                                <>
                                    <div className="space-y-3 rounded-md border border-border/60 p-3">
                                        <Label className="text-xs font-semibold text-muted-foreground uppercase">
                                            Mode
                                        </Label>
                                        <div className="flex items-end gap-2">
                                            <div className="flex-1">
                                                <Field label="Mode">
                                                    <select
                                                        className={`${selectClass} w-full`}
                                                        value={ewsMode}
                                                        onChange={(event) =>
                                                            setEwsMode(
                                                                event.target
                                                                    .value as
                                                                    | 'MANUAL'
                                                                    | 'AUTO',
                                                            )
                                                        }
                                                    >
                                                        <option value="MANUAL">
                                                            MANUAL
                                                        </option>
                                                        <option value="AUTO">
                                                            AUTO
                                                        </option>
                                                    </select>
                                                </Field>
                                            </div>
                                            {actionButton(
                                                'Apply',
                                                'EWS',
                                                sendEwsSetMode,
                                                ewsMode === 'AUTO'
                                                    ? 'default'
                                                    : 'outline',
                                            )}
                                        </div>

                                        {ewsMode === 'AUTO' && (
                                            <div className="space-y-3 rounded border border-dashed border-border/60 p-3">
                                                <Field label="Source">
                                                    <Select
                                                        value={ewsSourceName}
                                                        onValueChange={
                                                            setEwsSourceName
                                                        }
                                                    >
                                                        <SelectTrigger className="w-full">
                                                            <SelectValue placeholder="— pilih sumber —" />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            {sensorNamePool.map(
                                                                (option) => (
                                                                    <SelectItem
                                                                        key={
                                                                            option
                                                                        }
                                                                        value={
                                                                            option
                                                                        }
                                                                    >
                                                                        {option}
                                                                    </SelectItem>
                                                                ),
                                                            )}
                                                            {ewsSourceName &&
                                                                !sensorNamePool.includes(
                                                                    ewsSourceName,
                                                                ) && (
                                                                    <SelectItem
                                                                        value={
                                                                            ewsSourceName
                                                                        }
                                                                    >
                                                                        {
                                                                            ewsSourceName
                                                                        }{' '}
                                                                        (tidak
                                                                        terdaftar)
                                                                    </SelectItem>
                                                                )}
                                                        </SelectContent>
                                                    </Select>
                                                </Field>

                                                <div className="space-y-2">
                                                    <div className="flex items-center justify-between">
                                                        <Label className="text-xs font-semibold text-muted-foreground uppercase">
                                                            Rules (1–8)
                                                        </Label>
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            variant="outline"
                                                            disabled={
                                                                ewsRules.length >=
                                                                8
                                                            }
                                                            onClick={addEwsRule}
                                                        >
                                                            <Plus className="size-3.5" />
                                                            Tambah rule
                                                        </Button>
                                                    </div>
                                                    <div className="overflow-x-auto">
                                                        <table className="w-full text-xs">
                                                            <thead className="text-left text-muted-foreground">
                                                                <tr>
                                                                    <th className="py-1 pr-2">
                                                                        #
                                                                    </th>
                                                                    <th className="py-1 pr-2">
                                                                        min
                                                                    </th>
                                                                    <th className="py-1 pr-2">
                                                                        max
                                                                    </th>
                                                                    <th className="py-1 pr-2">
                                                                        level
                                                                        (0–8)
                                                                    </th>
                                                                    <th className="py-1"></th>
                                                                </tr>
                                                            </thead>
                                                            <tbody>
                                                                {ewsRules.map(
                                                                    (
                                                                        rule,
                                                                        index,
                                                                    ) => (
                                                                        <tr
                                                                            key={
                                                                                index
                                                                            }
                                                                            className="align-top"
                                                                        >
                                                                            <td className="py-1 pr-2 text-muted-foreground">
                                                                                {index +
                                                                                    1}
                                                                            </td>
                                                                            <td className="py-1 pr-2">
                                                                                <Input
                                                                                    className={
                                                                                        inputClass
                                                                                    }
                                                                                    type="number"
                                                                                    step="0.01"
                                                                                    value={
                                                                                        rule.min
                                                                                    }
                                                                                    onChange={(
                                                                                        event,
                                                                                    ) =>
                                                                                        updateEwsRule(
                                                                                            index,
                                                                                            'min',
                                                                                            event
                                                                                                .target
                                                                                                .value,
                                                                                        )
                                                                                    }
                                                                                />
                                                                            </td>
                                                                            <td className="py-1 pr-2">
                                                                                <Input
                                                                                    className={
                                                                                        inputClass
                                                                                    }
                                                                                    type="number"
                                                                                    step="0.01"
                                                                                    value={
                                                                                        rule.max
                                                                                    }
                                                                                    onChange={(
                                                                                        event,
                                                                                    ) =>
                                                                                        updateEwsRule(
                                                                                            index,
                                                                                            'max',
                                                                                            event
                                                                                                .target
                                                                                                .value,
                                                                                        )
                                                                                    }
                                                                                />
                                                                            </td>
                                                                            <td className="py-1 pr-2">
                                                                                <Input
                                                                                    className={
                                                                                        inputClass
                                                                                    }
                                                                                    type="number"
                                                                                    min={
                                                                                        0
                                                                                    }
                                                                                    max={
                                                                                        8
                                                                                    }
                                                                                    value={
                                                                                        rule.level
                                                                                    }
                                                                                    onChange={(
                                                                                        event,
                                                                                    ) =>
                                                                                        updateEwsRule(
                                                                                            index,
                                                                                            'level',
                                                                                            event
                                                                                                .target
                                                                                                .value,
                                                                                        )
                                                                                    }
                                                                                />
                                                                            </td>
                                                                            <td className="py-1">
                                                                                <Button
                                                                                    type="button"
                                                                                    size="sm"
                                                                                    variant="ghost"
                                                                                    disabled={
                                                                                        ewsRules.length <=
                                                                                        1
                                                                                    }
                                                                                    onClick={() =>
                                                                                        removeEwsRule(
                                                                                            index,
                                                                                        )
                                                                                    }
                                                                                    aria-label={`Hapus rule ${index + 1}`}
                                                                                >
                                                                                    <Trash2 className="size-3.5" />
                                                                                </Button>
                                                                            </td>
                                                                        </tr>
                                                                    ),
                                                                )}
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {ewsMode === 'MANUAL' && (
                                        <div className="space-y-2 rounded-md border border-border/60 p-3">
                                            <Label className="text-xs font-semibold text-muted-foreground uppercase">
                                                Manual CTRL
                                            </Label>
                                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                                                {EWS_CTRL_LEVELS.map(
                                                    ({ value, label }) => (
                                                        <Button
                                                            key={value}
                                                            type="button"
                                                            size="sm"
                                                            variant={
                                                                ewsManualLevel ===
                                                                String(value)
                                                                    ? 'default'
                                                                    : 'outline'
                                                            }
                                                            onClick={() =>
                                                                setEwsManualLevel(
                                                                    String(
                                                                        value,
                                                                    ),
                                                                )
                                                            }
                                                        >
                                                            {label}
                                                        </Button>
                                                    ),
                                                )}
                                            </div>
                                            <ButtonRow>
                                                {actionButton(
                                                    'Send CTRL',
                                                    'EWS',
                                                    sendEwsCtrl,
                                                    'destructive',
                                                    `Send CTRL level ${ewsManualLevel} to the EWS module?`,
                                                )}
                                            </ButtonRow>
                                        </div>
                                    )}
                                </>
                            )}
                        </CommandCard>
                    </TabsContent>

                    {/* ── GCM: binding on top, one module picker, then that module's functions as
                    sub-cards (gate / limits / mapping / pre-warning / pump / auto). ── */}
                    <TabsContent value="gcm" className="mt-4 grid gap-4">
                        <CommandCard title="GCM" description="" icon={Layers}>
                            {/* ── 1 · Binding slave: 5 modules side by side, one SET ── */}
                            <div className="space-y-2">
                                <Label className="text-xs font-semibold text-muted-foreground uppercase">
                                    Binding Slave
                                </Label>
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                                    {([1, 2, 3, 4, 5] as const).map((n) => {
                                        const key = `id${n}` as GcmKey;
                                        const mod = gcm[key];
                                        const enabled =
                                            numberValue(mod.slave) > 0;
                                        // Combined mode selector: '0' = Disable, '1' = AWGC, '2' = PUMP.
                                        const modeValue = enabled
                                            ? mod.mode
                                            : '0';
                                        return (
                                            <div
                                                key={n}
                                                className="min-w-0 space-y-1"
                                            >
                                                <span className="text-xs font-medium">
                                                    GCM{n}
                                                </span>
                                                <div className="flex gap-1">
                                                    <select
                                                        aria-label={`Mode GCM${n}`}
                                                        className={`${selectClass} min-w-0 flex-1 ${enabled ? '' : 'text-muted-foreground'}`}
                                                        value={modeValue}
                                                        onChange={(event) => {
                                                            const v =
                                                                event.target
                                                                    .value;
                                                            if (v === '0') {
                                                                updateGcmModule(
                                                                    key,
                                                                    {
                                                                        ...mod,
                                                                        slave: '0',
                                                                    },
                                                                );
                                                            } else {
                                                                updateGcmModule(
                                                                    key,
                                                                    {
                                                                        ...mod,
                                                                        mode: v,
                                                                        slave:
                                                                            numberValue(
                                                                                mod.slave,
                                                                            ) >
                                                                            0
                                                                                ? mod.slave
                                                                                : '1',
                                                                    },
                                                                );
                                                            }
                                                        }}
                                                    >
                                                        <option value="0">
                                                            Disable
                                                        </option>
                                                        <option value="1">
                                                            AWGC
                                                        </option>
                                                        <option value="2">
                                                            PUMP
                                                        </option>
                                                    </select>
                                                    {enabled && (
                                                        <Input
                                                            aria-label={`Slave ID GCM${n}`}
                                                            className={`${inputClass} w-16`}
                                                            type="number"
                                                            min="1"
                                                            max="247"
                                                            value={mod.slave}
                                                            placeholder="ID"
                                                            onChange={(event) =>
                                                                updateGcmModule(
                                                                    key,
                                                                    {
                                                                        ...mod,
                                                                        slave: event
                                                                            .target
                                                                            .value,
                                                                    },
                                                                )
                                                            }
                                                        />
                                                    )}
                                                </div>
                                                {/* Serial number — required by the logger for every bound module. */}
                                                {enabled && (
                                                    <>
                                                        <Input
                                                            aria-label={`Serial number GCM${n}`}
                                                            aria-invalid={
                                                                gcmSnError(
                                                                    mod.sn,
                                                                ) !== null
                                                            }
                                                            className={`${inputClass} font-mono text-xs`}
                                                            maxLength={32}
                                                            placeholder="Serial number"
                                                            value={mod.sn}
                                                            onChange={(event) =>
                                                                updateGcmModule(
                                                                    key,
                                                                    {
                                                                        ...mod,
                                                                        sn: event
                                                                            .target
                                                                            .value,
                                                                    },
                                                                )
                                                            }
                                                        />
                                                        {gcmSnError(mod.sn) && (
                                                            <p className="text-[11px] text-red-600">
                                                                {gcmSnError(
                                                                    mod.sn,
                                                                )}
                                                            </p>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                                <div className="flex flex-wrap items-center justify-end gap-2">
                                    {gcmSetPending && (
                                        <span className="mr-auto flex items-center gap-1.5 text-xs text-muted-foreground">
                                            <Loader2 className="size-3.5 animate-spin" />
                                            Logger sedang menghubungi modul GCM…
                                            bisa sampai 45 detik.
                                        </span>
                                    )}
                                    {/* Only when the logger actually has a binding to reset. */}
                                    {boundGcmModules.length > 0 &&
                                        actionButton(
                                            'Reset binding',
                                            'GCM',
                                            () => void resetGcmBinding(),
                                            'destructive',
                                            'Reset semua binding GCM? Semua modul jadi Disable dan GCM dimatikan.',
                                        )}
                                    {actionButton(
                                        'SET binding',
                                        'GCM',
                                        () => {
                                            // Duplicate slave IDs keep their own popup.
                                            const dup =
                                                duplicateSlaveMessage(gcm);
                                            if (dup) {
                                                setBindingError(dup);
                                                return;
                                            }
                                            void sendGcmBinding();
                                        },
                                        'outline',
                                        undefined,
                                        // Every module bound in the form needs a valid serial number first.
                                        ([1, 2, 3, 4, 5] as const).some(
                                            (n) =>
                                                numberValue(
                                                    gcm[`id${n}` as GcmKey]
                                                        .slave,
                                                ) > 0 &&
                                                gcmSnError(
                                                    gcm[`id${n}` as GcmKey].sn,
                                                ) !== null,
                                        ),
                                    )}
                                </div>
                            </div>

                            {/* ── 2 · Module picker: every section below follows this choice. Only once the
                            logger has a binding — a module chosen in the form but not yet SET has no
                            hardware to control yet. ── */}
                            {boundGcmModules.length > 0 && (
                                <div className="space-y-2 border-t border-border/60 pt-3">
                                    <Label className="text-xs font-semibold text-muted-foreground uppercase">
                                        Pilih Modul
                                    </Label>

                                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                                        {boundGcmModules.map((n) => {
                                            // Saved binding — the picker lists what the logger has.
                                            const mod =
                                                gcmSaved?.[
                                                    `id${n}` as GcmKey
                                                ] ?? gcm[`id${n}` as GcmKey];
                                            const active = n === selectedGcm;
                                            return (
                                                <button
                                                    key={n}
                                                    type="button"
                                                    aria-pressed={active}
                                                    onClick={() =>
                                                        void selectGcmModule(n)
                                                    }
                                                    className={`flex min-w-0 flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors ${
                                                        active
                                                            ? 'border-primary bg-primary/5'
                                                            : 'hover:bg-muted/50'
                                                    }`}
                                                >
                                                    <span className="text-sm font-medium">
                                                        GCM{n}
                                                    </span>
                                                    <span className="text-xs text-muted-foreground">
                                                        {numberValue(
                                                            mod.mode,
                                                        ) === 2
                                                            ? 'PUMP'
                                                            : 'AWGC'}{' '}
                                                        · slave {mod.slave}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* ── 3 · Functions of the selected module ── */}
                            {selectedGcmModule &&
                                (selectedIsGate || selectedIsPump) && (
                                    <div className="space-y-3 border-t border-border/60 pt-3">
                                        <Label className="text-xs font-semibold text-muted-foreground uppercase">
                                            GCM{selectedGcm} —{' '}
                                            {selectedIsGate
                                                ? 'Pintu air (AWGC)'
                                                : 'Pompa (PUMP)'}
                                        </Label>
                                        {!gcmEnabled && (
                                            <p className="rounded-md bg-amber-500/10 p-2 text-xs text-amber-600 dark:text-amber-400">
                                                GCM harus aktif agar perintah di
                                                bawah diterima logger.
                                            </p>
                                        )}
                                        {gcmAutoRunning && (
                                            <p className="rounded-md bg-amber-500/10 p-2 text-xs text-amber-600 dark:text-amber-400">
                                                AUTO sedang aktif di modul ini —
                                                perintah manual akan menjeda
                                                AUTO (PAUSED).
                                            </p>
                                        )}

                                        <div className="grid gap-3 lg:grid-cols-2">
                                            {/* Gate control (AWGC) */}
                                            {selectedIsGate && (
                                                <GcmSubCard
                                                    title="Kontrol pintu"
                                                    icon={DoorOpen}
                                                >
                                                    {gcmGateStatus ? (
                                                        <div className="flex flex-wrap gap-1.5 text-xs">
                                                            <Badge
                                                                variant="outline"
                                                                className="tabular-nums"
                                                            >
                                                                Posisi{' '}
                                                                {
                                                                    gcmGateStatus.pos
                                                                }
                                                            </Badge>
                                                            <Badge variant="outline">
                                                                {gcmGateStatus.run ===
                                                                1
                                                                    ? 'Opening'
                                                                    : gcmGateStatus.run ===
                                                                        2
                                                                      ? 'Closing'
                                                                      : 'Stop'}
                                                            </Badge>
                                                            {gcmGateStatus.full_close ===
                                                                1 && (
                                                                <Badge
                                                                    variant="outline"
                                                                    className="text-amber-600"
                                                                >
                                                                    Full Close
                                                                </Badge>
                                                            )}
                                                            {gcmGateStatus.full_open ===
                                                                1 && (
                                                                <Badge
                                                                    variant="outline"
                                                                    className="text-amber-600"
                                                                >
                                                                    Full Open
                                                                </Badge>
                                                            )}
                                                            {/* phase = [R, S, T] supply presence (1 = ada): one lamp per
                                                            phase in its conventional colour, grey when that phase is off. */}
                                                            {gcmGateStatus.phase && (
                                                                <span
                                                                    className="inline-flex h-5 items-center gap-0.5 rounded-4xl border px-0.5"
                                                                    title="Fasa listrik R / S / T"
                                                                >
                                                                    {PHASE_LAMPS.map(
                                                                        (
                                                                            lamp,
                                                                            i,
                                                                        ) => {
                                                                            const on =
                                                                                gcmGateStatus
                                                                                    .phase?.[
                                                                                    i
                                                                                ] ===
                                                                                1;
                                                                            return (
                                                                                <span
                                                                                    key={
                                                                                        lamp.label
                                                                                    }
                                                                                    className={`inline-flex size-4 items-center justify-center rounded-full text-[9px] leading-none font-semibold ${on ? lamp.on : PHASE_LAMP_OFF}`}
                                                                                >
                                                                                    {
                                                                                        lamp.label
                                                                                    }
                                                                                    <span className="sr-only">
                                                                                        {on
                                                                                            ? ' ada'
                                                                                            : ' mati'}
                                                                                    </span>
                                                                                </span>
                                                                            );
                                                                        },
                                                                    )}
                                                                </span>
                                                            )}
                                                            <GcmFaultBadges
                                                                value={
                                                                    gcmGateStatus.fault
                                                                }
                                                                mode="AWGC"
                                                            />
                                                        </div>
                                                    ) : (
                                                        <p className="text-xs text-muted-foreground">
                                                            Tekan Sync untuk
                                                            membaca posisi
                                                            pintu.
                                                        </p>
                                                    )}
                                                    {gcmGateStatus && (
                                                        <GcmFaultLatchedHint
                                                            value={
                                                                gcmGateStatus.fault
                                                            }
                                                            mode="AWGC"
                                                        />
                                                    )}
                                                    <div className="flex items-end gap-2">
                                                        <div className="flex-1">
                                                            <Field label="Target posisi">
                                                                <Input
                                                                    className={
                                                                        inputClass
                                                                    }
                                                                    type="number"
                                                                    step="1"
                                                                    min={
                                                                        gcmGateCal?.minClose ??
                                                                        -32768
                                                                    }
                                                                    max={
                                                                        gcmGateCal?.maxOpen ??
                                                                        32767
                                                                    }
                                                                    aria-invalid={
                                                                        gcmGateTarget.trim() !==
                                                                            '' &&
                                                                        !gateTargetCheck.ok
                                                                    }
                                                                    value={
                                                                        gcmGateTarget
                                                                    }
                                                                    onChange={(
                                                                        event,
                                                                    ) =>
                                                                        setGcmGateTarget(
                                                                            event
                                                                                .target
                                                                                .value,
                                                                        )
                                                                    }
                                                                />
                                                            </Field>
                                                        </div>
                                                        {actionButton(
                                                            'SET target',
                                                            'GCM_GATE',
                                                            () =>
                                                                sendGcmGateTarget(
                                                                    selectedGcm,
                                                                ),
                                                            'destructive',
                                                            gateTargetCheck.ok
                                                                ? `Gerakkan pintu GCM${selectedGcm} ke posisi ${gateTargetCheck.target}?`
                                                                : undefined,
                                                        )}
                                                    </div>
                                                    {gcmGateTarget.trim() !==
                                                        '' &&
                                                        !gateTargetCheck.ok && (
                                                            <p className="-mt-1 text-xs text-red-600">
                                                                {
                                                                    gateTargetCheck.error
                                                                }
                                                            </p>
                                                        )}
                                                    <div className="flex flex-wrap gap-2">
                                                        {actionButton(
                                                            'Open',
                                                            'GCM_GATE',
                                                            () =>
                                                                sendGcmGate(
                                                                    'Open',
                                                                    '1',
                                                                ),
                                                            'outline',
                                                            `Buka paksa pintu GCM${selectedGcm}?`,
                                                            false,
                                                            ArrowUp,
                                                        )}
                                                        {actionButton(
                                                            'Close',
                                                            'GCM_GATE',
                                                            () =>
                                                                sendGcmGate(
                                                                    'Close',
                                                                    '2',
                                                                ),
                                                            'outline',
                                                            `Tutup paksa pintu GCM${selectedGcm}?`,
                                                            false,
                                                            ArrowDown,
                                                        )}
                                                        {actionButton(
                                                            'Stop',
                                                            'GCM_GATE',
                                                            () =>
                                                                sendGcmGate(
                                                                    'Stop',
                                                                    '4',
                                                                ),
                                                            'destructive',
                                                            `Hentikan motor pintu GCM${selectedGcm}?`,
                                                            false,
                                                            Square,
                                                        )}
                                                    </div>
                                                </GcmSubCard>
                                            )}

                                            {/* Gate travel limits (GCM_GATE_CAL). A blank field is not sent. */}
                                            {selectedIsGate && (
                                                <GcmSubCard
                                                    title="Batas bukaan"
                                                    icon={Table2}
                                                >
                                                    <div className="grid grid-cols-2 gap-2">
                                                        <Field label="Min close">
                                                            <Input
                                                                className={
                                                                    inputClass
                                                                }
                                                                type="number"
                                                                step="1"
                                                                min="-32768"
                                                                max="32767"
                                                                placeholder="—"
                                                                value={
                                                                    gcmGateCalInput.minClose
                                                                }
                                                                onChange={(
                                                                    event,
                                                                ) =>
                                                                    setGcmGateCalInput(
                                                                        {
                                                                            ...gcmGateCalInput,
                                                                            minClose:
                                                                                event
                                                                                    .target
                                                                                    .value,
                                                                        },
                                                                    )
                                                                }
                                                            />
                                                        </Field>
                                                        <Field label="Max open">
                                                            <Input
                                                                className={
                                                                    inputClass
                                                                }
                                                                type="number"
                                                                step="1"
                                                                min="-32768"
                                                                max="32767"
                                                                placeholder="—"
                                                                value={
                                                                    gcmGateCalInput.maxOpen
                                                                }
                                                                onChange={(
                                                                    event,
                                                                ) =>
                                                                    setGcmGateCalInput(
                                                                        {
                                                                            ...gcmGateCalInput,
                                                                            maxOpen:
                                                                                event
                                                                                    .target
                                                                                    .value,
                                                                        },
                                                                    )
                                                                }
                                                            />
                                                        </Field>
                                                    </div>
                                                    <div className="flex items-center justify-between gap-2">
                                                        <p className="text-xs text-muted-foreground tabular-nums">
                                                            {gcmGateCal
                                                                ? `Tersimpan${gcmGateCal.slave !== null ? ` (slave ${gcmGateCal.slave})` : ''}: ${gcmGateCal.minClose} – ${gcmGateCal.maxOpen}`
                                                                : 'Kosongkan satu field untuk mengubah yang lain saja.'}
                                                        </p>
                                                        {actionButton(
                                                            'SET',
                                                            'GCM_GATE_CAL',
                                                            () => {
                                                                if (
                                                                    !gateCalSet.ok
                                                                ) {
                                                                    localError(
                                                                        'GCM_GATE_CAL',
                                                                        gateCalSet.error,
                                                                    );
                                                                    return;
                                                                }
                                                                void sendGcmGateCalSet(
                                                                    gateCalSet.payload,
                                                                );
                                                            },
                                                            'outline',
                                                            gateCalSet.ok
                                                                ? `Simpan batas bukaan GCM${selectedGcm}: ${gateCalConfirmText}?`
                                                                : undefined,
                                                        )}
                                                    </div>
                                                </GcmSubCard>
                                            )}

                                            {/* Pump control (PUMP) */}
                                            {selectedIsPump && (
                                                <GcmSubCard
                                                    title="Kontrol pompa"
                                                    icon={Power}
                                                >
                                                    {gcmPumpStatus ? (
                                                        <div className="flex flex-wrap gap-1.5 text-xs">
                                                            <Badge variant="outline">
                                                                {gcmPumpStatus.state ===
                                                                1
                                                                    ? 'Pompa ON'
                                                                    : 'Pompa OFF'}
                                                            </Badge>
                                                            <GcmFaultBadges
                                                                value={
                                                                    gcmPumpStatus.fault
                                                                }
                                                                mode="PUMP"
                                                            />
                                                        </div>
                                                    ) : (
                                                        <p className="text-xs text-muted-foreground">
                                                            Tekan Sync untuk
                                                            membaca status
                                                            pompa.
                                                        </p>
                                                    )}
                                                    {gcmPumpStatus && (
                                                        <GcmFaultLatchedHint
                                                            value={
                                                                gcmPumpStatus.fault
                                                            }
                                                            mode="PUMP"
                                                        />
                                                    )}
                                                    <div className="flex items-end gap-2">
                                                        <div className="flex-1">
                                                            <Field label="State pompa">
                                                                <select
                                                                    className={`${selectClass} w-full`}
                                                                    value={
                                                                        pumpState
                                                                    }
                                                                    onChange={(
                                                                        event,
                                                                    ) =>
                                                                        setPumpState(
                                                                            event
                                                                                .target
                                                                                .value,
                                                                        )
                                                                    }
                                                                >
                                                                    <option value="1">
                                                                        ON
                                                                    </option>
                                                                    <option value="0">
                                                                        OFF
                                                                    </option>
                                                                </select>
                                                            </Field>
                                                        </div>
                                                        {actionButton(
                                                            'SET',
                                                            'GCM_PUMP',
                                                            () =>
                                                                send(
                                                                    'GCM_PUMP',
                                                                    {
                                                                        GCM_PUMP:
                                                                            {
                                                                                cmd: 'SET',
                                                                                id: selectedGcm,
                                                                                state: numberValue(
                                                                                    pumpState,
                                                                                ),
                                                                            },
                                                                    },
                                                                    'GCM_PUMP',
                                                                ),
                                                            'destructive',
                                                            `Ubah state pompa GCM${selectedGcm} ke ${pumpState === '1' ? 'ON' : 'OFF'}?`,
                                                        )}
                                                    </div>
                                                </GcmSubCard>
                                            )}

                                            {/* Mapping parameter (GCM_MAP) — both modes. Full row when the
                                            pre-warning card is not next to it. */}
                                            <GcmSubCard
                                                title="Mapping parameter"
                                                icon={ListOrdered}
                                                className={
                                                    selectedIsGate && !ewsEnable
                                                        ? 'lg:col-span-2'
                                                        : undefined
                                                }
                                                action={actionButton(
                                                    'SET',
                                                    'GCM_MAP',
                                                    () =>
                                                        send(
                                                            'GCM_MAP',
                                                            {
                                                                GCM_MAP: {
                                                                    cmd: 'SET',
                                                                    id: selectedGcm,
                                                                    m: gcmMapRows.map(
                                                                        (r) => [
                                                                            numberValue(
                                                                                r.reg,
                                                                            ),
                                                                            r.name ===
                                                                            '-'
                                                                                ? ''
                                                                                : r.name,
                                                                        ],
                                                                    ),
                                                                },
                                                            },
                                                            'GCM_MAP',
                                                        ),
                                                )}
                                            >
                                                <div
                                                    className={`grid gap-2 sm:grid-cols-2 ${selectedIsGate && !ewsEnable ? 'lg:grid-cols-5' : ''}`}
                                                >
                                                    {gcmMapRows.map(
                                                        (row, idx) => (
                                                            <Field
                                                                key={row.reg}
                                                                label={`Parameter ${idx + 1}`}
                                                            >
                                                                <Select
                                                                    value={
                                                                        row.name
                                                                    }
                                                                    onValueChange={(
                                                                        value,
                                                                    ) =>
                                                                        setGcmMapRows(
                                                                            gcmMapRows.map(
                                                                                (
                                                                                    r,
                                                                                    i,
                                                                                ) =>
                                                                                    i ===
                                                                                    idx
                                                                                        ? {
                                                                                              ...r,
                                                                                              name: value,
                                                                                          }
                                                                                        : r,
                                                                            ),
                                                                        )
                                                                    }
                                                                >
                                                                    <SelectTrigger
                                                                        size="sm"
                                                                        className="w-full"
                                                                    >
                                                                        <SelectValue placeholder="—" />
                                                                    </SelectTrigger>
                                                                    <SelectContent>
                                                                        <SelectItem value="-">
                                                                            —
                                                                        </SelectItem>
                                                                        {sensorNamePool.map(
                                                                            (
                                                                                option,
                                                                            ) => (
                                                                                <SelectItem
                                                                                    key={
                                                                                        option
                                                                                    }
                                                                                    value={
                                                                                        option
                                                                                    }
                                                                                >
                                                                                    {
                                                                                        option
                                                                                    }
                                                                                </SelectItem>
                                                                            ),
                                                                        )}
                                                                        {row.name !==
                                                                            '-' &&
                                                                            !sensorNamePool.includes(
                                                                                row.name,
                                                                            ) && (
                                                                                <SelectItem
                                                                                    value={
                                                                                        row.name
                                                                                    }
                                                                                >
                                                                                    {
                                                                                        row.name
                                                                                    }{' '}
                                                                                    (tidak
                                                                                    terdaftar)
                                                                                </SelectItem>
                                                                            )}
                                                                    </SelectContent>
                                                                </Select>
                                                            </Field>
                                                        ),
                                                    )}
                                                </div>
                                            </GcmSubCard>

                                            {/* EWS pre-warning (GCM_GATE_WARN) — AWGC only, and only while EWS
                                            is enabled per the EWS GET. */}
                                            {selectedIsGate && ewsEnable && (
                                                <GcmSubCard
                                                    title="EWS pre-warning"
                                                    icon={Siren}
                                                    action={
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            variant="outline"
                                                            disabled={
                                                                !canSend ||
                                                                loading ===
                                                                    'GCM_GATE_WARN'
                                                            }
                                                            onClick={() =>
                                                                loadGcmWarn(
                                                                    selectedGcm,
                                                                )
                                                            }
                                                        >
                                                            {loading ===
                                                            'GCM_GATE_WARN' ? (
                                                                <Loader2 className="size-3.5 animate-spin" />
                                                            ) : (
                                                                <RefreshCw className="size-3.5" />
                                                            )}
                                                            GET
                                                        </Button>
                                                    }
                                                >
                                                    <p className="text-xs text-muted-foreground">
                                                        Horn berbunyi sebelum
                                                        pintu bergerak.
                                                    </p>
                                                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                                        <Field label="Status">
                                                            <select
                                                                className={`${selectClass} w-full`}
                                                                value={
                                                                    gcmWarn.enable
                                                                }
                                                                onChange={(
                                                                    event,
                                                                ) =>
                                                                    setGcmWarn({
                                                                        ...gcmWarn,
                                                                        enable: event
                                                                            .target
                                                                            .value,
                                                                    })
                                                                }
                                                            >
                                                                <option value="1">
                                                                    Aktif
                                                                </option>
                                                                <option value="0">
                                                                    Nonaktif
                                                                </option>
                                                            </select>
                                                        </Field>
                                                        <Field label="Level horn ON">
                                                            <Input
                                                                className={
                                                                    inputClass
                                                                }
                                                                type="number"
                                                                min="0"
                                                                max="8"
                                                                value={
                                                                    gcmWarn.level
                                                                }
                                                                onChange={(
                                                                    event,
                                                                ) =>
                                                                    setGcmWarn({
                                                                        ...gcmWarn,
                                                                        level: event
                                                                            .target
                                                                            .value,
                                                                    })
                                                                }
                                                            />
                                                        </Field>
                                                        <Field label="Level horn OFF">
                                                            <Input
                                                                className={
                                                                    inputClass
                                                                }
                                                                type="number"
                                                                min="0"
                                                                max="8"
                                                                value={
                                                                    gcmWarn.clear_level
                                                                }
                                                                onChange={(
                                                                    event,
                                                                ) =>
                                                                    setGcmWarn({
                                                                        ...gcmWarn,
                                                                        clear_level:
                                                                            event
                                                                                .target
                                                                                .value,
                                                                    })
                                                                }
                                                            />
                                                        </Field>
                                                        <Field label="Durasi aktif (s)">
                                                            <Input
                                                                className={
                                                                    inputClass
                                                                }
                                                                type="number"
                                                                min="10"
                                                                max="30"
                                                                value={
                                                                    gcmWarn.on_sec
                                                                }
                                                                onChange={(
                                                                    event,
                                                                ) =>
                                                                    setGcmWarn({
                                                                        ...gcmWarn,
                                                                        on_sec: event
                                                                            .target
                                                                            .value,
                                                                    })
                                                                }
                                                            />
                                                        </Field>
                                                        <Field label="Durasi jeda (s)">
                                                            <Input
                                                                className={
                                                                    inputClass
                                                                }
                                                                type="number"
                                                                min="0"
                                                                max="60"
                                                                value={
                                                                    gcmWarn.off_sec
                                                                }
                                                                onChange={(
                                                                    event,
                                                                ) =>
                                                                    setGcmWarn({
                                                                        ...gcmWarn,
                                                                        off_sec:
                                                                            event
                                                                                .target
                                                                                .value,
                                                                    })
                                                                }
                                                            />
                                                        </Field>
                                                        <Field label="Repeat">
                                                            <Input
                                                                className={
                                                                    inputClass
                                                                }
                                                                type="number"
                                                                min="1"
                                                                max="5"
                                                                value={
                                                                    gcmWarn.repeat
                                                                }
                                                                onChange={(
                                                                    event,
                                                                ) =>
                                                                    setGcmWarn({
                                                                        ...gcmWarn,
                                                                        repeat: event
                                                                            .target
                                                                            .value,
                                                                    })
                                                                }
                                                            />
                                                        </Field>
                                                    </div>
                                                    <Field label="Bila EWS gagal">
                                                        <select
                                                            className={`${selectClass} w-full`}
                                                            value={
                                                                gcmWarn.ews_fail
                                                            }
                                                            onChange={(event) =>
                                                                setGcmWarn({
                                                                    ...gcmWarn,
                                                                    ews_fail:
                                                                        event
                                                                            .target
                                                                            .value,
                                                                })
                                                            }
                                                        >
                                                            <option value="BLOCK">
                                                                BLOCK (batalkan
                                                                motor)
                                                            </option>
                                                            <option value="ALLOW">
                                                                ALLOW (motor
                                                                tetap jalan)
                                                            </option>
                                                        </select>
                                                    </Field>
                                                    {/* act[]: which AWGC movements trigger the pre-warning */}
                                                    <div className="space-y-1.5">
                                                        <Label className="text-xs text-muted-foreground">
                                                            Aktif saat gerakan
                                                        </Label>
                                                        <div className="flex flex-wrap gap-x-4 gap-y-2">
                                                            {(
                                                                [
                                                                    'Open',
                                                                    'Close',
                                                                    'Target',
                                                                    'Stop',
                                                                ] as const
                                                            ).map(
                                                                (
                                                                    label,
                                                                    idx,
                                                                ) => (
                                                                    <label
                                                                        key={
                                                                            label
                                                                        }
                                                                        className="flex items-center gap-1.5 text-xs"
                                                                    >
                                                                        <input
                                                                            type="checkbox"
                                                                            className="rounded"
                                                                            checked={
                                                                                gcmWarnAct[
                                                                                    idx
                                                                                ] ??
                                                                                false
                                                                            }
                                                                            onChange={(
                                                                                event,
                                                                            ) =>
                                                                                setGcmWarnAct(
                                                                                    gcmWarnAct.map(
                                                                                        (
                                                                                            v,
                                                                                            i,
                                                                                        ) =>
                                                                                            i ===
                                                                                            idx
                                                                                                ? event
                                                                                                      .target
                                                                                                      .checked
                                                                                                : v,
                                                                                    ),
                                                                                )
                                                                            }
                                                                        />
                                                                        {label}
                                                                    </label>
                                                                ),
                                                            )}
                                                        </div>
                                                    </div>
                                                    {gcmWarnStatus && (
                                                        <div className="flex flex-wrap gap-1.5 text-xs">
                                                            <Badge
                                                                variant="outline"
                                                                className={
                                                                    gcmWarnStatus.ews_ready ===
                                                                    1
                                                                        ? 'text-emerald-600'
                                                                        : 'text-amber-600'
                                                                }
                                                            >
                                                                EWS{' '}
                                                                {gcmWarnStatus.ews_ready ===
                                                                1
                                                                    ? 'ready'
                                                                    : 'off'}
                                                            </Badge>
                                                            <Badge variant="outline">
                                                                {gcmWarnStatus.active ===
                                                                1
                                                                    ? 'Active'
                                                                    : 'Idle'}
                                                            </Badge>
                                                            <Badge variant="outline">
                                                                Phase:{' '}
                                                                {
                                                                    gcmWarnStatus.phase
                                                                }
                                                            </Badge>
                                                            <Badge
                                                                variant="outline"
                                                                className="tabular-nums"
                                                            >
                                                                Cycle:{' '}
                                                                {
                                                                    gcmWarnStatus.cycle
                                                                }
                                                            </Badge>
                                                            <Badge
                                                                variant="outline"
                                                                className="tabular-nums"
                                                            >
                                                                Sisa:{' '}
                                                                {
                                                                    gcmWarnStatus.remaining_sec
                                                                }
                                                                s
                                                            </Badge>
                                                            <Badge
                                                                variant="outline"
                                                                className={
                                                                    gcmWarnStatus.last_error ===
                                                                    'NONE'
                                                                        ? 'text-emerald-600'
                                                                        : 'text-red-600'
                                                                }
                                                            >
                                                                {
                                                                    gcmWarnStatus.last_error
                                                                }
                                                            </Badge>
                                                        </div>
                                                    )}
                                                    <div className="flex justify-end gap-2">
                                                        {actionButton(
                                                            'RST',
                                                            'GCM_GATE_WARN',
                                                            () =>
                                                                send(
                                                                    'GCM_GATE_WARN',
                                                                    {
                                                                        GCM_GATE_WARN:
                                                                            {
                                                                                cmd: 'RST',
                                                                                id: selectedGcm,
                                                                            },
                                                                    },
                                                                    'GCM_GATE_WARN',
                                                                ),
                                                            'destructive',
                                                            `Reset pre-warning GCM${selectedGcm} ke default (nonaktif)?`,
                                                        )}
                                                        {actionButton(
                                                            'SET',
                                                            'GCM_GATE_WARN',
                                                            sendGcmWarnSet,
                                                            'outline',
                                                            numberValue(
                                                                gcmWarn.enable,
                                                            ) === 1
                                                                ? `Aktifkan pre-warning EWS untuk GCM${selectedGcm}? Pastikan EWS aktif.`
                                                                : undefined,
                                                        )}
                                                    </div>
                                                </GcmSubCard>
                                            )}

                                            {/* Auto control (GCM_AUTO) — firmware 2.2.3+ only. */}
                                            {gcmAutoSupported && (
                                                <GcmSubCard
                                                    className="lg:col-span-2"
                                                    title={
                                                        <>
                                                            Auto control
                                                            {gcmAuto && (
                                                                <Badge
                                                                    variant="outline"
                                                                    className={
                                                                        {
                                                                            ok: 'text-emerald-600',
                                                                            wait: 'text-amber-600',
                                                                            bad: 'text-red-600',
                                                                            off: 'text-muted-foreground',
                                                                        }[
                                                                            gcmAutoStateTone(
                                                                                gcmAuto
                                                                                    .status
                                                                                    .state,
                                                                            )
                                                                        ]
                                                                    }
                                                                >
                                                                    {GCM_AUTO_STATE_LABELS[
                                                                        gcmAuto
                                                                            .status
                                                                            .state
                                                                    ] ??
                                                                        gcmAuto
                                                                            .status
                                                                            .state}
                                                                </Badge>
                                                            )}
                                                        </>
                                                    }
                                                    icon={Wand2}
                                                    action={
                                                        <>
                                                            {/* Paused by a manual command, or faulted: enable is still 1 but
                                                            nothing runs until another SET enable=1 restarts it (§6.6). */}
                                                            {gcmAuto &&
                                                                gcmAutoRunning &&
                                                                gcmAutoNeedsResume(
                                                                    gcmAuto
                                                                        .status
                                                                        .state,
                                                                ) &&
                                                                actionButton(
                                                                    'Lanjutkan AUTO',
                                                                    'GCM_AUTO',
                                                                    () =>
                                                                        void setGcmAutoEnable(
                                                                            selectedGcm,
                                                                            true,
                                                                        ),
                                                                    'default',
                                                                    `Lanjutkan AUTO GCM${selectedGcm}? Logger akan kembali menggerakkan ${selectedIsPump ? 'pompa' : 'pintu'} sesuai aturan setelah hold ${gcmAuto.settings.holdSec} detik.`,
                                                                    false,
                                                                    Play,
                                                                )}
                                                            {gcmAuto &&
                                                                actionButton(
                                                                    gcmAutoRunning
                                                                        ? 'Matikan AUTO'
                                                                        : 'Nyalakan AUTO',
                                                                    'GCM_AUTO',
                                                                    () => {
                                                                        if (
                                                                            !gcmAutoRunning &&
                                                                            gcmAutoDirty
                                                                        ) {
                                                                            localError(
                                                                                'GCM_AUTO',
                                                                                'Simpan konfigurasi dulu sebelum menyalakan AUTO.',
                                                                            );
                                                                            return;
                                                                        }
                                                                        void setGcmAutoEnable(
                                                                            selectedGcm,
                                                                            !gcmAutoRunning,
                                                                        );
                                                                    },
                                                                    gcmAutoRunning
                                                                        ? 'outline'
                                                                        : 'default',
                                                                    gcmAutoRunning
                                                                        ? `Matikan AUTO GCM${selectedGcm}? Gerakan yang sedang berjalan tidak dibatalkan.`
                                                                        : gcmAutoDirty
                                                                          ? undefined
                                                                          : `Nyalakan AUTO GCM${selectedGcm}? Logger akan menggerakkan ${selectedIsPump ? 'pompa' : 'pintu'} sendiri sesuai aturan.`,
                                                                )}
                                                            {gcmAuto &&
                                                                actionButton(
                                                                    'RST',
                                                                    'GCM_AUTO',
                                                                    () =>
                                                                        void resetGcmAuto(
                                                                            selectedGcm,
                                                                        ),
                                                                    'destructive',
                                                                    `Reset Auto GCM${selectedGcm}? AUTO dimatikan, sensor dan semua aturan dihapus.`,
                                                                )}
                                                        </>
                                                    }
                                                >
                                                    {gcmAutoUnsupported ? (
                                                        <p className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
                                                            Firmware logger ini
                                                            belum mendukung Auto
                                                            GCM (hanya varian
                                                            F429).
                                                        </p>
                                                    ) : !gcmAuto ? (
                                                        <p className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
                                                            Tekan Sync untuk
                                                            membaca konfigurasi
                                                            Auto dari logger.
                                                        </p>
                                                    ) : (
                                                        <>
                                                            {/* Live status */}
                                                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                                                                {[
                                                                    {
                                                                        label:
                                                                            gcmAuto
                                                                                .settings
                                                                                .source ||
                                                                            'Sensor utama',
                                                                        value: gcmAutoSourceValue(
                                                                            gcmAuto
                                                                                .status
                                                                                .nilai,
                                                                            gcmAuto
                                                                                .settings
                                                                                .source,
                                                                        ),
                                                                    },
                                                                    ...(gcmAuto
                                                                        .settings
                                                                        .source2
                                                                        ? [
                                                                              {
                                                                                  label: gcmAuto
                                                                                      .settings
                                                                                      .source2,
                                                                                  value: gcmAutoSourceValue(
                                                                                      gcmAuto
                                                                                          .status
                                                                                          .nilai2,
                                                                                      gcmAuto
                                                                                          .settings
                                                                                          .source2,
                                                                                  ),
                                                                              },
                                                                          ]
                                                                        : []),
                                                                    {
                                                                        label: 'Aturan aktif',
                                                                        value:
                                                                            gcmAuto
                                                                                .status
                                                                                .rule >
                                                                            0
                                                                                ? `#${gcmAuto.status.rule}`
                                                                                : null,
                                                                    },
                                                                    {
                                                                        label:
                                                                            gcmAutoMode ===
                                                                            'PUMP'
                                                                                ? 'State terakhir'
                                                                                : 'Target terakhir',
                                                                        value:
                                                                            gcmAuto
                                                                                .status
                                                                                .lastAction ===
                                                                            null
                                                                                ? null
                                                                                : gcmAutoMode ===
                                                                                    'PUMP'
                                                                                  ? gcmAuto
                                                                                        .status
                                                                                        .lastAction ===
                                                                                    1
                                                                                      ? 'ON'
                                                                                      : 'OFF'
                                                                                  : gcmAuto
                                                                                        .status
                                                                                        .lastAction,
                                                                    },
                                                                    {
                                                                        label: 'Hold / gap',
                                                                        value: `${gcmAuto.status.holdRemaining}s / ${gcmAuto.status.gapRemaining}s`,
                                                                    },
                                                                ].map(
                                                                    (
                                                                        metric,
                                                                    ) => (
                                                                        <div
                                                                            key={
                                                                                metric.label
                                                                            }
                                                                            className="min-w-0 rounded-md bg-muted/50 px-2.5 py-1.5"
                                                                        >
                                                                            <p
                                                                                className="truncate text-[11px] text-muted-foreground"
                                                                                title={
                                                                                    metric.label
                                                                                }
                                                                            >
                                                                                {
                                                                                    metric.label
                                                                                }
                                                                            </p>
                                                                            <p className="text-sm font-medium tabular-nums">
                                                                                {metric.value ??
                                                                                    '—'}
                                                                            </p>
                                                                        </div>
                                                                    ),
                                                                )}
                                                            </div>
                                                            {(() => {
                                                                const sentence =
                                                                    gcmAutoStatusSentence(
                                                                        gcmAuto.status,
                                                                        gcmAutoMode,
                                                                        gcmAuto.rules,
                                                                    );
                                                                const lastError =
                                                                    gcmAutoLastErrorLabel(
                                                                        gcmAuto
                                                                            .status
                                                                            .lastError,
                                                                    );
                                                                return sentence ||
                                                                    lastError ? (
                                                                    <div className="space-y-0.5 text-xs">
                                                                        {sentence && (
                                                                            <p className="text-muted-foreground">
                                                                                {
                                                                                    sentence
                                                                                }
                                                                            </p>
                                                                        )}
                                                                        {lastError && (
                                                                            <p className="text-red-600">
                                                                                Error
                                                                                terakhir:{' '}
                                                                                {
                                                                                    lastError
                                                                                }
                                                                            </p>
                                                                        )}
                                                                    </div>
                                                                ) : null;
                                                            })()}

                                                            {/* Sensors + parameters. Sources lock while AUTO runs. */}
                                                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                                                                <div className="col-span-2 min-w-0">
                                                                    <Field label="Sensor utama">
                                                                        <Select
                                                                            value={
                                                                                gcmAutoForm.source
                                                                            }
                                                                            disabled={
                                                                                gcmAutoRunning
                                                                            }
                                                                            onValueChange={(
                                                                                value,
                                                                            ) =>
                                                                                setGcmAutoForm(
                                                                                    {
                                                                                        ...gcmAutoForm,
                                                                                        source: value,
                                                                                    },
                                                                                )
                                                                            }
                                                                        >
                                                                            <SelectTrigger
                                                                                size="sm"
                                                                                className="w-full"
                                                                            >
                                                                                <SelectValue placeholder="Pilih sensor" />
                                                                            </SelectTrigger>
                                                                            <SelectContent>
                                                                                {sensorNamePool.map(
                                                                                    (
                                                                                        option,
                                                                                    ) => (
                                                                                        <SelectItem
                                                                                            key={
                                                                                                option
                                                                                            }
                                                                                            value={
                                                                                                option
                                                                                            }
                                                                                        >
                                                                                            {
                                                                                                option
                                                                                            }
                                                                                        </SelectItem>
                                                                                    ),
                                                                                )}
                                                                                {gcmAutoForm.source &&
                                                                                    !sensorNamePool.includes(
                                                                                        gcmAutoForm.source,
                                                                                    ) && (
                                                                                        <SelectItem
                                                                                            value={
                                                                                                gcmAutoForm.source
                                                                                            }
                                                                                        >
                                                                                            {
                                                                                                gcmAutoForm.source
                                                                                            }{' '}
                                                                                            (tidak
                                                                                            terdaftar)
                                                                                        </SelectItem>
                                                                                    )}
                                                                            </SelectContent>
                                                                        </Select>
                                                                    </Field>
                                                                </div>
                                                                <Field label="Hyst">
                                                                    <Input
                                                                        className={
                                                                            inputClass
                                                                        }
                                                                        type="number"
                                                                        step="any"
                                                                        min="0"
                                                                        max="1000"
                                                                        value={
                                                                            gcmAutoForm.hyst
                                                                        }
                                                                        onChange={(
                                                                            event,
                                                                        ) =>
                                                                            setGcmAutoForm(
                                                                                {
                                                                                    ...gcmAutoForm,
                                                                                    hyst: event
                                                                                        .target
                                                                                        .value,
                                                                                },
                                                                            )
                                                                        }
                                                                    />
                                                                </Field>
                                                                <div className="col-span-2 min-w-0">
                                                                    <Field label="Sensor kedua (opsional)">
                                                                        <Select
                                                                            value={
                                                                                gcmAutoForm.source2 ||
                                                                                '-'
                                                                            }
                                                                            disabled={
                                                                                gcmAutoRunning
                                                                            }
                                                                            onValueChange={(
                                                                                value,
                                                                            ) =>
                                                                                setGcmAutoForm(
                                                                                    {
                                                                                        ...gcmAutoForm,
                                                                                        source2:
                                                                                            value ===
                                                                                            '-'
                                                                                                ? ''
                                                                                                : value,
                                                                                    },
                                                                                )
                                                                            }
                                                                        >
                                                                            <SelectTrigger
                                                                                size="sm"
                                                                                className="w-full"
                                                                            >
                                                                                <SelectValue />
                                                                            </SelectTrigger>
                                                                            <SelectContent>
                                                                                <SelectItem value="-">
                                                                                    Tidak
                                                                                    dipakai
                                                                                </SelectItem>
                                                                                {sensorNamePool
                                                                                    .filter(
                                                                                        (
                                                                                            option,
                                                                                        ) =>
                                                                                            option !==
                                                                                            gcmAutoForm.source,
                                                                                    )
                                                                                    .map(
                                                                                        (
                                                                                            option,
                                                                                        ) => (
                                                                                            <SelectItem
                                                                                                key={
                                                                                                    option
                                                                                                }
                                                                                                value={
                                                                                                    option
                                                                                                }
                                                                                            >
                                                                                                {
                                                                                                    option
                                                                                                }
                                                                                            </SelectItem>
                                                                                        ),
                                                                                    )}
                                                                                {gcmAutoForm.source2 &&
                                                                                    !sensorNamePool.includes(
                                                                                        gcmAutoForm.source2,
                                                                                    ) && (
                                                                                        <SelectItem
                                                                                            value={
                                                                                                gcmAutoForm.source2
                                                                                            }
                                                                                        >
                                                                                            {
                                                                                                gcmAutoForm.source2
                                                                                            }{' '}
                                                                                            (tidak
                                                                                            terdaftar)
                                                                                        </SelectItem>
                                                                                    )}
                                                                            </SelectContent>
                                                                        </Select>
                                                                    </Field>
                                                                </div>
                                                                {gcmAutoForm.source2 ? (
                                                                    <Field label="Hyst 2">
                                                                        <Input
                                                                            className={
                                                                                inputClass
                                                                            }
                                                                            type="number"
                                                                            step="any"
                                                                            min="0"
                                                                            max="1000"
                                                                            value={
                                                                                gcmAutoForm.hyst2
                                                                            }
                                                                            onChange={(
                                                                                event,
                                                                            ) =>
                                                                                setGcmAutoForm(
                                                                                    {
                                                                                        ...gcmAutoForm,
                                                                                        hyst2: event
                                                                                            .target
                                                                                            .value,
                                                                                    },
                                                                                )
                                                                            }
                                                                        />
                                                                    </Field>
                                                                ) : (
                                                                    <div className="hidden lg:block" />
                                                                )}
                                                                <Field label="Hold (detik)">
                                                                    <Input
                                                                        className={
                                                                            inputClass
                                                                        }
                                                                        type="number"
                                                                        min="0"
                                                                        max="3600"
                                                                        value={
                                                                            gcmAutoForm.holdSec
                                                                        }
                                                                        onChange={(
                                                                            event,
                                                                        ) =>
                                                                            setGcmAutoForm(
                                                                                {
                                                                                    ...gcmAutoForm,
                                                                                    holdSec:
                                                                                        event
                                                                                            .target
                                                                                            .value,
                                                                                },
                                                                            )
                                                                        }
                                                                    />
                                                                </Field>
                                                                <Field label="Gap (detik)">
                                                                    <Input
                                                                        className={
                                                                            inputClass
                                                                        }
                                                                        type="number"
                                                                        min="0"
                                                                        max="3600"
                                                                        value={
                                                                            gcmAutoForm.gapSec
                                                                        }
                                                                        onChange={(
                                                                            event,
                                                                        ) =>
                                                                            setGcmAutoForm(
                                                                                {
                                                                                    ...gcmAutoForm,
                                                                                    gapSec: event
                                                                                        .target
                                                                                        .value,
                                                                                },
                                                                            )
                                                                        }
                                                                    />
                                                                </Field>
                                                            </div>

                                                            {/* Rules table */}
                                                            <div className="space-y-2 rounded-md border bg-muted/30 p-3">
                                                                <p className="text-xs font-semibold text-muted-foreground uppercase">
                                                                    Aturan (
                                                                    {
                                                                        gcmAutoRules.length
                                                                    }{' '}
                                                                    /{' '}
                                                                    {
                                                                        GCM_AUTO_MAX_RULES
                                                                    }
                                                                    )
                                                                </p>
                                                                {gcmAutoRules.length ===
                                                                0 ? (
                                                                    <p className="text-xs text-muted-foreground">
                                                                        Belum
                                                                        ada
                                                                        aturan.
                                                                    </p>
                                                                ) : (
                                                                    <div className="overflow-x-auto">
                                                                        <table className="w-full min-w-[520px] text-sm">
                                                                            <thead className="text-[11px] text-muted-foreground">
                                                                                <tr>
                                                                                    <th className="w-8 px-1.5 py-1 text-left font-medium">
                                                                                        #
                                                                                    </th>
                                                                                    <th className="px-1.5 py-1 text-left font-medium">
                                                                                        {gcmAutoForm.source ||
                                                                                            'Sensor utama'}{' '}
                                                                                        (min
                                                                                        –
                                                                                        max)
                                                                                    </th>
                                                                                    {gcmAutoForm.source2 && (
                                                                                        <th className="px-1.5 py-1 text-left font-medium">
                                                                                            {
                                                                                                gcmAutoForm.source2
                                                                                            }{' '}
                                                                                            (min
                                                                                            –
                                                                                            max,
                                                                                            kosong
                                                                                            =
                                                                                            semua)
                                                                                        </th>
                                                                                    )}
                                                                                    <th className="w-28 px-1.5 py-1 text-left font-medium">
                                                                                        {gcmAutoMode ===
                                                                                        'PUMP'
                                                                                            ? 'Pompa'
                                                                                            : 'Target pintu'}
                                                                                    </th>
                                                                                    <th className="w-9" />
                                                                                </tr>
                                                                            </thead>
                                                                            <tbody>
                                                                                {gcmAutoRules.map(
                                                                                    (
                                                                                        rule,
                                                                                        i,
                                                                                    ) => {
                                                                                        const rowIssues =
                                                                                            gcmAutoIssues.filter(
                                                                                                (
                                                                                                    issue,
                                                                                                ) =>
                                                                                                    issue.row ===
                                                                                                    i,
                                                                                            );
                                                                                        const isActive =
                                                                                            gcmAuto
                                                                                                .status
                                                                                                .rule >
                                                                                                0 &&
                                                                                            rule.no ===
                                                                                                gcmAuto
                                                                                                    .status
                                                                                                    .rule;
                                                                                        const rangeInput =
                                                                                            (
                                                                                                field:
                                                                                                    | 'min'
                                                                                                    | 'max'
                                                                                                    | 'min2'
                                                                                                    | 'max2'
                                                                                                    | 'action',
                                                                                                label: string,
                                                                                            ) => (
                                                                                                <Input
                                                                                                    aria-label={`${label} aturan ${i + 1}`}
                                                                                                    className={`${inputClass} min-w-0`}
                                                                                                    type="number"
                                                                                                    step="any"
                                                                                                    placeholder={
                                                                                                        field ===
                                                                                                            'min2' ||
                                                                                                        field ===
                                                                                                            'max2'
                                                                                                            ? 'semua'
                                                                                                            : label
                                                                                                    }
                                                                                                    disabled={
                                                                                                        gcmAutoRunning
                                                                                                    }
                                                                                                    value={
                                                                                                        rule[
                                                                                                            field
                                                                                                        ]
                                                                                                    }
                                                                                                    onChange={(
                                                                                                        event,
                                                                                                    ) =>
                                                                                                        updateGcmAutoRule(
                                                                                                            i,
                                                                                                            {
                                                                                                                [field]:
                                                                                                                    event
                                                                                                                        .target
                                                                                                                        .value,
                                                                                                            } as Partial<GcmAutoRuleRow>,
                                                                                                        )
                                                                                                    }
                                                                                                />
                                                                                            );
                                                                                        return [
                                                                                            <tr
                                                                                                key={`r${i}`}
                                                                                                className={`border-t ${isActive ? 'bg-emerald-500/10' : ''}`}
                                                                                            >
                                                                                                <td className="px-1.5 py-1 text-xs text-muted-foreground tabular-nums">
                                                                                                    {i +
                                                                                                        1}
                                                                                                </td>
                                                                                                <td className="px-1.5 py-1">
                                                                                                    <div className="flex items-center gap-1">
                                                                                                        {rangeInput(
                                                                                                            'min',
                                                                                                            'min',
                                                                                                        )}
                                                                                                        <span className="text-muted-foreground">
                                                                                                            –
                                                                                                        </span>
                                                                                                        {rangeInput(
                                                                                                            'max',
                                                                                                            'max',
                                                                                                        )}
                                                                                                    </div>
                                                                                                </td>
                                                                                                {gcmAutoForm.source2 && (
                                                                                                    <td className="px-1.5 py-1">
                                                                                                        <div className="flex items-center gap-1">
                                                                                                            {rangeInput(
                                                                                                                'min2',
                                                                                                                'min2',
                                                                                                            )}
                                                                                                            <span className="text-muted-foreground">
                                                                                                                –
                                                                                                            </span>
                                                                                                            {rangeInput(
                                                                                                                'max2',
                                                                                                                'max2',
                                                                                                            )}
                                                                                                        </div>
                                                                                                    </td>
                                                                                                )}
                                                                                                <td className="px-1.5 py-1">
                                                                                                    {gcmAutoMode ===
                                                                                                    'PUMP' ? (
                                                                                                        <select
                                                                                                            aria-label={`Aksi aturan ${i + 1}`}
                                                                                                            className={`${selectClass} w-full`}
                                                                                                            disabled={
                                                                                                                gcmAutoRunning
                                                                                                            }
                                                                                                            value={
                                                                                                                rule.action
                                                                                                            }
                                                                                                            onChange={(
                                                                                                                event,
                                                                                                            ) =>
                                                                                                                updateGcmAutoRule(
                                                                                                                    i,
                                                                                                                    {
                                                                                                                        action: event
                                                                                                                            .target
                                                                                                                            .value,
                                                                                                                    },
                                                                                                                )
                                                                                                            }
                                                                                                        >
                                                                                                            <option value="1">
                                                                                                                ON
                                                                                                            </option>
                                                                                                            <option value="0">
                                                                                                                OFF
                                                                                                            </option>
                                                                                                        </select>
                                                                                                    ) : (
                                                                                                        rangeInput(
                                                                                                            'action',
                                                                                                            'target',
                                                                                                        )
                                                                                                    )}
                                                                                                </td>
                                                                                                <td className="px-1 py-1 text-right">
                                                                                                    <Button
                                                                                                        type="button"
                                                                                                        size="icon"
                                                                                                        variant="ghost"
                                                                                                        aria-label={`Hapus aturan ${i + 1}`}
                                                                                                        className="size-8 text-red-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"
                                                                                                        disabled={
                                                                                                            gcmAutoRunning
                                                                                                        }
                                                                                                        onClick={() =>
                                                                                                            setGcmAutoRules(
                                                                                                                gcmAutoRules.filter(
                                                                                                                    (
                                                                                                                        _,
                                                                                                                        idx,
                                                                                                                    ) =>
                                                                                                                        idx !==
                                                                                                                        i,
                                                                                                                ),
                                                                                                            )
                                                                                                        }
                                                                                                    >
                                                                                                        <Trash2 className="size-3.5" />
                                                                                                    </Button>
                                                                                                </td>
                                                                                            </tr>,
                                                                                            rowIssues.length >
                                                                                                0 ||
                                                                                            gcmAutoOutside.includes(
                                                                                                i,
                                                                                            ) ? (
                                                                                                <tr
                                                                                                    key={`m${i}`}
                                                                                                >
                                                                                                    <td />
                                                                                                    <td
                                                                                                        colSpan={
                                                                                                            gcmAutoForm.source2
                                                                                                                ? 4
                                                                                                                : 3
                                                                                                        }
                                                                                                        className="px-1.5 pb-1 text-xs"
                                                                                                    >
                                                                                                        {rowIssues.map(
                                                                                                            (
                                                                                                                issue,
                                                                                                            ) => (
                                                                                                                <p
                                                                                                                    key={
                                                                                                                        issue.message
                                                                                                                    }
                                                                                                                    className="text-red-600"
                                                                                                                >
                                                                                                                    {
                                                                                                                        issue.message
                                                                                                                    }
                                                                                                                </p>
                                                                                                            ),
                                                                                                        )}
                                                                                                        {gcmAutoOutside.includes(
                                                                                                            i,
                                                                                                        ) &&
                                                                                                            gcmGateCal && (
                                                                                                                <p className="text-amber-600">
                                                                                                                    Target
                                                                                                                    di
                                                                                                                    luar
                                                                                                                    batas
                                                                                                                    bukaan{' '}
                                                                                                                    {
                                                                                                                        gcmGateCal.minClose
                                                                                                                    }

                                                                                                                    –
                                                                                                                    {
                                                                                                                        gcmGateCal.maxOpen
                                                                                                                    }{' '}
                                                                                                                    —
                                                                                                                    AUTO
                                                                                                                    tidak
                                                                                                                    bisa
                                                                                                                    dinyalakan.
                                                                                                                </p>
                                                                                                            )}
                                                                                                    </td>
                                                                                                </tr>
                                                                                            ) : null,
                                                                                        ];
                                                                                    },
                                                                                )}
                                                                            </tbody>
                                                                        </table>
                                                                    </div>
                                                                )}
                                                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                                                    <div className="flex flex-wrap items-center gap-2">
                                                                        <Button
                                                                            type="button"
                                                                            size="sm"
                                                                            variant="outline"
                                                                            className="gap-1"
                                                                            disabled={
                                                                                gcmAutoRunning ||
                                                                                gcmAutoRules.length >=
                                                                                    GCM_AUTO_MAX_RULES
                                                                            }
                                                                            onClick={() =>
                                                                                setGcmAutoRules(
                                                                                    [
                                                                                        ...gcmAutoRules,
                                                                                        emptyGcmAutoRule(
                                                                                            gcmAutoMode,
                                                                                        ),
                                                                                    ],
                                                                                )
                                                                            }
                                                                        >
                                                                            <Plus className="size-3.5" />
                                                                            Tambah
                                                                            aturan
                                                                        </Button>
                                                                        {/* CLEAR goes to the logger at once (rules only — sources and
                                                                        parameters stay). Refused by firmware while AUTO runs. */}
                                                                        {actionButton(
                                                                            'Hapus semua aturan',
                                                                            'GCM_AUTO',
                                                                            () =>
                                                                                void clearGcmAutoRules(
                                                                                    selectedGcm,
                                                                                ),
                                                                            'destructive',
                                                                            `Hapus semua ${gcmAuto.count} aturan Auto GCM${selectedGcm} di logger? Sensor dan parameter tetap tersimpan.`,
                                                                            gcmAutoRunning ||
                                                                                gcmAuto.count ===
                                                                                    0,
                                                                            Trash2,
                                                                        )}
                                                                        {gcmAutoRules.length >
                                                                            0 &&
                                                                            (gcmAutoIssues.length ===
                                                                            0 ? (
                                                                                <Badge
                                                                                    variant="outline"
                                                                                    className="gap-1 text-emerald-600"
                                                                                >
                                                                                    <Check className="size-3" />
                                                                                    Aturan
                                                                                    valid,
                                                                                    tidak
                                                                                    tumpang-tindih
                                                                                </Badge>
                                                                            ) : (
                                                                                <Badge
                                                                                    variant="outline"
                                                                                    className="gap-1 text-red-600"
                                                                                >
                                                                                    <TriangleAlert className="size-3" />
                                                                                    {
                                                                                        gcmAutoIssues.length
                                                                                    }{' '}
                                                                                    masalah
                                                                                    pada
                                                                                    aturan
                                                                                </Badge>
                                                                            ))}
                                                                        {gcmAutoDirty && (
                                                                            <span className="text-xs text-amber-600">
                                                                                Ada
                                                                                perubahan
                                                                                belum
                                                                                disimpan
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    {actionButton(
                                                                        gcmAutoRunning
                                                                            ? 'Simpan parameter'
                                                                            : 'Simpan konfigurasi',
                                                                        'GCM_AUTO',
                                                                        () =>
                                                                            void saveGcmAuto(
                                                                                selectedGcm,
                                                                            ),
                                                                        'outline',
                                                                        undefined,
                                                                        !gcmAutoDirty,
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </>
                                                    )}
                                                </GcmSubCard>
                                            )}
                                        </div>
                                    </div>
                                )}
                        </CommandCard>
                    </TabsContent>

                    {/* ── Logic Output: digital mode-3 relay config + ON/OFF control ── */}
                    <TabsContent value="logicout" className="mt-4 grid gap-4">
                        <LogicOutCard
                            maxChannels={maxDigitalChannel(logger)}
                            devices={digitalOutputs}
                            canSend={canSend}
                            command={gcmGet}
                            persist={persistDigitalOutputs}
                        />
                    </TabsContent>

                    {/* ── MAP_DATA: name-based telemetry/LCD/SD ordering ── */}
                    <TabsContent value="map" className="mt-4 grid gap-4">
                        <CommandCard
                            title="Data Map — Urutan Sensor"
                            description=""
                            icon={ListOrdered}
                        >
                            {mapBody}
                        </CommandCard>
                    </TabsContent>

                    {extraTabs.map((tab) => (
                        <TabsContent
                            key={tab.value}
                            value={tab.value}
                            className="mt-4 grid gap-4"
                        >
                            {tab.content}
                        </TabsContent>
                    ))}
                </Tabs>

                {syncState && (
                    <SyncProgressOverlay
                        data={syncState}
                        overallProgress={syncOverall}
                        stepProgress={syncProgress}
                        onCancel={cancelSync}
                    />
                )}

                {/* Animated error popup for GCM-family read failures (e.g. Modbus read fail). */}
                <AlertDialog
                    open={gcmError !== null}
                    onOpenChange={(open) => {
                        if (!open) setGcmError(null);
                    }}
                >
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle className="text-red-600">
                                GCM Read Failed
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                                {gcmError}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogAction
                                onClick={() => setGcmError(null)}
                            >
                                Close
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>

                {/* Warning popup for duplicate GCM slave IDs in the Binding Slave section. */}
                <AlertDialog
                    open={bindingError !== null}
                    onOpenChange={(open) => {
                        if (!open) setBindingError(null);
                    }}
                >
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle className="text-amber-600">
                                Duplicate Slave ID
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                                {bindingError}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogAction
                                onClick={() => setBindingError(null)}
                            >
                                Close
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>

                {/* Styled confirmation popup for actionButtons that require a confirm. */}
                <AlertDialog
                    open={confirmDialog !== null}
                    onOpenChange={(open) => {
                        if (!open) setConfirmDialog(null);
                    }}
                >
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Konfirmasi</AlertDialogTitle>
                            <AlertDialogDescription>
                                {confirmDialog?.message}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Batal</AlertDialogCancel>
                            <AlertDialogAction
                                onClick={() => {
                                    const action = confirmDialog?.onConfirm;
                                    setConfirmDialog(null);
                                    action?.();
                                }}
                            >
                                Ya, lanjutkan
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </div>
        );
    },
);

/**
 * Standalone route wrapper (kept for the /loggers/{id}/protocol URL). The panel
 * itself now also renders inside the logger detail page's "Advanced Settings" tab.
 */
export default function ProtocolPage({ logger }: ProtocolPageProps) {
    const breadcrumbs: BreadcrumbItem[] = [
        { title: 'Loggers', href: '/loggers' },
        { title: logger.name, href: `/loggers/${logger.id}` },
        { title: 'Advanced Settings', href: `/loggers/${logger.id}/protocol` },
    ];

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={`${logger.name} · Advanced Settings`} />
            <LoggerToaster />
            <div className="flex flex-col gap-6 p-4 md:p-6">
                <Link
                    href={`/loggers/${logger.id}`}
                    className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                >
                    <ArrowLeft className="size-4" />
                    Back to logger
                </Link>

                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                        <div className="flex flex-wrap items-center gap-3">
                            <h1 className="text-xl font-bold">
                                Advanced Settings
                            </h1>
                            <Badge variant="outline" className="capitalize">
                                {logger.status}
                            </Badge>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                            <span className="flex items-center gap-1">
                                <Terminal className="size-3.5" />
                                {logger.name}
                            </span>
                            {logger.serialNumber && (
                                <span>{logger.serialNumber}</span>
                            )}
                            {logger.deviceIdentifier && (
                                <span className="font-mono text-xs">
                                    ID {logger.deviceIdentifier}
                                </span>
                            )}
                            {logger.model && <span>{logger.model}</span>}
                            {logger.firmwareVersion && (
                                <span className="font-mono text-xs">
                                    {logger.firmwareVersion}
                                </span>
                            )}
                        </div>
                    </div>
                </div>

                {/* Advanced Settings content is now split across dedicated panels (the logger
                    detail page hosts each in its own tab). Stacked here for the standalone route. */}
                <div className="flex flex-col gap-4">
                    <ProtocolPanel logger={logger} ioRow />
                    <ProtocolPanel logger={logger} powerOnly />
                    <ProtocolPanel logger={logger} ftpOnly />
                </div>
            </div>
        </AppLayout>
    );
}
