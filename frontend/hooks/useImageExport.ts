import { useCallback } from 'react';
import { toBlob } from 'html-to-image';

const EXPORT_WIDTH = 1080; // Instagram story size: 1080 × 1920

/**
 * Saves an element as a story-sized PNG. On phones it opens the share sheet so the image
 * can go straight to Photos or a story; elsewhere it downloads. Anything marked
 * data-no-export (like the buttons themselves) is left out of the image.
 */
export function useImageExport() {
  return useCallback(async (element: HTMLElement, filename: string) => {
    // Entrance animations would be cloned too and caught on their first frame
    element.dataset.exporting = '';
    const blob = await toBlob(element, {
      pixelRatio: EXPORT_WIDTH / element.offsetWidth,
      filter: (node) => !(node instanceof HTMLElement && node.dataset.noExport !== undefined),
    }).finally(() => delete element.dataset.exporting);
    if (!blob) throw new Error('Could not create the image');

    const file = new File([blob], filename, { type: 'image/png' });
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    if (coarse && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (error) {
        if ((error as Error).name === 'AbortError') return; // They closed the share sheet
      }
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);
}
