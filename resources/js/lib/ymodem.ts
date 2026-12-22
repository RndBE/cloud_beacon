// YMODEM sender for the logger bootloader, the browser twin of BEACON-LOGGER2MB/tools/uart_flash.py
// (protocol and receiver notes: BEACON_LOGGER/docs/YMODEM_TEKNIK.md).
//
//   bootloader 'C' (every 1 s, up to 60 s)
//   → block 0 [SOH 00 FF] "name\0size\0" (128 B)   ← erase happens before its ACK, then 'C'
//   → blocks 1..n [STX nn ~nn] 1024 B + CRC-16/XMODEM, stop-and-wait on ACK / NAK / CAN
//   → EOT (NAK) → EOT (ACK) → 'C' → empty block 0 closes the batch
//
// Dependency-free on purpose so tests/Frontend can transpile and exercise it directly.

export const SOH = 0x01;
export const STX = 0x02;
export const EOT = 0x04;
export const ACK = 0x06;
export const NAK = 0x15;
export const CAN = 0x18;
export const CRC_REQUEST = 0x43; // 'C'

// The application area starts after the 64 KB bootloader (sectors 0-3).
export const APP_BASE = 0x08010000;

/** Byte link the sender talks over: the logger's USB serial port in raw mode. */
export interface YmodemLink {
    write(data: Uint8Array): Promise<void>;
    /** Next received byte, or null when none arrived within `timeoutMs`. */
    readByte(timeoutMs: number): Promise<number | null>;
    /** Drop whatever has been received but not read yet. */
    discardInput(): void;
}

export type YmodemStage = 'waiting' | 'header' | 'data' | 'finishing' | 'done';

export interface YmodemProgress {
    stage: YmodemStage;
    /** Data blocks the receiver acknowledged, out of `totalBlocks`. */
    block: number;
    totalBlocks: number;
    /** Blocks sent again after a NAK or a missing ACK. */
    retries: number;
}

export interface YmodemOptions {
    onProgress?: (progress: YmodemProgress) => void;
    signal?: AbortSignal;
    /** How long to wait for the bootloader's first 'C'. */
    waitForReceiverMs?: number;
    /** Wait for ACK after a data block; the receiver writes flash before it answers. */
    ackTimeoutMs?: number;
    /** Wait for ACK after the header; the receiver erases the app sectors first. */
    eraseTimeoutMs?: number;
    blockRetries?: number;
}

export class YmodemError extends Error {
    /** True once the bootloader acknowledged the header and erased the old application. */
    readonly flashErased: boolean;

    constructor(message: string, flashErased: boolean) {
        super(message);
        this.name = 'YmodemError';
        this.flashErased = flashErased;
    }
}

export function crc16Xmodem(data: Uint8Array): number {
    let crc = 0;
    for (const byte of data) {
        crc ^= byte << 8;
        for (let bit = 0; bit < 8; bit++) {
            crc =
                crc & 0x8000
                    ? ((crc << 1) ^ 0x1021) & 0xffff
                    : (crc << 1) & 0xffff;
        }
    }
    return crc;
}

/** One packet: [SOH|STX] [seq] [255-seq] payload padded with 0x00 to 128/1024 B, CRC big-endian. */
export function buildBlock(
    seq: number,
    payload: Uint8Array,
    size: 128 | 1024,
): Uint8Array {
    const body = new Uint8Array(size);
    body.set(payload.subarray(0, size));
    const crc = crc16Xmodem(body);
    const block = new Uint8Array(size + 5);
    block[0] = size === 1024 ? STX : SOH;
    block[1] = seq & 0xff;
    block[2] = ~seq & 0xff;
    block.set(body, 3);
    block[size + 3] = crc >> 8;
    block[size + 4] = crc & 0xff;
    return block;
}

/** Block 0: file name, NUL, decimal size, NUL. The bootloader trims the last block to this size. */
export function buildHeaderBlock(name: string, size: number): Uint8Array {
    const text = new TextEncoder().encode(`${name}\0${size}\0`);
    return buildBlock(0, text, 128);
}

/**
 * Checks that `image` looks like a raw application .bin for APP_BASE: its vector table starts
 * with a stack pointer in SRAM/CCM and a Thumb reset handler inside the image. The bootloader
 * accepts anything, so this is the only guard against flashing an .elf/.hex or the bootloader.
 * Returns null when the image is acceptable.
 */
export function checkAppImage(
    image: Uint8Array,
    maxBytes = 1984 * 1024,
): string | null {
    if (image.length < 8) return 'File firmware terlalu kecil.';
    if (image.length > maxBytes)
        return `File firmware ${Math.round(image.length / 1024)} KB melebihi kapasitas ${Math.round(maxBytes / 1024)} KB.`;
    const view = new DataView(image.buffer, image.byteOffset, image.byteLength);
    const stack = view.getUint32(0, true);
    const reset = view.getUint32(4, true);
    const inRam =
        (stack >= 0x20000000 && stack <= 0x20030000) ||
        (stack >= 0x10000000 && stack <= 0x10010000);
    const resetAddress = reset & ~1;
    if (
        !inRam ||
        (reset & 1) !== 1 ||
        resetAddress < APP_BASE ||
        resetAddress >= APP_BASE + image.length
    )
        return 'Ini bukan firmware aplikasi logger (.bin untuk alamat 0x08010000). Pastikan file .bin, bukan .hex/.elf atau bootloader.';
    return null;
}

async function waitFor(
    link: YmodemLink,
    wanted: readonly number[],
    timeoutMs: number,
    signal?: AbortSignal,
): Promise<number | null> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        if (signal?.aborted)
            throw new DOMException('Dibatalkan.', 'AbortError');
        const left = deadline - Date.now();
        if (left <= 0) return null;
        const byte = await link.readByte(Math.min(left, 250));
        if (byte !== null && wanted.includes(byte)) return byte;
    }
}

/**
 * Sends `image` to a YMODEM receiver that is already sending 'C' (or about to). Resolves when
 * the closing block is acknowledged; rejects with YmodemError otherwise.
 */
export async function ymodemSend(
    link: YmodemLink,
    image: Uint8Array,
    name: string,
    options: YmodemOptions = {},
): Promise<void> {
    const {
        onProgress,
        signal,
        waitForReceiverMs = 30000,
        ackTimeoutMs = 3000,
        eraseTimeoutMs = 15000,
        blockRetries = 10,
    } = options;
    const totalBlocks = Math.ceil(image.length / 1024);
    let erased = false;
    let retries = 0;
    let block = 0;
    const report = (stage: YmodemStage) =>
        onProgress?.({ stage, block, totalBlocks, retries });
    const fail = (message: string): never => {
        throw new YmodemError(message, erased);
    };

    // Stop-and-wait: send, then wait for the answer; resend the same packet on NAK or silence.
    const sendBlock = async (
        packet: Uint8Array,
        timeoutMs: number,
        label: string,
    ) => {
        for (let attempt = 0; attempt < blockRetries; attempt++) {
            if (attempt > 0) {
                retries++;
                report(block === 0 && !erased ? 'header' : 'data');
            }
            link.discardInput();
            await link.write(packet);
            const answer = await waitFor(
                link,
                [ACK, NAK, CAN],
                timeoutMs,
                signal,
            );
            if (answer === ACK) return;
            if (answer === CAN)
                fail(`Bootloader membatalkan transfer (CAN) saat ${label}.`);
        }
        fail(`${label} tidak di-ACK setelah ${blockRetries} kali kirim.`);
    };

    report('waiting');
    link.discardInput();
    if (
        (await waitFor(link, [CRC_REQUEST], waitForReceiverMs, signal)) === null
    )
        fail(
            "Bootloader tidak merespons (tidak ada sinyal 'C'). Pastikan logger tersambung lewat USB.",
        );

    report('header');
    await sendBlock(
        buildHeaderBlock(name, image.length),
        eraseTimeoutMs,
        'Header',
    );
    erased = true;
    if ((await waitFor(link, [CRC_REQUEST], 10000, signal)) === null)
        fail('Bootloader tidak siap menerima data setelah menghapus flash.');

    report('data');
    for (let i = 0; i < totalBlocks; i++) {
        await sendBlock(
            buildBlock(i + 1, image.subarray(i * 1024, (i + 1) * 1024), 1024),
            ackTimeoutMs,
            `Blok ${i + 1}/${totalBlocks}`,
        );
        block = i + 1;
        report('data');
    }

    // EOT: the receiver NAKs the first one to rule out noise, then ACKs the second.
    report('finishing');
    let eotAcked = false;
    for (let attempt = 0; attempt < 5 && !eotAcked; attempt++) {
        await link.write(new Uint8Array([EOT]));
        eotAcked = (await waitFor(link, [ACK, NAK], 5000, signal)) === ACK;
    }
    if (!eotAcked) fail('Bootloader tidak mengonfirmasi akhir file (EOT).');

    // An empty block 0 ends the batch; the bootloader then starts the new application.
    if ((await waitFor(link, [CRC_REQUEST], 5000, signal)) !== null) {
        await sendBlock(
            buildBlock(0, new Uint8Array(0), 128),
            3000,
            'Blok penutup',
        ).catch(() => {
            // The image is complete at this point; a lost closing ACK is harmless.
        });
    }
    report('done');
}
