/**
 * Unity AudioClip (ClassID 83) parser, FMOD FSB5 header inspector, and WAV wrapper.
 */

import { BinaryReader } from "../core/binary-reader.js";
import { AUDIO_COMPRESSION_FORMATS } from "../utils/unity-classes.js";
import { resolveStreamingData } from "./texture-parser.js";

const FSB5_CODEC_NAMES = {
  0: "NONE",
  1: "PCM8",
  2: "PCM16",
  3: "PCM24",
  4: "PCM32",
  5: "PCMFLOAT",
  6: "GCADPCM",
  7: "IMAADPCM",
  8: "VAG",
  9: "HEVAG",
  10: "XMA",
  11: "MPEG",
  12: "CELT",
  13: "AT9",
  14: "XWMA",
  15: "VORBIS",
  16: "FADPCM"
};

const FSB5_FREQ_TABLE = [
  4000, 8000, 11000, 11025, 16000, 22050, 24000, 32000, 44100, 48000, 96000
];

export function parseAudioClip(objEntry, serializedFile, resourceMap) {
  let rawObj = serializedFile.deserializeObject(objEntry);
  if (!rawObj) {
    rawObj = parseAudioClipBinaryFallback(serializedFile.getObjectBytes(objEntry), serializedFile.endian);
  }

  if (!rawObj) {
    return {
      name: `AudioClip_${objEntry.pathId}`,
      category: "AudioClip",
      extracted: false,
      reason: "Unable to parse AudioClip structure (TypeTree unavailable).",
      metadata: {}
    };
  }

  const name = rawObj.m_Name || `AudioClip_${objEntry.pathId}`;
  const channels = Number(rawObj.m_Channels || 0);
  const frequency = Number(rawObj.m_Frequency || 0);
  const bitsPerSample = Number(rawObj.m_BitsPerSample || 16);
  const duration = Number(rawObj.m_Length || 0);
  const compFormatId = Number(rawObj.m_CompressionFormat ?? -1);
  const compFormatName = AUDIO_COMPRESSION_FORMATS[compFormatId] || `Unknown (${compFormatId})`;

  let audioBytes = rawObj.m_AudioData instanceof Uint8Array && rawObj.m_AudioData.length > 0
    ? rawObj.m_AudioData
    : resolveStreamingData(rawObj.m_Resource, resourceMap);

  const metadata = {
    channels,
    sampleRate: frequency,
    bitsPerSample,
    durationSeconds: Number(duration.toFixed(3)),
    compressionFormat: compFormatName,
    streamPath: rawObj.m_Resource?.m_Source || rawObj.m_Resource?.path || null
  };

  if (!(audioBytes instanceof Uint8Array) || audioBytes.length === 0) {
    return {
      name,
      category: "AudioClip",
      extracted: false,
      reason: metadata.streamPath
        ? `External audio resource "${metadata.streamPath}" not found in bundle.`
        : "AudioClip contains no embedded or streamed audio bytes.",
      metadata
    };
  }

  // Check standard web-playable containers first
  const container = detectAudioContainer(audioBytes);
  if (container) {
    return {
      name,
      category: "AudioClip",
      extracted: true,
      extension: container.ext.replace(/^\./, ""),
      mimeType: container.mime,
      exportBytes: audioBytes,
      previewData: {
        kind: "audio",
        playable: true,
        mime: container.mime,
        audioBytes,
        duration,
        sampleRate: frequency,
        channels,
        bitsPerSample,
        codec: container.label
      },
      metadata: { ...metadata, container: container.label, byteLength: audioBytes.length }
    };
  }

  // Inspect FMOD FSB5 container
  if (
    audioBytes.length >= 60 &&
    audioBytes[0] === 0x46 && audioBytes[1] === 0x53 && audioBytes[2] === 0x42 && audioBytes[3] === 0x35
  ) {
    const fsb = inspectFSB5(audioBytes);
    metadata.container = `FSB5 (${fsb.codecName})`;
    metadata.fsbSamples = fsb.numSamples;
    metadata.fsbSampleRate = fsb.sampleRate || frequency;
    metadata.fsbChannels = fsb.channels || channels;

    // PCM8 / PCM16 / PCM24 / PCM32 / PCMFLOAT inside FSB5 can be wrapped cleanly into a playable WAV!
    if (fsb.pcmPayload && fsb.codecId >= 1 && fsb.codecId <= 5) {
      const wavBytes = buildWavFromFSB5Pcm(fsb);
      return {
        name,
        category: "AudioClip",
        extracted: true,
        extension: "wav",
        mimeType: "audio/wav",
        exportBytes: wavBytes,
        previewData: {
          kind: "audio",
          playable: true,
          mime: "audio/wav",
          audioBytes: wavBytes,
          duration: duration || (fsb.samplesCount / (fsb.sampleRate || frequency || 44100)),
          sampleRate: fsb.sampleRate || frequency,
          channels: fsb.channels || channels,
          bitsPerSample: fsb.bitsPerSample,
          codec: `WAV (from FSB5 ${fsb.codecName})`
        },
        metadata: { ...metadata, byteLength: wavBytes.length }
      };
    }

    // Compressed FSB5 (e.g. Vorbis / FADPCM): export raw .fsb container, report non-playable in browser <audio>
    return {
      name,
      category: "AudioClip",
      extracted: true,
      extension: "fsb",
      mimeType: "application/octet-stream",
      exportBytes: audioBytes,
      previewData: {
        kind: "audio",
        playable: false,
        reason: `Audio uses FMOD FSB5 (${fsb.codecName}) encoding; browsers cannot natively decode FSB5 ${fsb.codecName} without FMOD runtime. Raw .fsb file can still be downloaded.`,
        duration,
        sampleRate: fsb.sampleRate || frequency,
        channels: fsb.channels || channels,
        bitsPerSample,
        codec: `FSB5 (${fsb.codecName})`
      },
      metadata: { ...metadata, byteLength: audioBytes.length }
    };
  }

  return {
    name,
    category: "AudioClip",
    extracted: false,
    reason: `Unrecognized audio payload container (${audioBytes.length} bytes).`,
    metadata
  };
}

function detectAudioContainer(bytes) {
  if (bytes.length >= 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45) {
    return { ext: ".wav", mime: "audio/wav", label: "WAV" };
  }
  if (bytes.length >= 4 &&
      bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return { ext: ".ogg", mime: "audio/ogg", label: "Ogg Vorbis" };
  }
  if (bytes.length >= 3 &&
      ((bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
       (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0))) {
    return { ext: ".mp3", mime: "audio/mpeg", label: "MP3" };
  }
  return null;
}

function inspectFSB5(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint32(4, true);
  const numSamples = view.getUint32(8, true);
  const sampleHeadersSize = view.getUint32(12, true);
  const nameTableSize = view.getUint32(16, true);
  const dataSize = view.getUint32(20, true);
  const mode = view.getUint32(24, true);

  const headerSize = version === 0 ? 64 : 60;
  let sampleRate = 0;
  let channels = 0;
  let samplesCount = 0;

  if (numSamples > 0 && bytes.length >= headerSize + 8) {
    const sampleMeta = view.getBigUint64(headerSize, true);
    const freqIdx = Number((sampleMeta >> 1n) & 0xfn);
    sampleRate = FSB5_FREQ_TABLE[freqIdx] || 44100;
    channels = Number((sampleMeta >> 5n) & 0x3n) + 1;
    // Wait: in FSB5 bit 5 is 2-ch flag or bit 5-6 channel count; handle standard 1/2 channels cleanly
    if (((sampleMeta >> 5n) & 1n) === 1n && channels > 2) channels = 2;
    samplesCount = Number((sampleMeta >> 34n) & 0x3fffffffn);
  }

  const dataOffset = headerSize + sampleHeadersSize + nameTableSize;
  const pcmPayload = dataOffset < bytes.length
    ? bytes.subarray(dataOffset, Math.min(bytes.length, dataOffset + dataSize))
    : null;

  const bitsMap = { 1: 8, 2: 16, 3: 24, 4: 32, 5: 32 };

  return {
    version,
    numSamples,
    codecId: mode,
    codecName: FSB5_CODEC_NAMES[mode] || `Codec_${mode}`,
    sampleRate,
    channels: channels || 1,
    samplesCount,
    bitsPerSample: bitsMap[mode] || 16,
    pcmPayload
  };
}

function buildWavFromFSB5Pcm(fsb) {
  const payload = fsb.pcmPayload;
  const isFloat = fsb.codecId === 5;
  const wav = new Uint8Array(44 + payload.length);
  const view = new DataView(wav.buffer);

  wav.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  view.setUint32(4, 36 + payload.length, true);
  wav.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
  wav.set([0x66, 0x6d, 0x74, 0x20], 12); // fmt
  view.setUint32(16, 16, true);
  view.setUint16(20, isFloat ? 3 : 1, true); // IEEE float or PCM
  view.setUint16(22, fsb.channels, true);
  view.setUint32(24, fsb.sampleRate || 44100, true);
  const blockAlign = fsb.channels * (fsb.bitsPerSample / 8);
  view.setUint32(28, (fsb.sampleRate || 44100) * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, fsb.bitsPerSample, true);
  wav.set([0x64, 0x61, 0x74, 0x61], 36); // data
  view.setUint32(40, payload.length, true);
  wav.set(payload, 44);
  return wav;
}

function parseAudioClipBinaryFallback(bytes, endian) {
  try {
    const reader = new BinaryReader(bytes, endian);
    const m_Name = reader.readAlignedString();
    const m_LoadType = reader.readInt32();
    const m_Channels = reader.readInt32();
    const m_Frequency = reader.readInt32();
    const m_BitsPerSample = reader.readInt32();
    const m_Length = reader.readFloat32();
    reader.readBool(); // m_IsTrackerFormat
    reader.align(4);
    reader.readInt32(); // m_SubsoundIndex
    reader.readBool(); // m_PreloadAudioData
    reader.readBool(); // m_LoadInBackground
    reader.readBool(); // m_Legacy3D
    reader.align(4);
    const m_Source = reader.readAlignedString();
    const m_Offset = reader.readUint64();
    const m_Size = reader.readUint64();
    const m_CompressionFormat = reader.remaining >= 4 ? reader.readInt32() : -1;
    return {
      m_Name,
      m_LoadType,
      m_Channels,
      m_Frequency,
      m_BitsPerSample,
      m_Length,
      m_CompressionFormat,
      m_Resource: { m_Source, m_Offset, m_Size }
    };
  } catch (_) {
    return null;
  }
}
