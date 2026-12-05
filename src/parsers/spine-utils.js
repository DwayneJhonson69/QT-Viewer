/**
 * Spine binary version detection and companion atlas/texture resolution.
 */

const asciiDecoder = new TextDecoder("ascii");
const utf8Decoder = new TextDecoder("utf-8");
const SPINE_VERSION_RE = /^(\d+\.\d+)(?:\.\d+)?$/;

function readVarintString(bytes, offset) {
  let shift = 0;
  let value = 0;
  let pos = offset;
  while (pos < bytes.length && shift <= 28) {
    const b = bytes[pos++];
    value |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      if (value === 0) return { text: null, nextOffset: pos };
      if (value === 1) return { text: "", nextOffset: pos };
      const strLen = value - 1;
      if (pos + strLen > bytes.length || strLen > 64) return null;
      return {
        text: asciiDecoder.decode(bytes.subarray(pos, pos + strLen)),
        nextOffset: pos + strLen
      };
    }
    shift += 7;
  }
  return null;
}

function matchSpineMajorMinor(version) {
  if (!version) return null;
  const match = version.match(SPINE_VERSION_RE);
  return match?.[1] ?? null;
}

/**
 * Detects a Spine major.minor version (e.g. "3.8", "4.1") from binary skeleton bytes.
 * @param {Uint8Array} bytes
 * @param {{ allowHeaderScan?: boolean }} [options]
 * @returns {string | null}
 */
export function detectSpineVersion(bytes, { allowHeaderScan = true } = {}) {
  // Spine 4.x stores an 8-byte hash followed by a varint-prefixed version string.
  if (bytes.length >= 10) {
    const v4 = matchSpineMajorMinor(readVarintString(bytes, 8)?.text);
    if (v4) return v4;
  }

  // Spine 3.x stores a varint-prefixed hash string followed by the version string.
  const v3Hash = readVarintString(bytes, 0);
  if (v3Hash) {
    const v3 = matchSpineMajorMinor(readVarintString(bytes, v3Hash.nextOffset)?.text);
    if (v3) return v3;
  }

  // Fallback for hashless or synthetic binary headers starting directly with the version string.
  const v0 = matchSpineMajorMinor(readVarintString(bytes, 0)?.text);
  if (v0) return v0;

  if (!allowHeaderScan) return null;

  const header = asciiDecoder.decode(bytes.subarray(0, Math.min(bytes.length, 128)));
  const printableHeader = header.replace(/[^\x20-\x7e]/g, " ");
  const match = printableHeader.match(/(?:^|\s)(\d+\.\d+)(?:\.\d+)?(?:\s|$)/);
  return match?.[1] ?? null;
}

function fileStem(name) {
  const baseName = name.split(/[\\/]/).pop() ?? name;
  return baseName.replace(/\.[^.]+$/, "");
}

function spineStem(name) {
  const baseName = name.split(/[\\/]/).pop() ?? name;
  return baseName.replace(/\.(?:bytes|txt)$/i, "").replace(/\.(?:skel|atlas|json)$/i, "");
}

/**
 * Pairs a Spine skeleton asset with its matching atlas and referenced texture pages.
 * @param {any} skeleton
 * @param {any[]} assets
 * @returns {{ atlas: any; textures: Map<string, any> }}
 */
export function findSpineCompanions(skeleton, assets) {
  const skeletonStem = spineStem(skeleton.name);
  const atlasAssets = assets.filter(
    (asset) => asset.extracted && asset.extension?.toLowerCase() === "atlas" && asset.exportBytes
  );
  const sameFileAtlases = atlasAssets.filter((asset) => asset.serializedFile === skeleton.serializedFile);
  const sameNameAtlas = sameFileAtlases.find(
    (asset) => spineStem(asset.name).toLowerCase() === skeletonStem.toLowerCase()
  );
  const atlas = sameNameAtlas ?? (sameFileAtlases.length === 1 ? sameFileAtlases[0] : null);

  if (!atlas?.exportBytes) {
    throw new Error(
      sameFileAtlases.length > 1
        ? "Several Spine atlases are in this file. Select the matching skeleton asset or keep its atlas in the same serialized file."
        : "No matching .atlas TextAsset was found in the skeleton's serialized file."
    );
  }

  const atlasText = utf8Decoder.decode(atlas.exportBytes);
  const pageNames = atlasText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /\.(?:png|jpe?g|webp)$/i.test(line));
  if (pageNames.length === 0) {
    throw new Error("The Spine atlas does not contain a recognized PNG, JPEG, or WebP page name.");
  }

  const textureAssets = assets.filter(
    (asset) => asset.extracted && asset.className === "Texture2D" && asset.exportBytes
  );
  const textures = new Map();
  const missingPages = [];

  for (const pageName of pageNames) {
    const pageStem = fileStem(pageName).toLowerCase();
    const inSameFile = textureAssets.find(
      (asset) => asset.serializedFile === atlas.serializedFile && fileStem(asset.name).toLowerCase() === pageStem
    );
    const texture = inSameFile ?? textureAssets.find((asset) => fileStem(asset.name).toLowerCase() === pageStem);
    if (texture) textures.set(pageName, texture);
    else missingPages.push(pageName);
  }

  if (missingPages.length > 0) {
    throw new Error(`The bundle is missing the texture page${missingPages.length === 1 ? "" : "s"}: ${missingPages.join(", ")}.`);
  }

  return { atlas, textures };
}

/**
 * Recomputes MeshAttachment UVs when a Spine 4.0/4.1 page's Texture2D dimensions differ from
 * the atlas header's declared size (e.g. Unity TextureImporter Max Size downscaling).
 * @param {any} skeletonData
 */
export function recomputeScaledAtlasMeshes(skeletonData) {
  const skins = skeletonData?.skins;
  if (!Array.isArray(skins)) return;

  for (const skin of skins) {
    const slots = skin?.attachments;
    if (!Array.isArray(slots)) continue;
    for (const slotAttachments of slots) {
      if (!slotAttachments || typeof slotAttachments !== "object") continue;
      for (const attachment of Object.values(slotAttachments)) {
        const page = attachment?.region?.page;
        if (!page || !(page.width > 0) || !(page.height > 0) || !page.texture?.getImage) continue;
        const image = page.texture.getImage();
        if (image && (image.width !== page.width || image.height !== page.height)) {
          const atlasWidth = page.width;
          const atlasHeight = page.height;
          page.texture.getImage = () => ({ width: atlasWidth, height: atlasHeight });
        }
      }
    }
  }

  for (const skin of skins) {
    const slots = skin?.attachments;
    if (!Array.isArray(slots)) continue;
    for (const slotAttachments of slots) {
      if (!slotAttachments || typeof slotAttachments !== "object") continue;
      for (const attachment of Object.values(slotAttachments)) {
        if (typeof attachment?.updateRegion === "function") {
          attachment.updateRegion();
        } else if (typeof attachment?.updateUVs === "function") {
          attachment.updateUVs();
        }
      }
    }
  }
}

/**
 * Scales Spine 3.8 atlas coordinates when Texture2D dimensions differ from the atlas page's
 * declared size, because Spine 3.8 overwrites page.width/height with the loaded image size.
 * @param {string} atlasText
 * @param {Map<string, any>} textures
 * @returns {string}
 */
export function rescaleAtlasTextForTextures(atlasText, textures) {
  const lines = atlasText.split(/\r?\n/);
  const out = [];
  let scaleX = 1;
  let scaleY = 1;
  let activePageTexture = null;
  let awaitingPageHeader = true;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      awaitingPageHeader = true;
      activePageTexture = null;
      scaleX = 1;
      scaleY = 1;
      out.push(line);
      continue;
    }

    if (awaitingPageHeader && !trimmed.includes(":")) {
      awaitingPageHeader = false;
      activePageTexture = textures.get(trimmed) ?? null;
      scaleX = 1;
      scaleY = 1;
      out.push(line);
      continue;
    }

    const colon = trimmed.indexOf(":");
    if (colon === -1) {
      out.push(line);
      continue;
    }

    const key = trimmed.slice(0, colon).trim();
    const rawValues = trimmed.slice(colon + 1).split(",").map((v) => v.trim());

    if (key === "size" && rawValues.length === 2 && activePageTexture && !line.startsWith(" ") && !line.startsWith("\t")) {
      const declaredW = Number.parseInt(rawValues[0], 10);
      const declaredH = Number.parseInt(rawValues[1], 10);
      const actualW = Number(activePageTexture.previewData?.width ?? 0);
      const actualH = Number(activePageTexture.previewData?.height ?? 0);
      if (declaredW > 0 && declaredH > 0 && actualW > 0 && actualH > 0) {
        scaleX = actualW / declaredW;
        scaleY = actualH / declaredH;
        out.push(`size: ${actualW}, ${actualH}`);
        continue;
      }
    }

    if ((scaleX !== 1 || scaleY !== 1) && rawValues.every((v) => /^-?\d+$/.test(v))) {
      const nums = rawValues.map((v) => Number.parseInt(v, 10));
      const indent = line.slice(0, line.length - line.trimStart().length);
      if ((key === "xy" || key === "size" || key === "offset" || key === "orig") && nums.length === 2) {
        out.push(`${indent}${key}: ${Math.round(nums[0] * scaleX)}, ${Math.round(nums[1] * scaleY)}`);
        continue;
      }
      if ((key === "bounds" || key === "offsets") && nums.length === 4) {
        out.push(
          `${indent}${key}: ${Math.round(nums[0] * scaleX)}, ${Math.round(nums[1] * scaleY)}, ${Math.round(nums[2] * scaleX)}, ${Math.round(nums[3] * scaleY)}`
        );
        continue;
      }
    }

    out.push(line);
  }

  return out.join("\n");
}
