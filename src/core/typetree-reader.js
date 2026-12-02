/**
 * Unity TypeTree binary deserializer.
 * Decodes serialized Unity object payloads using the TypeTree node hierarchy
 * embedded in SerializedFiles.
 */

import { BoundsExceededError, PARSER_LIMITS } from "../utils/errors.js";

const ALIGN_FLAG = 0x4000;

/**
 * Builds a hierarchical tree from the flat TypeTree node list.
 * @param {Array<object>} nodes
 */
export function buildTypeTreeHierarchy(nodes) {
  if (!nodes || nodes.length === 0) return null;
  const root = { ...nodes[0], children: [] };
  const stack = [root];

  for (let i = 1; i < nodes.length; i++) {
    const node = { ...nodes[i], children: [] };
    while (stack.length > 0 && stack[stack.length - 1].level >= node.level) {
      stack.pop();
    }
    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    }
    stack.push(node);
  }
  return root;
}

/**
 * Deserializes a Unity object buffer using a TypeTree hierarchy.
 * @param {import("./binary-reader.js").BinaryReader} reader
 * @param {object} rootNode
 */
export function readObjectByTypeTree(reader, rootNode) {
  if (!rootNode) return null;
  return readNodeValue(reader, rootNode);
}

export const readObjectWithTypeTree = readObjectByTypeTree;

function isAlignRequired(node) {
  return (node.metaFlag & ALIGN_FLAG) !== 0;
}

function readNodeValue(reader, node) {
  const alignAfter = isAlignRequired(node);
  const type = node.type;
  let value;

  if (type === "SInt8") {
    value = reader.readInt8();
  } else if (type === "UInt8" || type === "char") {
    value = reader.readUint8();
  } else if (type === "bool") {
    value = reader.readBool();
  } else if (type === "SInt16" || type === "short") {
    value = reader.readInt16();
  } else if (type === "UInt16" || type === "unsigned short" || type === "ushort") {
    value = reader.readUint16();
  } else if (type === "SInt32" || type === "int") {
    value = reader.readInt32();
  } else if (type === "UInt32" || type === "unsigned int" || type === "uint") {
    value = reader.readUint32();
  } else if (type === "SInt64" || type === "long long") {
    value = reader.readInt64();
  } else if (type === "UInt64" || type === "unsigned long long" || type === "FileSize") {
    value = reader.readUint64();
  } else if (type === "float") {
    value = reader.readFloat32();
  } else if (type === "double") {
    value = reader.readFloat64();
  } else if (type === "string") {
    value = reader.readAlignedString();
  } else if (type === "TypelessData") {
    const len = reader.readInt32();
    if (len < 0 || len > PARSER_LIMITS.MAX_BLOCK_DECOMPRESSED_BYTES) {
      throw new BoundsExceededError(`TypelessData length ${len} out of bounds.`);
    }
    value = reader.readBytes(len, true);
  } else if (type === "map") {
    const arrayNode = node.children?.[0];
    value = readArrayNode(reader, arrayNode);
  } else if (node.children && node.children.length > 0 && node.children[0].type === "Array") {
    value = readArrayNode(reader, node.children[0]);
  } else if (type === "Array") {
    value = readArrayNode(reader, node);
  } else if (node.children && node.children.length > 0) {
    value = {};
    for (const child of node.children) {
      value[child.name] = readNodeValue(reader, child);
    }
  } else {
    value = null;
  }

  if (alignAfter) {
    reader.align(4);
  }
  return value;
}

function readArrayNode(reader, arrayNode) {
  if (!arrayNode || !arrayNode.children || arrayNode.children.length < 2) {
    return [];
  }
  const elemNode = arrayNode.children[1];
  const size = reader.readInt32();
  if (size < 0 || size > PARSER_LIMITS.MAX_OBJECTS) {
    throw new BoundsExceededError(`TypeTree array length ${size} out of bounds.`);
  }

  let result;
  if (elemNode.type === "UInt8" || elemNode.type === "char") {
    result = reader.readBytes(size, true);
  } else if (elemNode.type === "SInt8") {
    result = new Int8Array(reader.readBytes(size, true).buffer);
  } else {
    result = new Array(size);
    for (let i = 0; i < size; i++) {
      result[i] = readNodeValue(reader, elemNode);
    }
  }

  if (isAlignRequired(arrayNode)) {
    reader.align(4);
  }
  return result;
}
