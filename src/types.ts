export interface AssetDependency {
  fileId: number;
  pathId: string | number | bigint;
  slot: string;
  resolvedName?: string | null;
}

export interface AssetPreviewData {
  kind?: string;
  width?: number;
  height?: number;
  [key: string]: unknown;
}

export interface AssetRecord {
  id: string;
  name: string;
  classId: number;
  className: string;
  category: string;
  pathId: string;
  serializedFile: string;
  byteOffset: number;
  byteSize: number;
  extracted: boolean;
  extension: string | null;
  mimeType: string | null;
  exportBytes: Uint8Array | null;
  reason: string | null;
  dependencies: AssetDependency[];
  previewData: AssetPreviewData;
  metadata: Record<string, unknown>;
}

export interface BundleMetadata {
  fileName: string;
  fileSize: number;
  signature: string;
  formatVersion: number;
  unityVersion: string;
  engineVersion: string;
  headerCompression: string;
  blockCompressions: string[];
  blockCount: number;
}

export interface SerializedFileRecord {
  name: string;
  objectCount: number;
}

export interface ParsedBundle {
  bundle: BundleMetadata;
  serializedFiles: SerializedFileRecord[];
  assets: AssetRecord[];
  assetsById: Map<string, AssetRecord>;
}

export interface AssetFilters {
  query: string;
  serializedFile: string;
  status: "all" | "extracted" | "metadata_only";
  category: string;
}

export interface LoadingState {
  active: boolean;
  stage: string | null;
  percent: number;
  detail: string;
}

export interface AppError {
  title: string;
  message: string;
}

export interface AppState {
  bundles: ParsedBundle[];
  activeBundleIdx: number;
  selectedAssetId: string | null;
  checkedAssetIds: Set<string>;
  filters: AssetFilters;
  visibleLimit: number;
  loading: LoadingState;
  error: AppError | null;
}

export interface AuthState {
  clerkEnabled: boolean;
  isLoaded: boolean;
  isSignedIn: boolean;
  isPaid: boolean;
  userEmail: string | null;
  refreshAccess: (() => Promise<void>) | null;
}
