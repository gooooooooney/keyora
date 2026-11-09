import base64
import ctypes
import json
from pathlib import Path

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF


argon = ctypes.CDLL("libargon2.so.1").argon2id_hash_raw
argon.argtypes = [ctypes.c_uint32, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p, ctypes.c_size_t]
argon.restype = ctypes.c_int
kdf = {"algorithm": "Argon2id", "version": 19, "memoryKiB": 65536, "iterations": 3, "parallelism": 4, "outputBytes": 32}
passphrase = "fixture-口令"
vault_id = "7d39b319-20a5-4e3d-bdee-57b6a3f24365"
generation_id = "b82a9464-b17d-423f-885b-aeb6bca7772e"
vault_key = bytes(range(32))


def encoded(value):
    return base64.urlsafe_b64encode(value).decode().rstrip("=")


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def wrapping_key(salt, purpose, scope):
    password = passphrase.encode()
    output = ctypes.create_string_buffer(32)
    result = argon(3, 65536, 4, password, len(password), salt, len(salt), output, 32)
    assert result == 0
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=salt, info=f"keyora:v1:{purpose}:{scope}".encode()).derive(output.raw)


def envelope(purpose, offset):
    salt = bytes(range(offset, offset + 16))
    nonce = bytes(range(offset, offset + 12))
    aad = json_bytes(["keyora-key-envelope", 1, purpose, vault_id, 7, "Argon2id", 19, 65536, 3, 4, 32, encoded(salt)])
    ciphertext = AESGCM(wrapping_key(salt, purpose, f"{vault_id}:7")).encrypt(nonce, vault_key, aad)
    return {"version": 1, "cipher": "AES-256-GCM", "purpose": purpose, "vaultId": vault_id, "keyRevision": 7, "kdf": kdf, "salt": encoded(salt), "nonce": encoded(nonce), "ciphertext": encoded(ciphertext)}


object_text = "虚构跨平台记录"
object_nonce = bytes(range(32, 44))
object_aad = json_bytes(["keyora-object", 1, vault_id, generation_id, "fixture-record", "record", 3])
encrypted_object = {"version": 1, "cipher": "AES-256-GCM", "vaultId": vault_id, "generationId": generation_id, "objectId": "fixture-record", "kind": "record", "revision": 3, "nonce": encoded(object_nonce), "ciphertext": encoded(AESGCM(vault_key).encrypt(object_nonce, object_text.encode(), object_aad))}
backup_plaintext = {"records": [{"id": "fixture-record", "name": "虚构备份", "username": "fixture@example.invalid", "password": "fictional-only", "website": "https://example.invalid", "notes": "固定测试输入", "folderId": None, "favorite": False, "revision": 1, "deletedAt": None}], "folders": []}
backup_salt = bytes(range(48, 64))
backup_nonce = bytes(range(64, 76))
backup_aad = json_bytes(["keyora-backup", 1, "AES-256-GCM", "Argon2id", 19, 65536, 3, 4, 32, encoded(backup_salt)])
backup = {"format": "keyora-backup", "version": 1, "cipher": "AES-256-GCM", "kdf": kdf, "salt": encoded(backup_salt), "nonce": encoded(backup_nonce), "ciphertext": encoded(AESGCM(wrapping_key(backup_salt, "backup", "file")).encrypt(backup_nonce, json_bytes(backup_plaintext), backup_aad))}
fixture = {"reference": "Generated independently with libargon2 argon2id_hash_raw and Python cryptography HKDF-SHA256/AESGCM; deterministic test data only", "passphrase": passphrase, "vaultKeyHex": vault_key.hex(), "masterEnvelope": envelope("master", 0), "recoveryEnvelope": envelope("recovery", 16), "object": encrypted_object, "objectPlaintext": object_text, "backup": backup, "backupPlaintext": backup_plaintext}
Path("tests/vectors/protocol-v1.json").write_text(json.dumps(fixture, ensure_ascii=False, indent=2) + "\n")
print("Generated deterministic master, recovery, object and backup protocol vectors.")
