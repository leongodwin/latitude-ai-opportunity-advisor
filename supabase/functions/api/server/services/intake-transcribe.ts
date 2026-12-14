import { Buffer } from 'node:buffer'
import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute } from 'node:path'
import { AppError } from '../lib/errors.ts'

export const MAX_RECORDING_BYTES = 50 * 1024 * 1024
let busy = false

const disabled = () =>
  new AppError(
    503,
    'transcription_disabled',
    'Local transcription is unavailable. Supply a .vtt, .srt or .txt transcript with the same base filename.',
  )
const invalid = () =>
  new AppError(
    422,
    'transcription_failed',
    'Unable to transcribe this recording. Check the audio or supply a matching transcript.',
  )

function supported(data: Buffer) {
  const magic = data.toString('latin1', 0, 12)
  return (
    magic.startsWith('ID3') ||
    magic.startsWith('OggS') ||
    (magic.startsWith('RIFF') && magic.endsWith('WAVE')) ||
    magic.slice(4, 8) === 'ftyp' ||
    data.readUInt32BE(0) === 0x1a45dfa3 ||
    (data[0] === 0xff && (data[1] & 0xe0) === 0xe0)
  )
}

/** Opt-in local whisper.cpp inference. User input is exclusively media bytes via stdin.
 * No uploaded filenames, shell interpolation, remote URLs or saved recording paths.
 * cache:pipe supports MP4s with a trailing index using FFmpeg's temporary seek buffer. */
export async function transcribeRecording(data: Buffer): Promise<string> {
  if (!Buffer.isBuffer(data) || data.length < 12 || !supported(data)) {
    throw new AppError(400, 'unsupported_recording', 'Select an MP4, M4A, WebM, MP3, WAV or Ogg recording.')
  }
  if (data.length > MAX_RECORDING_BYTES)
    throw new AppError(413, 'recording_size', 'Supply a recording under 50 MB.')
  const model = process.env.LATITUDE_WHISPER_MODEL
  if (
    !model ||
    !isAbsolute(model) ||
    !/^[a-zA-Z0-9_.-]+\.bin$/.test(basename(model)) ||
    !(await stat(model).catch(() => null))?.isFile()
  )
    throw disabled()
  if (busy)
    throw new AppError(429, 'transcription_busy', 'Another recording is being transcribed. Retry shortly.')
  busy = true
  try {
    return await new Promise<string>((resolve, reject) => {
      const filter =
        'whisper=model=' + basename(model) + ":use_gpu=0:queue=15:format=srt:destination='pipe\\:1'"
      const child = execFile(
        'ffmpeg',
        [
          '-nostdin',
          '-hide_banner',
          '-loglevel',
          'fatal',
          '-xerror',
          '-max_alloc',
          '67108864',
          '-threads',
          '2',
          '-protocol_whitelist',
          'pipe,cache',
          '-format_whitelist',
          'mov,mp4,m4a,3gp,3g2,mj2,mp3,wav,matroska,webm,ogg',
          '-read_ahead_limit',
          '-1',
          '-i',
          'cache:pipe:0',
          '-map',
          '0:a:0',
          '-vn',
          '-sn',
          '-dn',
          '-af',
          filter,
          '-f',
          'null',
          '-',
        ],
        {
          cwd: dirname(model),
          windowsHide: true,
          timeout: 600_000,
          killSignal: 'SIGKILL',
          maxBuffer: 2 * 1024 * 1024,
          encoding: 'utf8',
          env: {
            PATH: process.env.PATH,
            SystemRoot: process.env.SystemRoot,
            TMP: process.env.TMP,
            TEMP: process.env.TEMP,
            TMPDIR: process.env.TMPDIR,
          },
        },
        (error, stdout) => {
          if (error?.code === 'ENOENT') return reject(disabled())
          if (error || !stdout.trim()) return reject(invalid())
          resolve(stdout.trim())
        },
      )
      // Decoders can close stdin early when rejecting a container. execFile returns the failure above.
      child.stdin?.on('error', () => undefined)
      child.stdin?.end(data)
    })
  } finally {
    busy = false
  }
}
