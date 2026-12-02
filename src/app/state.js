/**
 * Application state store for QT-Viewer.
 */

export function createAppState() {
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

export function getActiveBundle(state) {
  if (state.activeBundleIdx < 0 || state.activeBundleIdx >= state.bundles.length) {
    return null;
  }
  return state.bundles[state.activeBundleIdx];
}

export function getFilteredAssets(state) {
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
