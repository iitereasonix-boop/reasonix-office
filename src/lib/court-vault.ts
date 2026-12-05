// Court mode storage: the day's papers, encrypted with a key derived from the lawyer's PIN, kept in
// IndexedDB on this device only until they expire. Nothing readable is ever written to disk.

const DB = "court-mode";
const STORE = "vault";
const ITERATIONS = 250_000;
export const MAX_ATTEMPTS = 5;

export type Sealed = { iv: number[]; data: ArrayBuffer };
export type VaultFile = { id: string; title: string; mimeType: string; fileName: string; sealed: Sealed };
export type Vault = { salt: number[]; createdAt: number; expiresAt: number; attempts: number; index: Sealed; files: VaultFile[] };
export type VaultIndex = {
  date: string;
  hearings: { id: string; startsAt: string; purpose: string | null; courtroom: string | null; judge: string | null; caseNumber: string; title: string; court: string | null; client: string; phone: string; opposing: string[]; summary: string | null; documentIds: string[] }[];
  pages: Record<string, { page: number; text: string }[]>;
};

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = action(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export const readVault = () => run<Vault | undefined>("readonly", (store) => store.get("current"));
export const writeVault = (vault: Vault) => run("readwrite", (store) => store.put(vault, "current"));
export const wipeVault = () => run("readwrite", (store) => store.delete("current"));

/** Reads the vault, deleting it first if its time is up. */
export async function liveVault() {
  const vault = await readVault();
  if (vault && vault.expiresAt <= Date.now()) { await wipeVault(); return null; }
  return vault ?? null;
}

export async function deriveKey(pin: string, salt: Uint8Array) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: salt as BufferSource, iterations: ITERATIONS, hash: "SHA-256" }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function seal(key: CryptoKey, data: ArrayBuffer | Uint8Array): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv: [...iv], data: await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data as BufferSource) };
}

export const unseal = (key: CryptoKey, sealed: Sealed) => crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(sealed.iv) }, key, sealed.data);
export const sealJson = (key: CryptoKey, value: unknown) => seal(key, new TextEncoder().encode(JSON.stringify(value)));
export const unsealJson = async <T,>(key: CryptoKey, sealed: Sealed) => JSON.parse(new TextDecoder().decode(await unseal(key, sealed))) as T;
