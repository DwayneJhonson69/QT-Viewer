/**
 * Custom error types and security/resource limits for QT-Viewer binary parsing.
 */

export const PARSER_LIMITS = {
  MAX_FILE_BYTES: 1536 * 1024 * 1024,          // 1.5 GiB input file cap
  MAX_BLOCK_DECOMPRESSED_BYTES: 512 * 1024 * 1024, // 512 MiB per block
  MAX_TOTAL_DECOMPRESSED_BYTES: 1024 * 1024 * 1024, // 1 GiB assembled stream
  MAX_BLOCKS: 100000,
  MAX_DIRECTORY_NODES: 100000,
  MAX_OBJECTS: 500000,
  MAX_TYPES: 50000,
  MAX_TYPETREE_NODES: 50000,
  MAX_STRING_BYTES: 16 * 1024 * 1024
};

export class QTViewerError extends Error {
  constructor(message, code = "QTVIEWER_ERROR", details = null) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.details = details;
  }
}

export class BundleParseError extends QTViewerError {
  constructor(message, details = null) {
    super(message, "BUNDLE_PARSE_ERROR", details);
  }
}

export class UnsupportedFormatError extends QTViewerError {
  constructor(message, details = null) {
    super(message, "UNSUPPORTED_FORMAT", details);
  }
}

export class DecompressionError extends QTViewerError {
  constructor(message, details = null) {
    super(message, "DECOMPRESSION_ERROR", details);
  }
}

export class BoundsExceededError extends QTViewerError {
  constructor(message, details = null) {
    super(message, "BOUNDS_EXCEEDED", details);
  }
}

export class CancelledError extends QTViewerError {
  constructor(message = "Operation cancelled by user.") {
    super(message, "CANCELLED");
  }
}

export function assertNotCancelled(signal) {
  if (signal && signal.aborted) {
    throw new CancelledError();
  }
}
