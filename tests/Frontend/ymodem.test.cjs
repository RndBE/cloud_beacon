/* eslint-disable @typescript-eslint/no-require-imports */
/* global __dirname, require */

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

// ymodem.ts is dependency-free, so it is transpiled and run for real.
const transpiled = ts.transpileModule(
    readFileSync(path.resolve(__dirname, '../../resources/js/lib/ymodem.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } },
).outputText;
const shim = { exports: {} };
new Function('exports', 'require', 'module', transpiled)(shim.exports, require, shim);
const y = shim.exports;

// A bootloader stand-in following YMODEM_ReceiveToFlash(): 'C', header → ACK + 'C', data blocks
// checked for sequence and CRC, EOT → NAK then ACK + 'C', closing block → ACK.
function fakeBootloader({ nakBlocks = [], silent = false, cancelAt = null } = {}) {
    const rx = [];
    const waiters = [];
    const state = { size: null, name: null, data: [], expected: 1, eot: 0, closed: false, nakked: new Set() };
    const send = (...bytes) => {
        rx.push(...bytes);
        while (waiters.length && rx.length) waiters.shift()(rx.shift());
    };

    const onPacket = (pkt) => {
        if (pkt.length === 1 && pkt[0] === y.EOT) {
            state.eot++;
            if (state.eot === 1) send(y.NAK);
            else send(y.ACK, y.CRC_REQUEST);
            return;
        }
        const size = pkt[0] === y.STX ? 1024 : 128;
        assert.equal(pkt.length, size + 5);
        assert.equal(pkt[1] ^ pkt[2], 0xff);
        const body = pkt.subarray(3, size + 3);
        assert.equal((pkt[size + 3] << 8) | pkt[size + 4], y.crc16Xmodem(body));
        const seq = pkt[1];
        if (seq === 0 && state.size === null) {
            const text = new TextDecoder().decode(body).split('\0');
            state.name = text[0];
            state.size = Number(text[1]);
            send(y.ACK, y.CRC_REQUEST);
            return;
        }
        if (seq === 0 && state.eot >= 2) {
            assert.equal(body[0], 0, 'closing block has an empty name');
            state.closed = true;
            send(y.ACK);
            return;
        }
        if (cancelAt === seq) {
            send(y.CAN, y.CAN);
            return;
        }
        if (nakBlocks.includes(seq) && !state.nakked.has(seq)) {
            state.nakked.add(seq);
            send(y.NAK);
            return;
        }
        assert.equal(seq, state.expected & 0xff);
        state.data.push(...body);
        state.expected++;
        send(y.ACK);
    };

    const link = {
        async write(data) {
            onPacket(Uint8Array.from(data));
        },
        readByte(timeoutMs) {
            if (rx.length) return Promise.resolve(rx.shift());
            // Like the real bootloader, keep asking with 'C' until a header arrives.
            if (!silent && state.size === null) return Promise.resolve(y.CRC_REQUEST);
            return new Promise((resolve) => {
                const timer = setTimeout(() => {
                    const i = waiters.indexOf(fn);
                    if (i >= 0) waiters.splice(i, 1);
                    resolve(null);
                }, Math.min(timeoutMs, 20));
                const fn = (b) => {
                    clearTimeout(timer);
                    resolve(b);
                };
                waiters.push(fn);
            });
        },
        discardInput() {
            rx.length = 0;
        },
    };
    return { link, state, written: () => Uint8Array.from(state.data.slice(0, state.size)) };
}

const image = (n) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + 3) & 0xff);

test('CRC-16/XMODEM matches the reference value', () => {
    assert.equal(y.crc16Xmodem(new TextEncoder().encode('123456789')), 0x31c3);
});

test('blocks carry the sequence, its complement, zero padding and a big-endian CRC', () => {
    const block = y.buildBlock(258, Uint8Array.from([1, 2, 3]), 1024);
    assert.equal(block.length, 1029);
    assert.deepEqual([block[0], block[1], block[2]], [y.STX, 2, 0xfd]);
    assert.deepEqual([...block.subarray(3, 7)], [1, 2, 3, 0]);
    const header = y.buildHeaderBlock('BL-1100-v2.2.3.bin', 245760);
    assert.equal(header[0], y.SOH);
    assert.equal(new TextDecoder().decode(header.subarray(3, 30)).split('\0').slice(0, 2).join('|'), 'BL-1100-v2.2.3.bin|245760');
});

test('sends a whole image, resending a NAKed block, and the bootloader writes it exactly', async () => {
    const data = image(3 * 1024 + 300);
    const boot = fakeBootloader({ nakBlocks: [2] });
    const stages = [];
    await y.ymodemSend(boot.link, data, 'fw.bin', {
        onProgress: (p) => stages.push(`${p.stage}:${p.block}/${p.totalBlocks}:${p.retries}`),
    });
    assert.equal(boot.state.name, 'fw.bin');
    assert.equal(boot.state.size, data.length);
    assert.deepEqual(boot.written(), data);
    assert.ok(boot.state.closed, 'closing block sent');
    assert.ok(stages.includes('data:4/4:1'), stages.join(' '));
    assert.equal(stages.at(-1), 'done:4/4:1');
});

test('no bootloader answer fails before anything is erased', async () => {
    const boot = fakeBootloader({ silent: true });
    await assert.rejects(y.ymodemSend(boot.link, image(2048), 'fw.bin', { waitForReceiverMs: 60 }), (e) => {
        assert.equal(e.flashErased, false);
        return /tidak merespons/.test(e.message);
    });
});

test('a cancel from the bootloader after the header reports the flash as erased', async () => {
    const boot = fakeBootloader({ cancelAt: 2 });
    await assert.rejects(y.ymodemSend(boot.link, image(4096), 'fw.bin'), (e) => {
        assert.equal(e.flashErased, true);
        return /CAN/.test(e.message);
    });
});

test('only raw application images for 0x08010000 are accepted', () => {
    const app = new Uint8Array(4096);
    const view = new DataView(app.buffer);
    view.setUint32(0, 0x20020000, true);
    view.setUint32(4, 0x08010201, true);
    assert.equal(y.checkAppImage(app), null);

    view.setUint32(4, 0x08000201, true); // bootloader's own vector table
    assert.match(y.checkAppImage(app), /bukan firmware aplikasi/);
    view.setUint32(4, 0x08010201, true);
    view.setUint32(0, 0x3a303030, true); // ":000" — an Intel HEX file
    assert.match(y.checkAppImage(app), /bukan firmware aplikasi/);
    view.setUint32(0, 0x20020000, true);
    assert.match(y.checkAppImage(app, 1024), /melebihi kapasitas/);
});
