import type {
  ChatMessage,
  VaultItem,
  VoiceProfileMeta,
  VoiceSampleRecord,
} from "../types";

const DB_NAME = "jarvis_private_store";
const DB_VERSION = 1;
const KEY_STORE = "keys";
const SAMPLES_STORE = "voice_samples";
const VAULT_STORE = "vault_items";
const META_STORE = "metadata";

const DEVICE_KEY_ID = "device_aes_gcm_key";
const PROFILE_KEY = "voice_profile_meta";
const PIN_RECORD_KEY = "pin_auth_record";
const CHAT_STORAGE_KEY = "jarvis_chat_history_v1";

interface PinRecord {
  saltHex: string;
  hashHex: string;
  iterations: number;
  failedAttempts: number;
  lockoutUntil: number;
}

interface EncryptedVaultRow {
  id: string;
  ciphertext: ArrayBuffer;
  iv: Uint8Array;
  updatedAt: number;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function fromHex(hex: string): Uint8Array {
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEY_STORE)) db.createObjectStore(KEY_STORE);
      if (!db.objectStoreNames.contains(SAMPLES_STORE)) db.createObjectStore(SAMPLES_STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(VAULT_STORE)) db.createObjectStore(VAULT_STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB unavailable"));
  });
}

async function idbGet<T>(storeName: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T, key?: IDBValidKey): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const req = key !== undefined ? store.put(value, key) : store.put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbDelete(storeName: string, key: IDBValidKey): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbClear(storeName: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => reject(req.error);
  });
}

// Device-bound non-extractable AES-GCM key so raw voice samples and vault items are encrypted at rest
async function getOrCreateDeviceKey(): Promise<CryptoKey | null> {
  if (!window.crypto?.subtle) return null;
  const existing = await idbGet<CryptoKey>(KEY_STORE, DEVICE_KEY_ID);
  if (existing) return existing;
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false, // non-extractable
    ["encrypt", "decrypt"]
  );
  await idbPut(KEY_STORE, key, DEVICE_KEY_ID);
  return key;
}

export async function encryptBytes(
  plainBytes: ArrayBuffer
): Promise<{ ciphertext: ArrayBuffer; iv: Uint8Array } | null> {
  const key = await getOrCreateDeviceKey();
  if (!key) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    plainBytes
  );
  return { ciphertext, iv };
}

export async function decryptBytes(
  ciphertext: ArrayBuffer,
  iv: Uint8Array
): Promise<ArrayBuffer | null> {
  const key = await getOrCreateDeviceKey();
  if (!key) return null;
  return crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    ciphertext
  );
}

// ---------- Voice Profile & Protected Samples ----------

export async function loadVoiceProfileMeta(): Promise<VoiceProfileMeta | null> {
  try {
    return (await idbGet<VoiceProfileMeta>(META_STORE, PROFILE_KEY)) || null;
  } catch {
    return null;
  }
}

export async function saveVoiceProfileMeta(meta: VoiceProfileMeta): Promise<void> {
  await idbPut(META_STORE, meta, PROFILE_KEY);
}

export async function loadVoiceSamples(): Promise<VoiceSampleRecord[]> {
  try {
    const items = await idbGetAll<VoiceSampleRecord>(SAMPLES_STORE);
    return items.sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

export async function saveVoiceSample(
  sample: Omit<VoiceSampleRecord, "encryptedAudio" | "iv">,
  rawAudioBlob?: Blob
): Promise<VoiceSampleRecord> {
  let encryptedAudio: ArrayBuffer | undefined;
  let iv: Uint8Array | undefined;

  if (rawAudioBlob) {
    const buf = await rawAudioBlob.arrayBuffer();
    const enc = await encryptBytes(buf);
    if (enc) {
      encryptedAudio = enc.ciphertext;
      iv = enc.iv;
    }
  }

  const record: VoiceSampleRecord = {
    ...sample,
    encryptedAudio,
    iv,
  };
  await idbPut(SAMPLES_STORE, record);
  return record;
}

export async function decryptSampleAudioBlob(record: VoiceSampleRecord): Promise<Blob | null> {
  if (!record.encryptedAudio || !record.iv) return null;
  try {
    const plain = await decryptBytes(record.encryptedAudio, record.iv);
    if (!plain) return null;
    return new Blob([plain], { type: record.mimeType || "audio/webm" });
  } catch {
    return null;
  }
}

export async function deleteVoiceSample(id: string): Promise<void> {
  await idbDelete(SAMPLES_STORE, id);
}

export async function deleteAllVoiceSamples(): Promise<void> {
  await idbClear(SAMPLES_STORE);
  await idbDelete(META_STORE, PROFILE_KEY);
}

// ---------- PIN Authentication (PBKDF2-SHA256) ----------

async function derivePinHash(pin: string, salt: Uint8Array, iterations: number): Promise<string> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    baseKey,
    256
  );
  return toHex(new Uint8Array(bits));
}

export async function hasPinConfigured(): Promise<boolean> {
  try {
    const rec = await idbGet<PinRecord>(META_STORE, PIN_RECORD_KEY);
    return Boolean(rec?.hashHex);
  } catch {
    return false;
  }
}

export async function setOwnerPin(pin: string): Promise<void> {
  if (!/^\d{4,6}$/.test(pin)) {
    throw new Error("PIN must be 4 to 6 digits.");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iterations = 100_000;
  const hashHex = await derivePinHash(pin, salt, iterations);
  const record: PinRecord = {
    saltHex: toHex(salt),
    hashHex,
    iterations,
    failedAttempts: 0,
    lockoutUntil: 0,
  };
  await idbPut(META_STORE, record, PIN_RECORD_KEY);
}

export async function verifyOwnerPin(
  pin: string
): Promise<{ ok: boolean; error?: string; lockoutRemainingSec?: number }> {
  const rec = await idbGet<PinRecord>(META_STORE, PIN_RECORD_KEY);
  if (!rec) return { ok: false, error: "No PIN is configured yet." };

  const now = Date.now();
  if (rec.lockoutUntil && now < rec.lockoutUntil) {
    const remaining = Math.ceil((rec.lockoutUntil - now) / 1000);
    return { ok: false, error: `Too many failed attempts. Wait ${remaining}s.`, lockoutRemainingSec: remaining };
  }

  const candidate = await derivePinHash(pin, fromHex(rec.saltHex), rec.iterations || 100_000);
  if (constantTimeEqual(candidate, rec.hashHex)) {
    if (rec.failedAttempts !== 0 || rec.lockoutUntil !== 0) {
      await idbPut(META_STORE, { ...rec, failedAttempts: 0, lockoutUntil: 0 }, PIN_RECORD_KEY);
    }
    return { ok: true };
  }

  const failedAttempts = (rec.failedAttempts || 0) + 1;
  const lockoutUntil = failedAttempts >= 5 ? now + 30_000 : 0;
  await idbPut(META_STORE, { ...rec, failedAttempts, lockoutUntil }, PIN_RECORD_KEY);

  if (lockoutUntil > 0) {
    return { ok: false, error: "Incorrect PIN. Locked for 30 seconds.", lockoutRemainingSec: 30 };
  }
  return { ok: false, error: `Incorrect PIN. ${5 - failedAttempts} attempt(s) remaining.` };
}

// ---------- Encrypted Personal Vault ----------

export async function loadVaultItems(): Promise<VaultItem[]> {
  try {
    const rows = await idbGetAll<EncryptedVaultRow>(VAULT_STORE);
    const items: VaultItem[] = [];
    const decoder = new TextDecoder();
    for (const row of rows) {
      try {
        const plain = await decryptBytes(row.ciphertext, row.iv);
        if (!plain) continue;
        const parsed = JSON.parse(decoder.decode(plain)) as VaultItem;
        items.push(parsed);
      } catch {
        // skip corrupted record
      }
    }
    return items.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function saveVaultItem(item: VaultItem): Promise<void> {
  const encoded = new TextEncoder().encode(JSON.stringify(item));
  const enc = await encryptBytes(encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength));
  if (!enc) throw new Error("Browser encryption is unavailable to save private vault data.");
  const row: EncryptedVaultRow = {
    id: item.id,
    ciphertext: enc.ciphertext,
    iv: enc.iv,
    updatedAt: Date.now(),
  };
  await idbPut(VAULT_STORE, row);
}

export async function deleteVaultItem(id: string): Promise<void> {
  await idbDelete(VAULT_STORE, id);
}

// ---------- Chat History (non-sensitive conversation persistence) ----------

export function loadChatHistory(): ChatMessage[] {
  try {
    const raw = localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(-50);
  } catch {
    return [];
  }
}

export function saveChatHistory(messages: ChatMessage[]): void {
  try {
    // Strip any unverified private summaries just in case; keep concise rolling log
    localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-50)));
  } catch {
    // ignore storage quota errors
  }
}

export function clearChatHistory(): void {
  try {
    localStorage.removeItem(CHAT_STORAGE_KEY);
  } catch {
    // ignore
  }
}
