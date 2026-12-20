/**
 * Records one element of this tab as video: the tab is shared (Chrome asks once),
 * then cropped to the element with Region Capture, so whatever the page draws
 * there (WebGL, canvas, DOM) is in the file at the screen's own resolution.
 */

type CropTargetCtor = { fromElement(el: Element): Promise<unknown> };
type CroppableTrack = MediaStreamTrack & { cropTo?: (target: unknown) => Promise<void> };

const TYPES = [
  'video/mp4;codecs=avc1.640033',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm',
];

export type Recording = { stop: () => void; cropped: boolean };

export async function recordElement(el: HTMLElement, onSaved: (file: Blob, ext: string) => void, onEnd: () => void): Promise<Recording> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: 60 } },
    audio: false,
    // Chrome: offer this tab first, and keep it in the list
    preferCurrentTab: true,
    selfBrowserSurface: 'include',
  } as DisplayMediaStreamOptions);
  const [track] = stream.getVideoTracks() as CroppableTrack[];
  const Crop = (window as unknown as { CropTarget?: CropTargetCtor }).CropTarget;
  let cropped = false;
  if (Crop && track.cropTo) {
    await track.cropTo(await Crop.fromElement(el));
    cropped = true;
  }

  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 40_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    const type = rec.mimeType || mimeType || 'video/webm';
    onSaved(new Blob(chunks, { type }), type.includes('mp4') ? 'mp4' : 'webm');
    onEnd();
  };
  // Chrome's own "Stop sharing" ends it too
  track.addEventListener('ended', () => rec.state !== 'inactive' && rec.stop());
  rec.start(1000);
  return { stop: () => rec.state !== 'inactive' && rec.stop(), cropped };
}
