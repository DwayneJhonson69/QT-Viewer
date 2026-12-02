/**
 * Unity Mesh (ClassID 43) parser, vertex stream converter, and Wavefront OBJ exporter.
 */

import { BinaryReader } from "../core/binary-reader.js";
import { resolveStreamingData } from "./texture-parser.js";

function float16ToFloat32(h) {
  const s = (h & 0x8000) >> 15;
  const e = (h & 0x7c00) >> 10;
  const f = h & 0x03ff;
  if (e === 0) return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
  if (e === 31) return f ? NaN : (s ? -Infinity : Infinity);
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}

// Unity VertexFormat sizes & readers
function readVertexComponent(view, byteOffset, format, littleEndian) {
  switch (format) {
    case 0: return view.getFloat32(byteOffset, littleEndian); // Float32
    case 1: return float16ToFloat32(view.getUint16(byteOffset, littleEndian)); // Float16
    case 2: return view.getUint8(byteOffset) / 255; // UNorm8
    case 3: return Math.max(-1, view.getInt8(byteOffset) / 127); // SNorm8
    case 4: return view.getUint16(byteOffset, littleEndian) / 65535; // UNorm16
    case 5: return Math.max(-1, view.getInt16(byteOffset, littleEndian) / 32767); // SNorm16
    case 6: return view.getUint8(byteOffset); // UInt8
    case 7: return view.getInt8(byteOffset); // SInt8
    case 8: return view.getUint16(byteOffset, littleEndian); // UInt16
    case 9: return view.getInt16(byteOffset, littleEndian); // SInt16
    case 10: return view.getUint32(byteOffset, littleEndian); // UInt32
    case 11: return view.getInt32(byteOffset, littleEndian); // SInt32
    default: return 0;
  }
}

function getFormatByteSize(format) {
  switch (format) {
    case 0: case 10: case 11: return 4;
    case 1: case 4: case 5: case 8: case 9: return 2;
    case 2: case 3: case 6: case 7: return 1;
    default: return 4;
  }
}

export function parseMesh(objEntry, serializedFile, resourceMap) {
  const rawObj = serializedFile.deserializeObject(objEntry);
  if (!rawObj) {
    return {
      name: `Mesh_${objEntry.pathId}`,
      category: "Mesh",
      extracted: false,
      reason: "Mesh parsing requires TypeTree metadata in the SerializedFile (stripped TypeTree mesh fallback is not supported).",
      metadata: {}
    };
  }

  const name = rawObj.m_Name || `Mesh_${objEntry.pathId}`;
  const vertexData = rawObj.m_VertexData || {};
  const vertexCount = Number(vertexData.m_VertexCount || 0);
  const channels = Array.isArray(vertexData.m_Channels) ? vertexData.m_Channels : [];
  let vertexBytes = vertexData.m_DataSize instanceof Uint8Array
    ? vertexData.m_DataSize
    : (vertexData["m_DataSize"] ? new Uint8Array(vertexData["m_DataSize"]) : null);

  let indexBytes = rawObj.m_IndexBuffer instanceof Uint8Array
    ? rawObj.m_IndexBuffer
    : (rawObj.m_IndexBuffer ? new Uint8Array(rawObj.m_IndexBuffer) : null);

  const streamData = rawObj.m_StreamData;
  if ((!vertexBytes || vertexBytes.length === 0) && streamData && Number(streamData.size) > 0) {
    const streamed = resolveStreamingData(streamData, resourceMap);
    if (streamed) {
      // In Unity 2018.3+, m_StreamData holds vertex data followed by index buffer if inline buffers are empty
      vertexBytes = streamed;
    }
  }

  const subMeshes = Array.isArray(rawObj.m_SubMeshes) ? rawObj.m_SubMeshes : [];
  const indexFormat = Number(rawObj.m_IndexFormat ?? (rawObj.m_Use16BitIndices === false ? 1 : 0));
  const littleEndian = serializedFile.endian === "little";

  const metadata = {
    vertexCount,
    subMeshCount: subMeshes.length,
    indexFormat: indexFormat === 1 ? "UInt32 (32-bit)" : "UInt16 (16-bit)",
    channelCount: channels.filter((c) => c.dimension > 0).length,
    localAABB: rawObj.m_LocalAABB || null,
    meshCompression: Number(rawObj.m_MeshCompression || 0),
    streamPath: streamData?.path || null
  };

  if (Number(rawObj.m_MeshCompression || 0) !== 0) {
    return {
      name,
      category: "Mesh",
      extracted: false,
      reason: `Mesh uses Unity vertex compression (level ${rawObj.m_MeshCompression}), which is not decoded in-browser.`,
      metadata
    };
  }

  if (vertexCount <= 0 || !vertexBytes || vertexBytes.length === 0) {
    return {
      name,
      category: "Mesh",
      extracted: false,
      reason: metadata.streamPath
        ? `External mesh stream "${metadata.streamPath}" not found in bundle.`
        : "Mesh contains no vertex data.",
      metadata
    };
  }

  const activeChannels = channels
    .map((ch, idx) => ({
      semanticIndex: idx,
      stream: Number(ch.stream || 0),
      offset: Number(ch.offset || 0),
      format: Number(ch.format || 0),
      dimension: Number(ch.dimension || 0)
    }))
    .filter((ch) => ch.dimension > 0);

  // Compute stream strides and offsets in vertexBytes
  const streamOffsets = computeStreamLayouts(activeChannels, vertexCount, vertexBytes.length);
  const vView = new DataView(vertexBytes.buffer, vertexBytes.byteOffset, vertexBytes.byteLength);

  // Channel semantic indices in Unity 2018+:
  // 0=Position, 1=Normal, 2=Tangent, 3=Color, 4=TexCoord0, 5=TexCoord1...
  // In Unity 5..2017: 0=Position, 1=Normal, 2=Color, 3=TexCoord0, 4=TexCoord1, 5=Tangent
  const posCh = activeChannels.find((c) => c.semanticIndex === 0);
  if (!posCh) {
    return {
      name,
      category: "Mesh",
      extracted: false,
      reason: "Mesh has no position vertex channel.",
      metadata
    };
  }

  const positions = extractAttribute(vView, vertexBytes.length, vertexCount, posCh, streamOffsets, 3, littleEndian);
  // Convert Unity left-handed (+X right, +Y up, +Z forward) to Three.js right-handed (-X)
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = -positions[i];
  }

  const normCh = activeChannels.find((c) => c.semanticIndex === 1);
  let normals = null;
  if (normCh) {
    normals = extractAttribute(vView, vertexBytes.length, vertexCount, normCh, streamOffsets, 3, littleEndian);
    for (let i = 0; i < normals.length; i += 3) {
      normals[i] = -normals[i];
    }
  }

  // UV0 is channel 4 in Unity 2018+, or channel 3 if channel 4 is absent and channel 3 has dim 2
  const uvCh = activeChannels.find((c) => c.semanticIndex === 4)
    || activeChannels.find((c) => c.semanticIndex === 3 && c.dimension === 2);
  let uvs = null;
  if (uvCh) {
    uvs = extractAttribute(vView, vertexBytes.length, vertexCount, uvCh, streamOffsets, 2, littleEndian);
  }

  // Parse index buffer (might be inline or appended in streamData after vertex bytes)
  let rawIdxBytes = indexBytes;
  if ((!rawIdxBytes || rawIdxBytes.length === 0) && streamOffsets.totalVertexBytes < vertexBytes.length) {
    rawIdxBytes = vertexBytes.subarray(streamOffsets.totalVertexBytes);
  }

  let indices = null;
  let triangleCount = 0;
  if (rawIdxBytes && rawIdxBytes.length > 0) {
    const idxView = new DataView(rawIdxBytes.buffer, rawIdxBytes.byteOffset, rawIdxBytes.byteLength);
    if (indexFormat === 1) {
      const count = Math.floor(rawIdxBytes.length / 4);
      indices = new Uint32Array(count);
      for (let i = 0; i < count; i++) indices[i] = idxView.getUint32(i * 4, littleEndian);
    } else {
      const count = Math.floor(rawIdxBytes.length / 2);
      indices = new Uint16Array(count);
      for (let i = 0; i < count; i++) indices[i] = idxView.getUint16(i * 2, littleEndian);
    }

    // Flip triangle winding to match -X coordinate conversion
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const tmp = indices[i + 1];
      indices[i + 1] = indices[i + 2];
      indices[i + 2] = tmp;
    }
    triangleCount = Math.floor(indices.length / 3);
  }

  const parsedSubMeshes = subMeshes.map((sm, idx) => ({
    index: idx,
    firstByte: Number(sm.firstByte || 0),
    indexCount: Number(sm.indexCount || 0),
    topology: Number(sm.topology || 0),
    baseVertex: Number(sm.baseVertex || 0),
    firstVertex: Number(sm.firstVertex || 0),
    vertexCount: Number(sm.vertexCount || 0)
  }));

  const objText = exportMeshToObj(name, positions, normals, uvs, indices, parsedSubMeshes, indexFormat);
  const objBytes = new TextEncoder().encode(objText);

  metadata.triangleCount = triangleCount;
  metadata.hasNormals = Boolean(normals);
  metadata.hasUVs = Boolean(uvs);

  return {
    name,
    category: "Mesh",
    extracted: true,
    extension: "obj",
    mimeType: "text/plain; charset=utf-8",
    exportBytes: objBytes,
    previewData: {
      kind: "mesh",
      vertexCount,
      triangleCount,
      positions,
      normals,
      uvs,
      indices,
      subMeshes: parsedSubMeshes,
      localAABB: rawObj.m_LocalAABB || null
    },
    metadata
  };
}

function computeStreamLayouts(channels, vertexCount, totalByteLen) {
  const streams = new Map();
  for (const ch of channels) {
    const end = ch.offset + ch.dimension * getFormatByteSize(ch.format);
    const prev = streams.get(ch.stream) || 0;
    if (end > prev) streams.set(ch.stream, end);
  }
  const streamIds = [...streams.keys()].sort((a, b) => a - b);
  const layout = new Map();
  let cursor = 0;
  for (const sid of streamIds) {
    const stride = streams.get(sid);
    // Unity aligns each vertex stream to 16 bytes when multi-stream
    if (cursor > 0 && cursor % 16 !== 0) {
      cursor += 16 - (cursor % 16);
    }
    layout.set(sid, { start: cursor, stride });
    cursor += stride * vertexCount;
  }
  return { layout, totalVertexBytes: Math.min(cursor, totalByteLen) };
}

function extractAttribute(view, byteLen, vertexCount, channel, streamInfo, outDims, littleEndian) {
  const stream = streamInfo.layout.get(channel.stream);
  const compSize = getFormatByteSize(channel.format);
  const out = new Float32Array(vertexCount * outDims);
  const dimsToRead = Math.min(outDims, channel.dimension);

  for (let v = 0; v < vertexCount; v++) {
    const base = stream.start + v * stream.stride + channel.offset;
    for (let d = 0; d < dimsToRead; d++) {
      const off = base + d * compSize;
      if (off + compSize <= byteLen) {
        out[v * outDims + d] = readVertexComponent(view, off, channel.format, littleEndian);
      }
    }
  }
  return out;
}

export function exportMeshToObj(name, positions, normals, uvs, indices, subMeshes = [], indexFormat = 0) {
  const lines = [`# Exported by QT-Viewer`, `o ${name.replace(/\s+/g, "_")}`];
  const vCount = positions.length / 3;

  for (let i = 0; i < vCount; i++) {
    lines.push(`v ${positions[i * 3].toFixed(6)} ${positions[i * 3 + 1].toFixed(6)} ${positions[i * 3 + 2].toFixed(6)}`);
  }
  if (uvs) {
    for (let i = 0; i < uvs.length / 2; i++) {
      lines.push(`vt ${uvs[i * 2].toFixed(6)} ${uvs[i * 2 + 1].toFixed(6)}`);
    }
  }
  if (normals) {
    for (let i = 0; i < normals.length / 3; i++) {
      lines.push(`vn ${normals[i * 3].toFixed(6)} ${normals[i * 3 + 1].toFixed(6)} ${normals[i * 3 + 2].toFixed(6)}`);
    }
  }

  const fmtIdx = (idx1) => {
    if (uvs && normals) return `${idx1}/${idx1}/${idx1}`;
    if (uvs) return `${idx1}/${idx1}`;
    if (normals) return `${idx1}//${idx1}`;
    return `${idx1}`;
  };

  if (indices && indices.length >= 3) {
    const bytesPerIdx = indexFormat === 1 ? 4 : 2;
    if (subMeshes.length > 0) {
      for (const sm of subMeshes) {
        lines.push(`g submesh_${sm.index}`);
        const startIdx = Math.floor(sm.firstByte / bytesPerIdx);
        const endIdx = Math.min(indices.length, startIdx + sm.indexCount);
        for (let i = startIdx; i + 2 < endIdx; i += 3) {
          const a = indices[i] + 1 + sm.baseVertex;
          const b = indices[i + 1] + 1 + sm.baseVertex;
          const c = indices[i + 2] + 1 + sm.baseVertex;
          lines.push(`f ${fmtIdx(a)} ${fmtIdx(b)} ${fmtIdx(c)}`);
        }
      }
    } else {
      for (let i = 0; i + 2 < indices.length; i += 3) {
        lines.push(`f ${fmtIdx(indices[i] + 1)} ${fmtIdx(indices[i + 1] + 1)} ${fmtIdx(indices[i + 2] + 1)}`);
      }
    }
  }

  return lines.join("\n") + "\n";
}
