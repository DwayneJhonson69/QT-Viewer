/**
 * Unity TextAsset (ClassID 49) parser and extractor.
 */

import { BinaryReader } from "../core/binary-reader.js";

const utf8Decoder = new TextDecoder("utf-8", { fatal: false });

export function parseTextAsset(objEntry, serializedFile) {
  let rawObj = serializedFile.deserializeObject(objEntry);
  if (!rawObj) {
    try {
      const reader = new BinaryReader(serializedFile.getObjectBytes(objEntry), serializedFile.endian);
      const m_Name = reader.readAlignedString();
      const len = reader.readInt32();
      const bytes = len > 0 && len <= reader.remaining ? reader.readBytes(len, true) : new Uint8Array(0);
      rawObj = { m_Name, m_Script: bytes };
    } catch (_) {
      return {
        name: `TextAsset_${objEntry.pathId}`,
        category: "TextAsset",
        extracted: false,
        reason: "Unable to parse TextAsset binary layout.",
        metadata: {}
      };
    }
  }

  const name = rawObj.m_Name || `TextAsset_${objEntry.pathId}`;
  let scriptBytes;
  let textContent;
  let isBinary = false;

  if (typeof rawObj.m_Script === "string") {
    textContent = rawObj.m_Script;
    scriptBytes = new TextEncoder().encode(textContent);
  } else if (rawObj.m_Script instanceof Uint8Array) {
    scriptBytes = rawObj.m_Script;
    isBinary = detectBinaryPayload(scriptBytes);
    textContent = isBinary ? null : utf8Decoder.decode(scriptBytes);
  } else {
    scriptBytes = new Uint8Array(0);
    textContent = "";
  }

  const ext = inferTextExtension(name, textContent, isBinary).replace(/^\./, "");

  return {
    name,
    category: "TextAsset",
    extracted: true,
    extension: ext || "txt",
    mimeType: isBinary ? "application/octet-stream" : "text/plain; charset=utf-8",
    exportBytes: scriptBytes,
    previewData: {
      kind: "text",
      isBinary,
      text: textContent,
      rawBytes: scriptBytes,
      byteLength: scriptBytes.length,
      lineCount: textContent ? textContent.split(/\r?\n/).length : 0
    },
    metadata: {
      byteLength: scriptBytes.length,
      encoding: isBinary ? "Binary" : "UTF-8",
      lineCount: textContent ? textContent.split(/\r?\n/).length : 0
    }
  };
}

function detectBinaryPayload(bytes) {
  const sampleLen = Math.min(bytes.length, 4096);
  let nonPrintable = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0) return true;
    if (b < 9 || (b > 13 && b < 32)) {
      nonPrintable++;
    }
  }
  return sampleLen > 0 && nonPrintable / sampleLen > 0.1;
}

function inferTextExtension(name, text, isBinary) {
  if (isBinary) return ".bytes";
  if (/\.(json|xml|yaml|yml|csv|txt|md|atlas|shader|glsl|hlsl)$/i.test(name)) return "";
  const trimmed = (text || "").trimStart();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return ".json";
  if (trimmed.startsWith("<")) return ".xml";
  return ".txt";
}
