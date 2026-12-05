import type { AppState, AssetRecord, ParsedBundle } from "../types";

export function createAppState(): AppState {
  return {
    bundles: [],
    activeBundleIdx: -1,
    selectedAssetId: null,
    checkedAssetIds: new Set(),
    filters: {
      query: "",
      serializedFile: "all",
      status: "all",
      category: "All"
    },
    visibleLimit: 250,
    loading: {
      active: false,
      stage: null,
      percent: 0,
      detail: ""
    },
    error: null
  };
}

export function getActiveBundle(state: AppState): ParsedBundle | null {
  if (state.activeBundleIdx < 0 || state.activeBundleIdx >= state.bundles.length) {
    return null;
  }
  return state.bundles[state.activeBundleIdx];
}

export function getFilteredAssets(state: AppState): AssetRecord[] {
  const active = getActiveBundle(state);
  if (!active) return [];

  const q = state.filters.query.trim().toLowerCase();
  const sf = state.filters.serializedFile;
  const st = state.filters.status;
  const cat = state.filters.category;

  return active.assets.filter((a) => {
    if (sf !== "all" && a.serializedFile !== sf) return false;
    if (st === "extracted" && !a.extracted) return false;
    if (st === "metadata_only" && a.extracted) return false;
    if (cat !== "All" && a.category !== cat) return false;
    if (q) {
      const hay = `${a.name} ${a.className} ${a.pathId}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
