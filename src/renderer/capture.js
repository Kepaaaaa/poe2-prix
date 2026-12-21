// Hidden page that watches the screen holding the game, 10 images a second at most. For each image
// it sends a 160 × 90 grey thumbnail of the game's area; when the main process asks, it sends that
// area whole, grey (the stream's Y plane) and RGBA. Only the latest image is kept, none once stopped.
// Images are numbered, and a thumbnail and a grabbed area carry the number of their image.
// The stream gives no image while the screen does not change: the last thumbnail is then sent
// again at the same pace, with the same number, so that a still screen is seen as still.
import { grayFromRgba } from '../core/image.js';
import { thumbnail } from '../core/motion.js';

const bridge = window.capture;
const PLANAR = new Set(['I420', 'I420A', 'I422', 'I444', 'NV12']); // the first plane is Y

let run = 0;
let stopStream = () => {};
let latest = null; // {frame: VideoFrame, rect}
let scratch = null;
let keepAlive = null;
let seq = 0;

/** The game's area in the image's pixels, on even edges as I420 needs. */
function areaOf(frame, { crop, display }) {
  const vr = frame.visibleRect;
  const sx = vr.width / display.w;
  const sy = vr.height / display.h;
  const even = (v) => Math.floor(v / 2) * 2;
  const x = Math.min(Math.max(0, even(crop.x * sx)), vr.width - 2);
  const y = Math.min(Math.max(0, even(crop.y * sy)), vr.height - 2);
  const right = Math.min(vr.width, even((crop.x + crop.w) * sx));
  const bottom = Math.min(vr.height, even((crop.y + crop.h) * sy));
  return { x: vr.x + x, y: vr.y + y, width: Math.max(2, right - x), height: Math.max(2, bottom - y) };
}

/** Grey pixels of the area, one byte each, rows without padding. */
async function grayOf(frame, rect, reuse) {
  const size = rect.width * rect.height;
  if (PLANAR.has(frame.format)) {
    const total = frame.allocationSize({ rect });
    const buffer = reuse?.length === total ? reuse : new Uint8Array(total);
    const [y] = await frame.copyTo(buffer, { rect });
    if (y.offset === 0 && y.stride === rect.width) return { gray: buffer.subarray(0, size), buffer };
    const gray = new Uint8Array(size);
    for (let row = 0; row < rect.height; row++) {
      gray.set(buffer.subarray(y.offset + row * y.stride, y.offset + row * y.stride + rect.width), row * rect.width);
    }
    return { gray, buffer };
  }
  const rgba = new Uint8Array(size * 4);
  await frame.copyTo(rgba, { rect, format: 'RGBA', colorSpace: 'srgb' });
  return { gray: grayFromRgba(rgba), buffer: null };
}

function stop() {
  run += 1;
  clearInterval(keepAlive);
  keepAlive = null;
  stopStream();
  stopStream = () => {};
  latest?.frame.close();
  latest = null;
  scratch = null;
}

bridge.onStop(stop);

bridge.onStart(async (options) => {
  stop();
  const mine = run;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: options.sourceId,
          maxFrameRate: options.maxFps,
        },
      },
    });
  } catch (e) {
    bridge.started(options.session, e.message || String(e));
    return;
  }
  const track = stream.getVideoTracks()[0];
  if (mine !== run) {
    track.stop(); // stopped while the stream was opening
    bridge.started(options.session, 'capture arrêtée pendant son démarrage');
    return;
  }
  const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
  stopStream = () => {
    reader.cancel().catch(() => {});
    track.stop();
  };
  bridge.started(options.session, null);
  const period = 1000 / options.maxFps;
  let lastThumb = null;
  let lastSeq = 0;
  let lastSent = 0;
  const send = (thumb, number) => {
    lastThumb = thumb;
    lastSeq = number;
    lastSent = performance.now();
    bridge.thumb(thumb, number);
  };
  keepAlive = setInterval(() => {
    if (lastThumb && mine === run && performance.now() - lastSent > period * 1.5) send(lastThumb, lastSeq);
  }, period / 2);
  for (;;) {
    let result;
    try {
      result = await reader.read();
    } catch {
      break;
    }
    const frame = result.value;
    if (result.done || mine !== run) {
      frame?.close();
      break;
    }
    latest?.frame.close();
    const rect = areaOf(frame, options);
    seq += 1;
    const number = seq;
    latest = { frame, rect, seq: number };
    try {
      const { gray, buffer } = await grayOf(frame, rect, scratch);
      scratch = buffer;
      const step = Math.max(1, Math.round(rect.width / 1280)); // 2 at 2560 × 1440: a quarter of the pixels
      if (mine === run) send(thumbnail(gray, rect.width, rect.height, 160, 90, step), number);
    } catch {
      // the image was closed meanwhile (stopped): the next one will do
    }
  }
  if (mine === run) {
    stop(); // the stream ended without being asked to (screen gone, display changed)
    bridge.ended(options.session);
  }
});

bridge.onGrab(async (id) => {
  if (!latest) {
    bridge.frame(id, { error: 'aucune image pour le moment' });
    return;
  }
  const frame = latest.frame.clone();
  const { rect, seq: number } = latest;
  try {
    const { gray } = await grayOf(frame, rect, null);
    const rgba = new Uint8Array(rect.width * rect.height * 4);
    await frame.copyTo(rgba, { rect, format: 'RGBA', colorSpace: 'srgb' });
    bridge.frame(id, { gray: gray.slice(), rgba, width: rect.width, height: rect.height, seq: number });
  } catch (e) {
    bridge.frame(id, { error: e.message || String(e) });
  } finally {
    frame.close();
  }
});
