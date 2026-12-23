<?php

namespace App\Services;

use RuntimeException;

/**
 * Seals the API key of an HTTP_PUSH header so it never crosses the MQTT broker in the clear.
 *
 * Wire format (agreed with the firmware): "enc:" + base64(nonce[12] . ciphertext . tag[16]),
 * AES-128-GCM, no padding. The AAD is "<logger id>|<url>" and must equal the url in the same SET
 * command byte for byte, otherwise the logger answers "decrypt failed" and keeps the old setting.
 * The AAD also ties a ciphertext to one logger and one destination, so it cannot be replayed
 * against another logger or another address.
 *
 * Runs on the server only: the key must never be shipped to the browser.
 */
class HttpPushCrypto
{
    private const NONCE_BYTES = 12;

    private const TAG_BYTES = 16;

    /**
     * @param  string  $nonce  Only for known-answer tests; leave null so every message gets a fresh one.
     */
    public static function encryptKey(string $idLogger, string $url, string $key, string $keyHex, ?string $nonce = null): string
    {
        if (! self::isValidKeyHex($keyHex)) {
            throw new RuntimeException('Kunci AES HTTP Push harus 32 karakter hex.');
        }

        $nonce ??= random_bytes(self::NONCE_BYTES);
        if (strlen($nonce) !== self::NONCE_BYTES) {
            throw new RuntimeException('Nonce harus 12 byte.');
        }

        $tag = '';
        $cipher = openssl_encrypt(
            $key,
            'aes-128-gcm',
            hex2bin($keyHex),
            OPENSSL_RAW_DATA,
            $nonce,
            $tag,
            "{$idLogger}|{$url}",
            self::TAG_BYTES,
        );

        if ($cipher === false || strlen($tag) !== self::TAG_BYTES) {
            throw new RuntimeException('Enkripsi key gagal.');
        }

        return 'enc:'.base64_encode($nonce.$cipher.$tag);
    }

    public static function isValidKeyHex(?string $keyHex): bool
    {
        return is_string($keyHex) && preg_match('/^[0-9a-fA-F]{32}$/', $keyHex) === 1;
    }
}
