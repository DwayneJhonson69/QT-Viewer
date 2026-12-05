/**
 * Unity SerializedFile (.assets / CAB-*) parser.
 * Supports SerializedFile versions 9 through 22+ (Unity 5.x through Unity 6.x).
 */

import { BinaryReader } from "./binary-reader.js";
import { buildTypeTreeHierarchy, readObjectByTypeTree } from "./typetree-reader.js";
import {
  assertNotCancelled,
  BoundsExceededError,
  BundleParseError,
  PARSER_LIMITS,
  UnsupportedFormatError
} from "../utils/errors.js";
import { COMMON_STRING_MAP, getBuildTargetName, getUnityClassName } from "../utils/unity-classes.js";

/**
 * Checks whether a bundle directory entry appears to be a Unity SerializedFile.
 */
export function looksLikeSerializedFile(bytes, flagHint = false) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 20) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const metadataSize = view.getUint32(0, false);
  const fileSize = view.getUint32(4, false);
  const version = view.getUint32(8, false);
  const dataOffset = view.getUint32(12, false);

  if (version < 9 || version > 32) return false;
  if (version >= 22) {
    if (bytes.byteLength < 48) return false;
    const extendedMetadataSize = view.getUint32(20, false);
    const bigFileSize = view.getBigInt64(24, false);
    const bigDataOffset = view.getBigInt64(32, false);
    if (bigFileSize <= 0n || bigFileSize > BigInt(bytes.byteLength)) return false;
    if (bigDataOffset <= 0n || bigDataOffset > bigFileSize) return false;
    return extendedMetadataSize > 0 && extendedMetadataSize < Number(bigFileSize);
  }

  if (fileSize === 0 || fileSize > bytes.byteLength) return false;
  if (dataOffset === 0 || dataOffset > fileSize) return false;
  if (metadataSize === 0 || metadataSize > fileSize) return false;
  return flagHint || fileSize === bytes.byteLength;
}

/**
 * Parses a Unity SerializedFile buffer.
 * @param {Uint8Array} bytes
 * @param {{ name?: string, signal?: AbortSignal }} options
 */
export function parseSerializedFile(bytes, options = {}) {
  const { name = "SerializedFile", signal = null } = options;
  assertNotCancelled(signal);

  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 20) {
    throw new BundleParseError(`"${name}" is too small (${bytes?.byteLength ?? 0} bytes) to be a SerializedFile.`);
  }

  const reader = new BinaryReader(bytes, "big");
  let metadataSize = reader.readUint32();
  let fileSize = reader.readUint32();
  const version = reader.readUint32();
  let dataOffset = reader.readUint32();

  if (version < 9 || version > 32) {
    throw new UnsupportedFormatError(
      `SerializedFile "${name}" version ${version} is unsupported (supported versions: 9–32).`
    );
  }

  let endianess = reader.readUint8();
  reader.skip(3); // reserved

  if (version >= 22) {
    metadataSize = reader.readUint32();
    fileSize = reader.readInt64();
    dataOffset = reader.readInt64();
    reader.readInt64(); // unknown
  }

  if (fileSize <= 0 || fileSize > bytes.byteLength) {
    throw new BundleParseError(`SerializedFile "${name}" declares fileSize ${fileSize} > buffer ${bytes.byteLength}.`);
  }
  if (dataOffset < 0 || dataOffset > fileSize) {
    throw new BoundsExceededError(`SerializedFile "${name}" dataOffset ${dataOffset} out of bounds.`);
  }

  const endian = endianess === 0 ? "little" : "big";
  reader.endian = endian;

  const unityVersion = reader.readCString(128, "utf8");
  const targetPlatform = reader.readInt32();
  let enableTypeTree = true;
  if (version >= 13) {
    enableTypeTree = reader.readBool();
  }

  const typeCount = reader.readInt32();
  if (typeCount < 0 || typeCount > PARSER_LIMITS.MAX_TYPES) {
    throw new BoundsExceededError(`Invalid SerializedFile typeCount: ${typeCount}.`);
  }

  const types = [];
  for (let i = 0; i < typeCount; i++) {
    assertNotCancelled(signal);
    types.push(readSerializedType(reader, version, enableTypeTree, false));
  }

  let bigIdEnabled = 0;
  if (version >= 7 && version < 14) {
    bigIdEnabled = reader.readInt32();
  }

  const objectCount = reader.readInt32();
  if (objectCount < 0 || objectCount > PARSER_LIMITS.MAX_OBJECTS) {
    throw new BoundsExceededError(`Invalid SerializedFile objectCount: ${objectCount}.`);
  }

  const objects = [];
  for (let i = 0; i < objectCount; i++) {
    assertNotCancelled(signal);
    let pathId;
    if (bigIdEnabled !== 0) {
      pathId = reader.readInt64String();
    } else if (version >= 14) {
      reader.align(4);
      pathId = reader.readInt64String();
    } else {
      pathId = String(reader.readInt32());
    }

    const byteStartRel = version >= 22 ? reader.readInt64() : reader.readUint32();
    const byteSize = reader.readUint32();
    const typeId = reader.readInt32();

    let classId;
    let typeEntry = null;
    if (version < 16) {
      classId = reader.readUint16();
      typeEntry = types.find((t) => t.classId === typeId) || null;
      if (version < 11) reader.readUint16(); // isDestroyed
      if (version >= 11 && version < 17) reader.readInt16(); // scriptTypeIndex
      if (version === 15 || version === 16) reader.readUint8(); // stripped
    } else {
      typeEntry = types[typeId] || null;
      classId = typeEntry ? typeEntry.classId : typeId;
    }

    const byteOffset = dataOffset + byteStartRel;
    if (byteOffset < 0 || byteSize < 0 || byteOffset + byteSize > fileSize) {
      throw new BoundsExceededError(
        `Object pathId=${pathId} range [${byteOffset}, ${byteOffset + byteSize}] exceeds fileSize ${fileSize}.`
      );
    }

    objects.push({
      index: i,
      pathId,
      byteStart: byteStartRel,
      byteOffset,
      byteSize,
      typeId,
      classId,
      className: getUnityClassName(classId),
      typeTree: typeEntry?.typeTree || null
    });
  }

  const scriptTypes = [];
  if (version >= 11 && reader.remaining >= 4) {
    const scriptCount = reader.readInt32();
    if (scriptCount >= 0 && scriptCount <= PARSER_LIMITS.MAX_TYPES) {
      for (let i = 0; i < scriptCount; i++) {
        const localSerializedFileIndex = reader.readInt32();
        if (version >= 14) reader.align(4);
        const localIdentifierInFile = version >= 14 ? reader.readInt64String() : String(reader.readInt32());
        scriptTypes.push({ localSerializedFileIndex, localIdentifierInFile });
      }
    }
  }

  const externals = [];
  if (reader.remaining >= 4) {
    const externalsCount = reader.readInt32();
    if (externalsCount >= 0 && externalsCount <= PARSER_LIMITS.MAX_DIRECTORY_NODES) {
      for (let i = 0; i < externalsCount; i++) {
        const tempEmpty = version >= 6 ? reader.readCString(512, "utf8") : "";
        let guid = null;
        let extType = 0;
        if (version >= 5) {
          guid = bytesToHex(reader.readBytes(16));
          extType = reader.readInt32();
        }
        const pathName = reader.readCString(1024, "utf8");
        externals.push({ index: i, tempEmpty, guid, type: extType, pathName });
      }
    }
  }

  const refTypes = [];
  if (version >= 20 && reader.remaining >= 4) {
    try {
      const refTypeCount = reader.readInt32();
      if (refTypeCount >= 0 && refTypeCount <= PARSER_LIMITS.MAX_TYPES) {
        for (let i = 0; i < refTypeCount; i++) {
          refTypes.push(readSerializedType(reader, version, enableTypeTree, true));
        }
      }
    } catch (_) {
      // Optional trailing refTypes section may vary in stripped builds
    }
  }

  return {
    name,
    version,
    fileSize,
    metadataSize,
    dataOffset,
    endian,
    unityVersion: unityVersion || "Unknown",
    targetPlatform,
    targetPlatformName: getBuildTargetName(targetPlatform),
    enableTypeTree,
    types,
    objects,
    scriptTypes,
    externals,
    refTypes,
    getObjectBytes(obj) {
      return bytes.subarray(obj.byteOffset, obj.byteOffset + obj.byteSize);
    },
    deserializeObject(obj) {
      if (!obj.typeTree) return null;
      try {
        const objReader = new BinaryReader(bytes.subarray(obj.byteOffset, obj.byteOffset + obj.byteSize), endian);
        return readObjectByTypeTree(objReader, obj.typeTree);
      } catch (_) {
        return null;
      }
    }
  };
}

function readSerializedType(reader, version, enableTypeTree, isRefType) {
  const classId = reader.readInt32();
  let isStrippedType = false;
  let scriptTypeIndex = -1;
  if (version >= 16) {
    isStrippedType = reader.readBool();
  }
  if (version >= 17) {
    scriptTypeIndex = reader.readInt16();
  }

  let scriptId = null;
  let oldTypeHash = null;
  if (version >= 13) {
    if ((isRefType && scriptTypeIndex >= 0) || (version < 16 && classId < 0) || (version >= 16 && classId === 114)) {
      scriptId = bytesToHex(reader.readBytes(16));
    }
    oldTypeHash = bytesToHex(reader.readBytes(16));
  }

  let nodes = null;
  let typeTree = null;
  if (enableTypeTree) {
    if (version >= 12 || version === 10) {
      nodes = readTypeTreeBlob(reader, version);
    } else {
      nodes = readTypeTreeLegacy(reader, 0);
    }
    typeTree = buildTypeTreeHierarchy(nodes);

    if (version >= 21) {
      if (isRefType) {
        reader.readCString(512, "utf8"); // m_ClassName
        reader.readCString(512, "utf8"); // m_Namespace
        reader.readCString(512, "utf8"); // m_AssemblyName
      } else {
        const depCount = reader.readInt32();
        if (depCount < 0 || depCount > PARSER_LIMITS.MAX_TYPES) {
          throw new BoundsExceededError(`Invalid type dependencies count ${depCount}.`);
        }
        if (depCount > 0) reader.skip(depCount * 4);
      }
    }
  }

  return {
    classId,
    className: getUnityClassName(classId),
    isStrippedType,
    scriptTypeIndex,
    scriptId,
    oldTypeHash,
    nodes,
    typeTree
  };
}

function readTypeTreeBlob(reader, version) {
  const nodeCount = reader.readInt32();
  const stringBufferSize = reader.readInt32();
  if (nodeCount < 0 || nodeCount > PARSER_LIMITS.MAX_TYPETREE_NODES) {
    throw new BoundsExceededError(`Invalid TypeTree nodeCount: ${nodeCount}.`);
  }
  if (stringBufferSize < 0 || stringBufferSize > PARSER_LIMITS.MAX_STRING_BYTES) {
    throw new BoundsExceededError(`Invalid TypeTree stringBufferSize: ${stringBufferSize}.`);
  }

  const rawNodes = new Array(nodeCount);
  for (let i = 0; i < nodeCount; i++) {
    const nodeVersion = reader.readUint16();
    const level = reader.readUint8();
    const typeFlags = reader.readUint8();
    const typeStrOffset = reader.readUint32();
    const nameStrOffset = reader.readUint32();
    const byteSize = reader.readInt32();
    const index = reader.readInt32();
    const metaFlag = reader.readInt32();
    let refTypeHash = null;
    if (version >= 19) {
      refTypeHash = reader.readUint64();
    }
    rawNodes[i] = {
      version: nodeVersion,
      level,
      typeFlags,
      typeStrOffset,
      nameStrOffset,
      byteSize,
      index,
      metaFlag,
      refTypeHash
    };
  }

  const stringBuffer = reader.readBytes(stringBufferSize);
  const decoder = new TextDecoder("utf-8", { fatal: false });
  const resolveStr = (offset) => {
    const isCommon = (offset & 0x80000000) !== 0;
    const pos = offset & 0x7fffffff;
    if (isCommon) {
      return COMMON_STRING_MAP.get(pos) || `CommonStr_${pos}`;
    }
    if (pos >= stringBuffer.length) return "";
    let end = pos;
    while (end < stringBuffer.length && stringBuffer[end] !== 0) end++;
    return decoder.decode(stringBuffer.subarray(pos, end));
  };

  return rawNodes.map((n) => ({
    ...n,
    type: resolveStr(n.typeStrOffset),
    name: resolveStr(n.nameStrOffset)
  }));
}

function readTypeTreeLegacy(reader, level, acc = []) {
  if (acc.length >= PARSER_LIMITS.MAX_TYPETREE_NODES) {
    throw new BoundsExceededError("Legacy TypeTree exceeded node safety limit.");
  }
  const type = reader.readCString(256, "utf8");
  const name = reader.readCString(256, "utf8");
  const byteSize = reader.readInt32();
  const index = reader.readInt32();
  const typeFlags = reader.readInt32();
  const nodeVersion = reader.readInt32();
  const metaFlag = reader.readInt32();
  acc.push({ type, name, byteSize, index, typeFlags, version: nodeVersion, metaFlag, level });

  const childrenCount = reader.readInt32();
  if (childrenCount < 0 || childrenCount > 4096) {
    throw new BoundsExceededError(`Invalid legacy TypeTree childrenCount ${childrenCount}.`);
  }
  for (let i = 0; i < childrenCount; i++) {
    readTypeTreeLegacy(reader, level + 1, acc);
  }
  return acc;
}

function bytesToHex(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i++) {
    s += bytes[i].toString(16).padStart(2, "0");
  }
  return s;
}
