export const STORAGE_SERVICE = Symbol('STORAGE_SERVICE');

export interface StorageSaveInput {
  buffer: Buffer;
  extension: string;
  mimeType: string;
  folder: string;
}

export interface StoredFile {
  key: string;
  url: string;
}

export interface StorageService {
  save(input: StorageSaveInput): Promise<StoredFile>;
  delete(key: string): Promise<void>;
}
